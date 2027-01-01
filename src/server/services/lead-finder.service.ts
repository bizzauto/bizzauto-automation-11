import axios from 'axios';
import { prisma } from '../db.js';

interface GooglePlaceResult {
  placeId: string;
  name: string;
  phone: string;
  address: string;
  rating: number;
  totalReviews: number;
  website: string | null;
  socialMedia: { facebook?: string; instagram?: string; twitter?: string; linkedin?: string };
  businessStatus: string;
  types: string[];
  location: { lat: number; lng: number };
}

interface DigitalPresence {
  hasWebsite: boolean;
  hasFacebook: boolean;
  hasInstagram: boolean;
  hasTwitter: boolean;
  hasLinkedIn: boolean;
  hasGoogleBusiness: boolean;
  score: number;
  gaps: string[];
}

export class LeadFinderService {
  /**
   * Resolve Google Places API key — per-business integration first, then env.
   * No fake data is ever generated; if no key is configured we throw a clear error.
   */
  private static async getPlacesApiKey(businessId: string): Promise<string> {
    try {
      const integration = await prisma.integration.findFirst({
        where: { businessId, type: { in: ['google_places', 'google_maps'] }, isActive: true },
      });
      if (integration) {
        const cfg = integration.config as any;
        if (cfg?.apiKey) return cfg.apiKey;
      }
    } catch {
      // fall through to env
    }
    return process.env.GOOGLE_PLACES_API_KEY || process.env.GOOGLE_MAPS_API_KEY || '';
  }

