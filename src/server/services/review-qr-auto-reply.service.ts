import { prisma } from '../db.js';
import { emitEvent } from '../events/eventBus.js';
import { GoogleBusinessApiV2 } from './google-business-api-v2.service.js';
import { decrypt } from '../utils/auth.js';
import { getPipelineSettings } from './inbound-pipeline.service.js';

/**
 * Google review QR / auto-reply pass.
 *
 * Two modes per business (pipelineSettings.reviewReply):
 *  - true (default): IN-APP — syncs reviews and posts AI replies directly via
 *    the Google Business Profile API. No external automation needed.
 *  - false: DELEGATED — emits `review.sync_requested` events for the n8n
 *    layer (legacy behavior).
 *
 * In-app mode is safe against double replies: a review is skipped when Google
 * already has a reply, or when the local Review row is already marked replied.
 *
 * Return shape matches the caller in src/server/index.ts:
 *   Array<{ replied: boolean; reviewId?: string; error?: string }>
 *
 * @param dryRun when true, replies are drafted but NOT posted (preview only).
 */
export async function runReviewQrAutoReplyPass(
  dryRun = false
): Promise<Array<{ replied: boolean; reviewId?: string; error?: string }>> {
  const results: Array<{ replied: boolean; reviewId?: string; error?: string }> = [];

  try {
    const businesses = await prisma.business.findMany({
      where: {
        gbpAccessToken: { not: null },
        gbpAccountId: { not: null },
        gbpLocationId: { not: null },
      },
      select: {
        id: true,
        name: true,
        gbpAccessToken: true,
        gbpAccountId: true,
        gbpLocationId: true,
      },
    });

    for (const business of businesses) {
      try {
        const settings = await getPipelineSettings(business.id);

        // Delegated mode (n8n): keep the legacy event-bus handoff.
        if (settings.reviewReply === false) {
          await emitEvent(
            'review.sync_requested',
            { businessId: business.id, dryRun, source: 'review-qr-auto-reply-pass' },
            { businessId: business.id }
          );
          continue;
        }

        // In-app mode: reply directly via GBP API.
        const accessToken = decrypt(business.gbpAccessToken || '');
        if (!accessToken) continue;

        const { reviews } = await GoogleBusinessApiV2.getReviews(
          accessToken,
          business.gbpAccountId as string,
          business.gbpLocationId as string,
          { pageSize: 25 }
        );

        for (const rv of reviews || []) {
          try {
            const reviewId = rv.name?.split('/').pop();
            if (!reviewId) continue;

            // Already replied on Google — never double-post.
            if (rv.reviewReply?.comment) continue;

            // Already replied locally — skip.
            const existing = await prisma.review.findFirst({
              where: { businessId: business.id, externalId: reviewId },
            });
            if (existing?.replyStatus === 'sent' && existing?.replyText) continue;

            if (!GoogleBusinessApiV2.isAIReplyEnabled()) continue;

            const { reply } = await GoogleBusinessApiV2.generateAIReviewReply(
              rv as any,
              business.name || ''
            );
            if (!reply) continue;

            if (dryRun) {
              results.push({ replied: false, reviewId });
              continue;
            }

            await GoogleBusinessApiV2.replyToReview(
              accessToken,
              business.gbpAccountId as string,
              business.gbpLocationId as string,
              reviewId,
              reply
            );

            const starMap: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };
            const rating = starMap[rv.starRating as string] || 5;

            await prisma.review.upsert({
              where: { id: existing?.id || '' },
              update: { replyText: reply, repliedAt: new Date(), replyStatus: 'sent', isRead: true },
              create: {
                businessId: business.id,
                platform: 'google',
                externalId: reviewId,
                reviewerName: rv.reviewer?.displayName || 'Anonymous',
                rating,
                text: rv.comment || '',
                replyText: reply,
                repliedAt: new Date(),
                replyStatus: 'sent',
                isRead: true,
                reviewDate: rv.createTime ? new Date(rv.createTime) : undefined,
              },
            });

            results.push({ replied: true, reviewId });
          } catch (err: any) {
            results.push({ replied: false, reviewId: rv.name, error: err?.message });
          }
        }
      } catch (err: any) {
        results.push({ replied: false, error: err?.message });
      }
    }
  } catch (err: any) {
    console.error('[ReviewQrPass] discovery failed:', err?.message);
  }

  return results;
}

export default { runReviewQrAutoReplyPass };
