import axios from 'axios';
import { prisma } from '../db.js';

interface BusinessResult {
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
   * Map user-friendly categories to OpenStreetMap tag filters.
   * Each entry: array of [key, value] tag pairs to match (OR within category).
   */
  private static readonly CATEGORY_TAGS: Record<string, [string, string][]> = {
    restaurant: [['amenity', 'restaurant'], ['amenity', 'cafe'], ['amenity', 'fast_food'], ['shop', 'bakery']],
    doctor: [['healthcare', 'doctor'], ['healthcare', 'clinic'], ['amenity', 'doctors']],
    lawyer: [['office', 'lawyer'], ['office', 'law']],
    real_estate_agent: [['office', 'estate_agent'], ['shop', 'estate_agent']],
    insurance: [['office', 'insurance'], ['shop', 'insurance']],
    gym: [['leisure', 'fitness_centre'], ['amenity', 'gym']],
    salon: [['shop', 'hairdresser'], ['shop', 'beauty']],
    spa: [['shop', 'massage'], ['leisure', 'spa']],
    hotel: [['tourism', 'hotel'], ['tourism', 'hostel'], ['tourism', 'guest_house']],
    hospital: [['amenity', 'hospital'], ['healthcare', 'hospital']],
    pharmacy: [['amenity', 'pharmacy'], ['healthcare', 'pharmacy']],
    school: [['amenity', 'school'], ['amenity', 'kindergarten']],
    college: [['amenity', 'college'], ['amenity', 'university']],
    bank: [['amenity', 'bank'], ['amenity', 'atm']],
    car_repair: [['shop', 'car_repair'], ['shop', 'car']],
    car_dealer: [['shop', 'car'], ['shop', 'motorcycle']],
    electronics: [['shop', 'electronics'], ['shop', 'computer']],
    furniture: [['shop', 'furniture']],
    clothing: [['shop', 'clothes'], ['shop', 'fashion']],
    grocery: [['shop', 'supermarket'], ['shop', 'grocery'], ['shop', 'convenience']],
    bakery: [['shop', 'bakery']],
    butcher: [['shop', 'butcher']],
    florist: [['shop', 'florist']],
    bookshop: [['shop', 'books']],
    hardware: [['shop', 'hardware'], ['shop', 'doityourself']],
    printer: [['shop', 'copyshop']],
    photography: [['shop', 'photo']],
    travel_agency: [['shop', 'travel_agency'], ['office', 'travel_agent']],
    veterinarian: [['amenity', 'veterinary']],
    fuel: [['amenity', 'fuel']],
    parking: [['amenity', 'parking']],
    post_office: [['amenity', 'post_office']],
    library: [['amenity', 'library']],
    cinema: [['amenity', 'cinema']],
    theatre: [['amenity', 'theatre']],
    bar: [['amenity', 'bar'], ['amenity', 'pub']],
    night_club: [['amenity', 'nightclub']],
    sports: [['shop', 'sports'], ['leisure', 'sports_centre']],
    pet_shop: [['shop', 'pet']],
    toy_shop: [['shop', 'toys']],
    jewelry: [['shop', 'jewelry']],
    shoe_shop: [['shop', 'shoes']],
    optician: [['shop', 'optician']],
    dentist: [['healthcare', 'dentist']],
    physiotherapist: [['healthcare', 'physiotherapist']],
  };

  /**
   * Geocode a city name to lat/lng using Nominatim (free, no key).
   */
  private static async geocodeCity(city: string): Promise<{ lat: number; lng: number } | null> {
    try {
      const resp = await axios.get('https://nominatim.openstreetmap.org/search', {
        params: { q: `${city}, India`, format: 'json', limit: 1 },
        timeout: 10000,
        headers: { 'User-Agent': 'BizzAuto-LeadFinder/1.0 (+https://bizzautoai.com)' },
      });
      const first = resp.data?.[0];
      if (first?.lat && first?.lon) {
        return { lat: Number(first.lat), lng: Number(first.lon) };
      }
    } catch {
      // fall through
    }
    return null;
  }

