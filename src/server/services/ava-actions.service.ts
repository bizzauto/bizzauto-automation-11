import { prisma } from '../db.js';

export interface AvaActionContext {
  businessId: string;
  userId: string;
}

export interface AvaActionResult {
  success: boolean;
  action: string;
  message: string;
  data?: any;
}

const ACTIONS = [
  'lead.create', 'lead.update', 'lead.list',
  'contact.create', 'contact.update', 'contact.list',
  'appointment.create', 'appointment.update', 'appointment.list',
  'task.create', 'followup.create', 'meeting.create',
  'whatsapp.send',
  'business.update',
  'workflow.trigger',
  'briefing',
];

export function listAvaActions(): string[] {
  return ACTIONS;
}

function asString(v: any): string | undefined {
  if (v === undefined || v === null) return undefined;
  return String(v).trim() || undefined;
}

export async function executeAvaAction(ctx: AvaActionContext, action: string, params: any = {}): Promise<AvaActionResult> {
  const { businessId, userId } = ctx;
  const a = (action || '').trim().toLowerCase();

  try {
    switch (a) {
      case 'lead.create': {
        const name = asString(params.name || params.title || params.leadName);
        if (!name) return { success: false, action: a, message: 'Lead name is required. Example: { action:"lead.create", params:{ name, phone?, email?, message? } }' };
        const lead = await prisma.lead.create({
          data: {
            businessId,
            name,
            phone: asString(params.phone) || null,
            email: asString(params.email) || null,
            notes: asString(params.notes || params.message) || null,
            source: asString(params.source) || 'ava',
            status: 'new',
          } as any,
        });
        return { success: true, action: a, message: `Lead created: ${name}${params.phone ? ` (${params.phone})` : ''}.`, data: lead };
      }
      case 'lead.update': {
        const id = asString(params.id || params.leadId);
        if (!id) return { success: false, action: a, message: 'Lead id is required.' };
        const data: any = {};
        if (params.status !== undefined) data.status = asString(params.status);
        if (params.notes !== undefined) data.notes = asString(params.notes);
        if (params.score !== undefined) data.score = Number(params.score);
        const lead = await prisma.lead.update({ where: { id }, data });
        return { success: true, action: a, message: `Lead updated (${lead.name}).`, data: lead };
      }
      case 'lead.list': {
        const limit = Math.min(Number(params.limit) || 10, 50);
        const where: any = { businessId };
        if (params.status) where.status = asString(params.status);
        const leads = await prisma.lead.findMany({ where, orderBy: { createdAt: 'desc' }, take: limit });
        return { success: true, action: a, message: `${leads.length} lead(s) found.`, data: leads };
      }
      case 'contact.create': {
        const name = asString(params.name);
        if (!name) return { success: false, action: a, message: 'Contact name is required.' };
        const contact = await prisma.contact.create({
          data: {
            businessId,
            name,
            phone: asString(params.phone) || null,
            email: asString(params.email) || null,
            company: asString(params.company) || null,
            source: asString(params.source) || 'ava',
          },
        });
        return { success: true, action: a, message: `Contact created: ${name}.`, data: contact };
      }
      case 'contact.update': {
        const id = asString(params.id || params.contactId);
        if (!id) return { success: false, action: a, message: 'Contact id is required.' };
        const data: any = {};
        if (params.name !== undefined) data.name = asString(params.name);
        if (params.phone !== undefined) data.phone = asString(params.phone);
        if (params.email !== undefined) data.email = asString(params.email);
        if (params.status !== undefined) data.status = asString(params.status);
        if (params.notes !== undefined) data.notes = asString(params.notes);
        const contact = await prisma.contact.update({ where: { id }, data });
        return { success: true, action: a, message: `Contact updated (${contact.name}).`, data: contact };
      }
      case 'contact.list': {
        const limit = Math.min(Number(params.limit) || 10, 50);
        const where: any = { businessId };
        if (params.status) where.status = asString(params.status);
        const contacts = await prisma.contact.findMany({ where, orderBy: { createdAt: 'desc' }, take: limit });
        return { success: true, action: a, message: `${contacts.length} contact(s) found.`, data: contacts };
      }
      case 'appointment.create': {
        const contactId = asString(params.contactId);
        const title = asString(params.title || params.service);
        const start = params.startAt || params.startTime || params.date;
        if (!contactId || !title || !start) return { success: false, action: a, message: 'contactId, title, startAt are required.' };
        const startDate = new Date(start);
        if (isNaN(startDate.getTime())) return { success: false, action: a, message: 'Invalid startAt date.' };
        const end = params.endAt || params.endTime ? new Date(params.endAt || params.endTime) : new Date(startDate.getTime() + 60 * 60 * 1000);
        const appt = await prisma.appointment.create({
          data: {
            businessId,
            contactId,
            title,
            service: asString(params.service) || null,
            startTime: startDate,
            endTime: end,
            isOnline: params.isOnline === true,
            meetingLink: asString(params.meetingLink) || null,
            location: asString(params.location) || null,
            description: asString(params.description) || null,
            createdBy: userId,
          },
        });
        return { success: true, action: a, message: `Appointment booked: ${title} at ${startDate.toLocaleString('en-IN')}.`, data: appt };
      }
      case 'appointment.update': {
        const id = asString(params.id || params.appointmentId);
        if (!id) return { success: false, action: a, message: 'Appointment id is required.' };
        const data: any = {};
        if (params.status !== undefined) data.status = asString(params.status);
        if (params.title !== undefined) data.title = asString(params.title);
        if (params.startTime !== undefined) data.startTime = new Date(params.startTime);
        if (params.endTime !== undefined) data.endTime = new Date(params.endTime);
        const appt = await prisma.appointment.update({ where: { id }, data });
        return { success: true, action: a, message: `Appointment updated (${appt.title}).`, data: appt };
      }
      case 'appointment.list': {
        const limit = Math.min(Number(params.limit) || 10, 50);
        const where: any = { businessId };
        if (params.status) where.status = asString(params.status);
        const appts = await prisma.appointment.findMany({ where, orderBy: { startTime: 'asc' }, take: limit });
        return { success: true, action: a, message: `${appts.length} appointment(s).`, data: appts };
      }
      case 'task.create':
      case 'followup.create':
      case 'meeting.create': {
        const type = a === 'task.create' ? 'task' : a === 'followup.create' ? 'follow_up' : 'meeting';
        const title = asString(params.title || params.subject) || (type === 'follow_up' ? 'Follow up' : type === 'meeting' ? 'Scheduled meeting' : 'Task');
        const activity = await prisma.activity.create({
          data: {
            businessId,
            type,
            title,
            description: asString(params.description) || null,
            priority: asString(params.priority) || 'medium',
            dueDate: params.dueDate ? new Date(params.dueDate) : new Date(Date.now() + 86400000),
            contactId: asString(params.contactId) || null,
            createdBy: userId,
          },
        });
        return { success: true, action: a, message: `${title} created (due ${activity.dueDate?.toLocaleString('en-IN')}).`, data: activity };
      }
      case 'whatsapp.send': {
        const phone = asString(params.phone || params.to);
        const message = asString(params.message || params.text || params.body);
        if (!phone || !message) return { success: false, action: a, message: 'phone and message are required.' };
        const { sendWhatsAppMessage } = await import('./ai-auto-reply.service.js');
        const ok = await sendWhatsAppMessage(businessId, phone, message);
        return { success: ok, action: a, message: ok ? `WhatsApp message sent to ${phone}.` : `Failed to send WhatsApp message to ${phone}.`, data: { phone, message } };
      }
      case 'business.update': {
        const data: any = {};
        if (params.name !== undefined) data.name = asString(params.name);
        if (params.phone !== undefined) data.phone = asString(params.phone);
        if (params.email !== undefined) data.email = asString(params.email);
        if (params.city !== undefined) data.city = asString(params.city);
        if (params.timezone !== undefined) data.timezone = asString(params.timezone);
        const { encryptBusinessData } = await import('./secrets.service.js');
        const updated = await prisma.business.update({ where: { id: businessId }, data: encryptBusinessData(data) });
        return { success: true, action: a, message: `Business details updated (${updated.name}).`, data: updated };
      }
      case 'workflow.trigger': {
        const workflowId = asString(params.workflowId || params.id);
        if (!workflowId) return { success: false, action: a, message: 'workflowId is required.' };
        if (!/^[a-zA-Z0-9_-]+$/.test(workflowId)) return { success: false, action: a, message: 'Invalid workflowId format.' };
        const n8nUrl = process.env.N8N_URL || '';
        if (!n8nUrl) return { success: false, action: a, message: 'n8n not configured on this server.' };
        const { default: axios } = await import('axios');
        const https = await import('https');
        const agent = new https.Agent({ rejectUnauthorized: false });
        const response = await axios.post(`${n8nUrl}/webhook/${workflowId}`, { businessId, triggeredBy: 'ava', timestamp: new Date().toISOString(), ...(params.payload || {}) }, { timeout: 10000, httpsAgent: agent, headers: { 'Content-Type': 'application/json' } });
        return { success: true, action: a, message: 'Workflow triggered successfully.', data: { status: response.status } };
      }
      case 'briefing': {
        const { avaIntelligence } = await import('./ava-intelligence.service.js');
        const b = await avaIntelligence.getDailyBriefing(businessId);
        return { success: true, action: a, message: `Revenue today: ₹${b.revenue.today.toLocaleString('en-IN')}. Leads: ${b.leads.newToday} new today. Pipeline: ₹${b.pipeline.totalValue.toLocaleString('en-IN')}.`, data: b };
      }
      default:
        return {
          success: false,
          action: a,
          message: `Unknown action "${a}". Available: ${ACTIONS.join(', ')}.`,
        };
    }
  } catch (err: any) {
    console.error('[AvaAction] Error:', err?.message);
    return { success: false, action: a, message: `Action failed: ${err?.message || 'unknown error'}` };
  }
}
