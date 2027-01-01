import { prisma } from '../db.js';
import { AiLeadScoringService } from './ai-lead-scoring.service.js';
import { FollowUpEngineService } from './followup-engine.service.js';
import { WhatsAppSendRouter } from './whatsapp-send-router.service.js';

/**
 * Unified Inbound Pipeline Service
 *
 * One engine for the full lead lifecycle. Runs AFTER the auto-reply + workflow
 * trigger so every WhatsApp inbound (Evolution QR / Meta / virtual) flows
 * through the same steps:
 *
 *   1. Hot / Warm / Cold auto-label (AI scoring)
 *   2. Follow-up scheduling (first inbound only)
 *   3. Rating request (after N inbound messages, once per contact)
 *
 * Every step is gated by per-business `pipelineSettings` (JSON on Business) and
 * is best-effort: a failure in one step never blocks the reply or other steps.
 */

export interface PipelineSettings {
  autoScore: boolean;
  autoFollowUp: boolean;
  followUpDelayHours: number;
  maxFollowUps: number;
  followUpMessage?: string;
  ratingRequest: boolean;
  ratingAfterMessages: number;
  ratingMessage?: string;
  reviewReply: boolean;
}

export const DEFAULT_PIPELINE_SETTINGS: PipelineSettings = {
  autoScore: true,
  autoFollowUp: true,
  followUpDelayHours: 24,
  maxFollowUps: 3,
  ratingRequest: true,
  ratingAfterMessages: 2,
  reviewReply: true,
};

const HOT_WARM_COLD = /^(hot|warm|cold)( lead)?$/i;

export async function getPipelineSettings(businessId: string): Promise<PipelineSettings> {
  try {
    const business = await prisma.business.findUnique({
      where: { id: businessId },
      select: { pipelineSettings: true },
    });
    const stored = (business?.pipelineSettings as Partial<PipelineSettings>) || {};
    return { ...DEFAULT_PIPELINE_SETTINGS, ...stored };
  } catch {
    return { ...DEFAULT_PIPELINE_SETTINGS };
  }
}

export async function savePipelineSettings(
  businessId: string,
  patch: Partial<PipelineSettings>
): Promise<PipelineSettings> {
  const next = { ...(await getPipelineSettings(businessId)), ...patch };
  await prisma.business.update({
    where: { id: businessId },
    data: { pipelineSettings: next as any },
  });
  return next;
}

/**
 * System-managed campaign that pipeline follow-ups attach to.
 * Created once per business, always active, hidden from normal campaign lists
 * via its reserved name.
 */
export async function ensurePipelineCampaign(businessId: string) {
  const existing = await prisma.outreachCampaign.findFirst({
    where: { businessId, name: 'Auto Pipeline Follow-Ups' },
  });
  if (existing) return existing;
  return prisma.outreachCampaign.create({
    data: {
      businessId,
      name: 'Auto Pipeline Follow-Ups',
      status: 'active',
      template: 'Lead pipeline auto follow-up campaign (system-managed)',
    },
  });
}

export async function runInboundPipeline(
  businessId: string,
  contactId: string,
  senderPhone: string,
  _messageText: string,
  opts: { inboundCount?: number } = {}
): Promise<{
  scored?: boolean;
  category?: string;
  followUpsScheduled?: number;
  ratingSent?: boolean;
}> {
  const settings = await getPipelineSettings(businessId);
  const result: Record<string, any> = {};

  const inboundCount =
    opts.inboundCount ??
    (await prisma.message.count({ where: { contactId, direction: 'inbound' } }));

  // A. Hot / Warm / Cold auto-label (kept fresh on every inbound)
  if (settings.autoScore) {
    try {
      const { score, category } = await AiLeadScoringService.scoreContact(contactId, businessId);
      const contact = await prisma.contact.findUnique({
        where: { id: contactId },
        select: { tags: true },
      });
      const tags = ((contact?.tags as string[]) || []).filter((t) => !HOT_WARM_COLD.test(t));
      const label = category === 'hot' ? 'Hot Lead' : category === 'warm' ? 'Warm Lead' : 'Cold Lead';
      tags.push(label);
      await prisma.contact.update({
        where: { id: contactId },
        data: { tags, ...(category === 'hot' ? { stage: 'Hot Lead' } : {}) },
      });
      await prisma.activity
        .create({
          data: {
            businessId,
            contactId,
            type: 'lead_scored',
            title: `Lead scored ${category}`,
            content: `Auto-scored ${score}/100 → ${label}`,
            metadata: { pipeline: 'auto-score', score, category },
            createdBy: 'system',
          },
        })
        .catch(() => {});
      result.scored = true;
      result.category = category;
    } catch (err: any) {
      console.warn('[Pipeline] auto-score failed:', err?.message);
    }
  }

  // B. Follow-up scheduling — only on the FIRST inbound, never re-schedule
  if (settings.autoFollowUp && inboundCount === 1) {
    try {
      const campaign = await ensurePipelineCampaign(businessId);
      const rules: any = {
        delayHours: settings.followUpDelayHours || DEFAULT_PIPELINE_SETTINGS.followUpDelayHours,
        maxFollowUps: settings.maxFollowUps || DEFAULT_PIPELINE_SETTINGS.maxFollowUps,
      };
      if (settings.followUpMessage) rules.templates = [settings.followUpMessage];
      const { scheduled } = await FollowUpEngineService.scheduleFollowUpsForContact({
        businessId,
        campaignId: campaign.id,
        contactId,
        rules,
      });
      result.followUpsScheduled = scheduled;
    } catch (err: any) {
      console.warn('[Pipeline] follow-up scheduling failed:', err?.message);
    }
  }

  // C. Rating request — after N inbound messages, exactly once per contact
  if (settings.ratingRequest) {
    try {
      const contact = await prisma.contact.findUnique({
        where: { id: contactId },
        select: { tags: true },
      });
      const tags = (contact?.tags as string[]) || [];
      if (!tags.includes('rating_requested') && inboundCount >= (settings.ratingAfterMessages || 2)) {
        const msg =
          settings.ratingMessage ||
          'Thank you for your time! 🙏 We would love your feedback — please rate our service 1-5 (just reply with a number).';
        await WhatsAppSendRouter.sendText(businessId, senderPhone, msg, { contactId });
        await prisma.contact.update({
          where: { id: contactId },
          data: { tags: [...tags, 'rating_requested'] },
        });
        await prisma.message.create({
          data: {
            businessId,
            contactId,
            direction: 'outbound',
            type: 'text',
            content: msg,
            status: 'sent',
            metadata: { pipeline: 'rating_request' },
          },
        });
        result.ratingSent = true;
      }
    } catch (err: any) {
      console.warn('[Pipeline] rating request failed:', err?.message);
    }
  }

  return result;
}

export default { getPipelineSettings, savePipelineSettings, runInboundPipeline, ensurePipelineCampaign };