  /**
   * Search REAL businesses via OpenStreetMap Overpass API — 100% free, no API key.
   */
  static async searchBusinesses(params: {
    category: string;
    city: string;
    radius?: number;
    businessId: string;
  }): Promise<{ results: BusinessResult[]; searchId: string }> {
    const { category, city, radius = 10, businessId } = params;

    // Geocode city first
    const coords = await this.geocodeCity(city);
    if (!coords) {
      throw new Error(`Could not locate "${city}" on the map. Try a different city name.`);
    }

    // Build Overpass QL query from category tags
    const tagFilters = this.CATEGORY_TAGS[category];
    const radiusMeters = Math.min(radius, 50) * 1000; // cap at 50km

    let nodeFilters: string;
    let wayFilters: string;
    if (tagFilters && tagFilters.length > 0) {
      nodeFilters = tagFilters
        .map(([k, v]) => `node["${k}"="${v}"](around:${radiusMeters},${coords.lat},${coords.lng});`)
        .join('\n');
      wayFilters = tagFilters
        .map(([k, v]) => `way["${k}"="${v}"](around:${radiusMeters},${coords.lat},${coords.lng});`)
        .join('\n');
    } else {
      // Custom/unknown category — use name-based search as fallback
      nodeFilters = `node["name"~"${category}",i](around:${radiusMeters},${coords.lat},${coords.lng});`;
      wayFilters = `way["name"~"${category}",i](around:${radiusMeters},${coords.lat},${coords.lng});`;
    }

    const query = `[out:json][timeout:25];
(
${nodeFilters}
${wayFilters}
);
out body 60;`;

    const resp = await axios.post('https://overpass-api.de/api/interpreter', `data=${encodeURIComponent(query)}`, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      timeout: 30000,
    });

    const elements: any[] = resp.data?.elements || [];
    if (!Array.isArray(elements) || elements.length === 0) {
      throw new Error('No businesses found. Try a different category or city.');
    }

    const results: BusinessResult[] = elements
      .filter((el) => el.tags?.name)
      .map((el) => {
        const tags = el.tags || {};
        const phone = String(tags.phone || tags['contact:phone'] || '').replace(/[^\d+]/g, '');
        const website = tags.website || tags['contact:website'] || null;

        // Build address from OSM addr tags
        const addrParts = [
          tags['addr:housenumber'],
          tags['addr:street'],
          tags['addr:suburb'] || tags['addr:neighbourhood'],
          tags['addr:city'] || city,
        ].filter(Boolean);
        const address = addrParts.length > 0 ? addrParts.join(', ') : `${city}, India`;

        return {
          placeId: `osm_${el.type}_${el.id}`,
          name: tags.name,
          phone: phone.replace(/\D/g, '').slice(-10),
          address,
          rating: 0,
          totalReviews: 0,
          website,
          socialMedia: { facebook: tags.facebook || tags['contact:facebook'] || undefined, instagram: tags.instagram || tags['contact:instagram'] || undefined, twitter: undefined, linkedin: undefined },
          businessStatus: 'OPERATIONAL',
          types: [category],
          location: {
            lat: Number(el.lat) || coords.lat,
            lng: Number(el.lon) || coords.lng,
          },
        };
      })
      .filter((r) => r.name);

    if (results.length === 0) {
      throw new Error('No businesses found. Try a different category or city.');
    }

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
    places: BusinessResult[]
  ): Promise<(BusinessResult & { digitalPresence: DigitalPresence })[]> {
    // Concurrency limit of 5 to avoid fetch storms.
    const CONCURRENCY = 5;
    const results: (BusinessResult & { digitalPresence: DigitalPresence })[] = [];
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
        const hasGoogleBusiness = false; // using OpenStreetMap, not Google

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
            20 // listed on OpenStreetMap (found via search)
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
          tags: ['Lead Finder', 'OpenStreetMap'],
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
            aiModel: 'lead_finder_openstreetmap',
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