  /**
   * Search REAL businesses via Google Places API (Text Search, new v1).
   * No hallucinated/fake leads — returns a clear error if no API key is configured.
   */
  static async searchBusinesses(params: {
    category: string;
    city: string;
    radius?: number;
    businessId: string;
  }): Promise<{ results: GooglePlaceResult[]; searchId: string }> {
    const { category, city, radius = 10, businessId } = params;

    const apiKey = await this.getPlacesApiKey(businessId);
    if (!apiKey) {
      throw new Error(
        'Google Places API key not configured. Add it in Settings -> Integrations (Google Places) or set GOOGLE_PLACES_API_KEY in .env. No fake leads are generated.'
      );
    }

    const response = await axios.post(
      'https://places.googleapis.com/v1/places:searchText',
      {
        textQuery: `${category} in ${city}, India`,
        languageCode: 'en',
        maxResultCount: 20,
      },
      {
        headers: {
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask':
            'places.id,places.displayName,places.formattedAddress,places.nationalPhoneNumber,places.websiteUri,places.rating,places.userRatingCount,places.businessStatus,places.types,places.location',
          'Content-Type': 'application/json',
        },
        timeout: 15000,
      }
    );

    const places = response.data?.places || [];
    if (!Array.isArray(places) || places.length === 0) {
      throw new Error('No businesses found. Try a different category or city.');
    }

    const results: GooglePlaceResult[] = places.map((p: any) => ({
      placeId: p.id || `place_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      name: p.displayName?.text || 'Unknown Business',
      phone: String(p.nationalPhoneNumber || '').replace(/\D/g, '').slice(-10),
      address: p.formattedAddress || `${city}, India`,
      rating: Number(p.rating) || 0,
      totalReviews: Number(p.userRatingCount) || 0,
      website: p.websiteUri || null,
      socialMedia: { facebook: undefined, instagram: undefined, twitter: undefined, linkedin: undefined },
      businessStatus: p.businessStatus || 'OPERATIONAL',
      types: Array.isArray(p.types) ? p.types : [category],
      location: {
        lat: Number(p.location?.latitude) || 0,
        lng: Number(p.location?.longitude) || 0,
      },
    }));

    const search = await prisma.leadFinderSearch.create({
      data: {
        businessId,
        query: `${category} in ${city}`,
        category,
        city,
        radius,
        resultsCount: results.length,
      },
    });

    return { results, searchId: search.id };
  }

  /**
   * SSRF guard — block private/loopback/link-local + metadata endpoints.
   */
  private static isSafeUrl(raw: string): boolean {
    try {
      const u = new URL(raw);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
      const host = u.hostname.toLowerCase();
      if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '0.0.0.0') return false;
      if (host.endsWith('.local') || host.endsWith('.internal')) return false;
      if (
        /^10\./.test(host) ||
        /^192\.168\./.test(host) ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
        /^169\.254\./.test(host) ||
        host === 'metadata.google.internal' ||
        host === '169.254.169.254'
      )
        return false;
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Fetch a website with timeout + SSRF guard. Returns HTML or ''.
   */
  private static async safeFetchWebsite(url: string): Promise<string> {
    if (!url || !this.isSafeUrl(url)) return '';
    try {
      const resp = await axios.get(url, {
        timeout: 7000,
        maxRedirects: 3,
        responseType: 'text',
        maxContentLength: 2_000_000,
        headers: { 'User-Agent': 'BizzAuto-LeadFinder/1.0 (+https://bizzauto.com)' },
        validateStatus: (s) => s >= 200 && s < 400,
      });
      return typeof resp.data === 'string' ? resp.data : '';
    } catch {
      return '';
    }
  }

  /**
   * Deterministic social-media link extraction from a website's HTML.
   * Free (no AI), no API key, and more accurate than AI guessing.
   */
  private static extractSocialFromHtml(html: string): { facebook?: string; instagram?: string; twitter?: string; linkedin?: string } {
    const out: { facebook?: string; instagram?: string; twitter?: string; linkedin?: string } = {};
    if (!html) return out;
    const hrefs = [...html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]);
    for (const h of hrefs) {
      let u: URL;
      try {
        u = new URL(h, 'https://example.com');
      } catch {
        continue;
      }
      const host = u.hostname.toLowerCase();
      const full = h.toLowerCase();
      // skip share/intent/sharer endpoints (false positives)
      if (/sharer|\/share\b|intent\/tweet|\/intent\/|facebook\.com\/sharer/.test(full)) continue;

      if (!out.facebook && (host === 'facebook.com' || host === 'www.facebook.com' || host.endsWith('.facebook.com'))) {
        out.facebook = h;
      }
      if (!out.instagram && (host === 'instagram.com' || host === 'www.instagram.com')) {
        out.instagram = h;
      }
      if (!out.twitter && (host === 'twitter.com' || host === 'www.twitter.com' || host === 'x.com' || host === 'www.x.com')) {
        out.twitter = h;
      }
      if (!out.linkedin && (host === 'linkedin.com' || host === 'www.linkedin.com')) {
        out.linkedin = h;
      }
    }
    return out;
  }

  static async analyzeDigitalPresence(
    places: GooglePlaceResult[]
  ): Promise<(GooglePlaceResult & { digitalPresence: DigitalPresence })[]> {
    // Concurrency limit of 5 to avoid fetch storms.
    const CONCURRENCY = 5;
    const results: (GooglePlaceResult & { digitalPresence: DigitalPresence })[] = [];
    const queue = [...places];

    const worker = async () => {
      while (queue.length) {
        const place = queue.shift();
        if (!place) break;
        const social = { ...(place.socialMedia || {}) };
        let html = '';
        if (place.website) {
          html = await this.safeFetchWebsite(place.website);
          const extracted = this.extractSocialFromHtml(html);
          if (extracted.facebook) social.facebook = social.facebook || extracted.facebook;
          if (extracted.instagram) social.instagram = social.instagram || extracted.instagram;
          if (extracted.twitter) social.twitter = social.twitter || extracted.twitter;
          if (extracted.linkedin) social.linkedin = social.linkedin || extracted.linkedin;
        }

        const hasWebsite = !!place.website;
        const hasFacebook = !!social.facebook;
        const hasInstagram = !!social.instagram;
        const hasTwitter = !!social.twitter;
        const hasLinkedIn = !!social.linkedin;
        const hasGoogleBusiness = true; // came from Google Places

        const gaps: string[] = [];
        if (!hasWebsite) gaps.push('No website');
        if (!hasFacebook) gaps.push('No Facebook');
        if (!hasInstagram) gaps.push('No Instagram');
        if (!hasTwitter) gaps.push('No Twitter');
        if (!hasLinkedIn) gaps.push('No LinkedIn');

        const score = Math.round(
          (hasWebsite ? 25 : 0) +
            (hasFacebook ? 15 : 0) +
            (hasInstagram ? 15 : 0) +
            (hasTwitter ? 10 : 0) +
            (hasLinkedIn ? 15 : 0) +
            (hasGoogleBusiness ? 20 : 0)
        );

        results.push({
          ...place,
          socialMedia: social,
          digitalPresence: {
            hasWebsite,
            hasFacebook,
            hasInstagram,
            hasTwitter,
            hasLinkedIn,
            hasGoogleBusiness,
            score,
            gaps,
          },
        });
      }
    };

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, places.length || 1) }, () => worker()));
    return results;
  }

  static async importLeads(params: {
    businessId: string;
    places: any[];
    searchId: string;
  }): Promise<{ imported: number; skipped: number; contacts: any[] }> {
    const { businessId, places, searchId } = params;
    let imported = 0;
    let skipped = 0;
    const contacts: any[] = [];

    for (const place of places) {
      const phone = String(place.phone || '').replace(/\D/g, '').slice(-10);
      // Skip if no phone AND no website — not actionable
      if (!phone && !place.website) {
        skipped++;
        continue;
      }

      const existing = phone
        ? await prisma.contact.findFirst({ where: { businessId, phone } })
        : null;
      if (existing) {
        skipped++;
        continue;
      }

      const contact = await prisma.contact.create({
        data: {
          businessId,
          name: place.name || 'Unknown Business',
          phone: phone || null,
          email: null,
          company: place.name || null,
          city: place.address || null,
          source: 'lead_finder',
          sourceId: place.placeId,
          tags: ['Lead Finder', 'Google Places'],
          metadata: {
            rating: place.rating,
            reviews: place.totalReviews,
            website: place.website,
            address: place.address,
            searchId,
            importedAt: new Date().toISOString(),
            socialMedia: place.socialMedia || {},
          },
        },
      });

      try {
        await prisma.leadScore.create({
          data: {
            businessId,
            contactId: contact.id,
            score: place.digitalPresence?.score ?? 50,
            category:
              (place.digitalPresence?.score ?? 50) >= 80
                ? 'hot'
                : (place.digitalPresence?.score ?? 50) >= 50
                ? 'warm'
                : 'cold',
            factors: (place.digitalPresence?.gaps || []).map((g: string) => ({ factor: g, points: 10 })),
            engagementScore: 0,
            recencyScore: 100,
            intentScore: place.digitalPresence?.score ?? 50,
            fitScore: 50,
            aiModel: 'lead_finder_google_places',
            aiConfidence: 0.9,
          },
        });
      } catch {
        // leadScore optional — don't fail import
      }

      imported++;
      contacts.push(contact);
    }

    try {
      await prisma.leadFinderSearch.update({
        where: { id: searchId },
        data: { importedCount: imported },
      });
    } catch {
      // ignore
    }

    return { imported, skipped, contacts };
  }

  static async getSearchHistory(businessId: string, limit = 20): Promise<any[]> {
    return prisma.leadFinderSearch.findMany({
      where: { businessId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }
}
