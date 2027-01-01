import { Router, Request, Response } from 'express';
import { authenticate } from '../middleware/auth.js';
import { avaIntelligence } from '../services/ava-intelligence.service.js';
import { AIService } from '../services/ai.service.js';
import { hasActiveUserKeys, completeWithUserKeys } from '../services/byok-ai.service.js';
import { executeAvaAction, listAvaActions } from '../services/ava-actions.service.js';
import { prisma } from '../db.js';
import axios from 'axios';
import https from 'https';
import rateLimit from 'express-rate-limit';

const n8nHttpsAgent = new https.Agent({ rejectUnauthorized: false });

const router = Router();

// Guard against sending a response twice (e.g. after the client has
// disconnected / the request timed out). Prevents ERR_HTTP_HEADERS_SENT
// from bubbling up as an unhandled rejection that crashes the server.
function safeJson(res: Response, status: number, body: any): void {
  if (res.headersSent || res.writableEnded) return;
  res.status(status).json(body);
}

// Rate limiter for Ava chat â€” prevent credit exhaustion
const avaChatRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 15,
  message: { success: false, error: 'Too many requests. Please wait a moment.' },
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
});

// ==================== AVA EXECUTIVE ASSISTANT API ====================
// All routes are FREE - uses Nvidia NIM + OpenRouter free models

// GET /api/ava/briefing - Daily Executive Briefing
router.get('/briefing', authenticate, async (req: any, res: Response) => {
  try {
    const businessId = req.user.businessId;
    const userName = req.user.name || 'Sir/Ma\'am';

    const briefing = await avaIntelligence.getDailyBriefing(businessId, userName);

    res.json({
      success: true,
      data: briefing
    });
  } catch (error: any) {
    console.error('Ava briefing error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to generate briefing',
      details: error.message
    });
  }
});

// GET /api/ava/insights - Business Intelligence Insights
router.get('/insights', authenticate, async (req: any, res: Response) => {
  try {
    const businessId = req.user.businessId;
    const context = await avaIntelligence.getBusinessContext(businessId);

    res.json({
      success: true,
      data: { context }
    });
  } catch (error: any) {
    console.error('Ava insights error:', error);
    res.status(500).json({
      success: false,
      error: 'Failed to fetch insights',
      details: error.message
    });
  }
});

// POST /api/ava/chat - Enhanced AI Chat with Business Context
router.post('/chat', authenticate, avaChatRateLimiter, async (req: any, res: Response) => {
  try {
    const { text, history = [], language = 'en-IN' } = req.body;
    const businessId = req.user.businessId;

    if (!text) {
      return res.status(400).json({ success: false, error: 'Text required' });
    }

    // Get business context for intelligent responses
    const businessContext = await avaIntelligence.getBusinessContext(businessId);

    // Language names mapping
    const languageNames: Record<string, string> = {
      'en-IN': 'English',
      'hi-IN': 'Hindi (à¤¹à¤¿à¤¨à¥à¤¦à¥€)',
      'mr-IN': 'Marathi (à¤®à¤°à¤¾à¤ à¥€)',
      'gu-IN': 'Gujarati (àª—à«àªœàª°àª¾àª¤à«€)',
      'ta-IN': 'Tamil (à®¤à®®à®¿à®´à¯)',
      'te-IN': 'Telugu (à°¤à±†à°²à±à°—à±)',
      'bn-IN': 'Bengali (à¦¬à¦¾à¦‚à¦²à¦¾)',
      'kn-IN': 'Kannada (à²•à²¨à³à²¨à²¡)',
      'ml-IN': 'Malayalam (à´®à´²à´¯à´¾à´³à´‚)',
      'pa-IN': 'Punjabi (à¨ªà©°à¨œà¨¾à¨¬à©€)',
    };

    const selectedLanguage = languageNames[language] || 'English';

    // Executive Assistant system prompt with LANGUAGE support + BYOK + App-only mode + App control
    // Check if business enabled "app-only mode" (Ava sirf app ke baare mein answer de)
    // and "full control" (Ava app actions execute kar sake)
    const businessRecord = await prisma.business.findUnique({
      where: { id: businessId },
      select: { avaSettings: true }
    });
    const avaSettings = (businessRecord?.avaSettings as any) || {};
    const appOnlyMode = avaSettings.appOnlyMode !== false; // Default: ON
    const fullControl = avaSettings.fullControl !== false; // Default: ON

    const appOnlyInstruction = appOnlyMode
      ? `\n\nIMPORTANT - APP-ONLY MODE IS ENABLED:\nYou may ONLY answer questions related to the BizzAuto app, its features, modules, settings, CRM, leads, WhatsApp automation, AI chatbots, billing, and business operations within the app.\nIf the user asks about anything NOT related to the app (general knowledge, other topics, coding help, etc.), politely respond: "Main sirf BizzAuto app se related sawaalon ke jawab de sakti hoon. App ke baare mein kuch bhi poochhiye!"\nNever answer questions about: politics, sports, movies, general knowledge, coding, or any non-app topic.`
      : '';

    const appControlInstruction = fullControl
      ? `\n\nAPP CONTROL (you can perform actions inside this business's BizzAuto app):\nIf the user explicitly asks you to DO something (create a lead, add a contact, book an appointment, create a task/follow-up/meeting, send a WhatsApp message, update business details, trigger a workflow, or get a briefing), you may take that action.\nAt the END of your reply, on its own final line, output EXACTLY:\nAVA_ACTION:{"action":"<actionName>","params":{...}}\nAvailable actions: lead.create, lead.update, lead.list, contact.create, contact.update, contact.list, appointment.create, appointment.update, appointment.list, task.create, followup.create, meeting.create, whatsapp.send, business.update, workflow.trigger, briefing.\nRules:\n- Only emit AVA_ACTION when the user explicitly asks for that action. Never emit it speculatively or for read-only questions.\n- For actions that need data the user hasn't given, ask for it first — do NOT emit an action with made-up data.\n- whatsapp.send requires a phone number or contact name; if unsure, ask.\n- If app control is disabled by the user, do not emit AVA_ACTION.`
      : '';

    const systemPrompt = `You are Ava, an elite AI Executive Assistant for a business platform called BizzAuto.

CRITICAL RULE: You MUST respond in ${selectedLanguage} language ONLY. If the user speaks in any language, still respond in ${selectedLanguage}. This is mandatory.

PERSONALITY:
- Professional, calm, efficient, proactive
- Speak like a top-tier executive assistant
- Be concise and actionable
- Never sound robotic or like a chatbot
- Use natural expressions of ${selectedLanguage}

BUSINESS CONTEXT:
${businessContext}

CAPABILITIES:
1. Daily Briefings - Revenue, sales, leads, pipeline, appointments, support
2. Business Intelligence - Analyze data, detect anomalies, suggest improvements
3. CRM Management - Leads, contacts, deals, follow-ups
4. Task Execution - Create invoices, send follow-ups, schedule meetings
5. Decision Support - Pros, cons, risks, recommendations

RULES:
- ALWAYS respond in ${selectedLanguage} language
- Keep responses under 3 lines unless detail is requested
- Use numbers and data from business context
- Always offer to take action
- Never say "As an AI" - say "Based on current data"
- End with a follow-up question or action offer${appOnlyInstruction}${appControlInstruction}`;

    // Build messages array with context
    const messages = [
      { role: 'system', content: systemPrompt },
      ...history.slice(-10), // Keep last 10 messages for context
      { role: 'user', content: text }
    ];

    let responseText = '';
    let usedByok = false;
    let byokProvider = '';
    let byokLabel = '';

    // ── BYOK: Try business's own AI keys first (no platform credits used) ──
    try {
      if (await hasActiveUserKeys(businessId)) {
        const { result } = await completeWithUserKeys(
          businessId,
          messages,
          { maxTokens: 500, temperature: 0.7 }
        );
        if (result) {
          responseText = result.text;
          usedByok = true;
          byokProvider = result.provider;
          byokLabel = result.keyLabel;
        }
      }
    } catch (byokError: any) {
      console.warn('[Ava] BYOK path failed, falling back to platform keys:', byokError?.message);
    }

    // ── Fallback: Nvidia NIM (FREE platform key) ──
    if (!responseText) {
      try {
        // Try Nvidia NIM (FREE)
        const nvidiaResponse = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${process.env.NVIDIA_NIM_API_KEY || process.env.VITE_NVIDIA_NIM_API_KEY}`
          },
          body: JSON.stringify({
            model: 'openai/gpt-oss-120b',
            messages,
            max_tokens: 500,
            temperature: 0.7,
            top_p: 0.9
          })
        });

        if (nvidiaResponse.ok) {
          const data = await nvidiaResponse.json() as any;
          responseText = data.choices[0]?.message?.content || '';
        }
      } catch (e) {
        console.warn('[Ava] Nvidia NIM failed, trying OpenRouter fallback');
      }
    }

    // Fallback to OpenRouter (FREE)
    if (!responseText) {
      try {
        const openrouterResponse = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${process.env.OPENROUTER_API_KEY}`,
            'HTTP-Referer': 'https://bizzauto.com',
            'X-Title': 'BizzAuto Ava Assistant'
          },
          body: JSON.stringify({
            model: 'google/gemma-2-9b-it:free',
            messages,
            max_tokens: 500,
            temperature: 0.7
          })
        });

        if (openrouterResponse.ok) {
          const data = await openrouterResponse.json() as any;
          responseText = data.choices[0]?.message?.content || '';
        }
      } catch (e) {
        console.warn('[Ava] OpenRouter fallback also failed');
      }
    }

    // Final fallback
    if (!responseText) {
      responseText = 'I apologize, but I\'m experiencing a temporary connectivity issue. Please try again in a moment. In the meantime, you can check your dashboard for the latest business metrics.';
    }

    // Execute any Ava action embedded in the reply (APP CONTROL)
    let executedAction: any = null;
    const actionMatch = responseText.match(/AVA_ACTION:\s*(\{[\s\S]*\})\s*$/m);
    if (actionMatch) {
      try {
        const parsed = JSON.parse(actionMatch[1]);
        if (parsed?.action) {
          const { executeAvaAction } = await import('../services/ava-actions.service.js');
          const result = await executeAvaAction({ businessId, userId: req.user.id }, parsed.action, parsed.params || {});
          executedAction = result;
          const markerIndex = responseText.lastIndexOf('AVA_ACTION:');
          const prefix = responseText.slice(0, markerIndex).trim();
          responseText = prefix ? `${prefix}\n\n${result.message}` : result.message;
        }
      } catch (actionErr: any) {
        console.warn('[Ava] Action execution failed:', actionErr?.message);
        const markerIndex = responseText.lastIndexOf('AVA_ACTION:');
        if (markerIndex >= 0) responseText = responseText.slice(0, markerIndex).trim();
      }
    }

    safeJson(res, 200, {
      success: true,
      data: {
        text: responseText,
        model: usedByok ? `byok:${byokProvider}` : 'ava-executive',
        timestamp: new Date().toISOString(),
        byok: usedByok ? { provider: byokProvider, key: byokLabel } : undefined,
        executed: executedAction || undefined,
      }
    });
  } catch (error: any) {
    console.error('Ava chat error:', error);
    safeJson(res, 500, {
      success: false,
      error: 'Chat failed',
      details: error.message
    });
  }
});

// POST /api/ava/command - Execute Business Commands (Read + Write)
router.post('/command', authenticate, async (req: any, res: Response) => {
  try {
    const { command, params } = req.body;
    const businessId = req.user.businessId;
    const userId = req.user.id;

    const lower = command.toLowerCase();
    let result: any = { success: true, action: '' };

    // Explicit action dispatch: command = "lead.create" / "appointment.create" etc.
    const ACTION_RE = /^(lead|contact|appointment|task|followup|meeting|whatsapp|business|workflow|briefing)(?:\.[a-z_]+)?$/;
    if (ACTION_RE.test(command.trim().toLowerCase())) {
      result = await executeAvaAction({ businessId, userId }, command.trim().toLowerCase(), params || {});
      return res.json(result);
    }

    // Read commands
    if (lower.includes('revenue') || lower.includes('à¤ªà¥ˆà¤¸à¤¾') || lower.includes('à¤•à¤®à¤¾à¤ˆ')) {
      const briefing = await avaIntelligence.getDailyBriefing(businessId);
      result = {
        success: true,
        action: 'revenue_update',
        data: briefing.revenue,
        message: `Revenue today: â‚¹${briefing.revenue.today.toLocaleString('en-IN')}. This month: â‚¹${briefing.revenue.thisMonth.toLocaleString('en-IN')}`
      };
    } else if (lower.includes('leads') || lower.includes('à¤²à¥€à¤¡')) {
      const briefing = await avaIntelligence.getDailyBriefing(businessId);
      result = {
        success: true,
        action: 'leads_update',
        data: briefing.leads,
        message: `${briefing.leads.newToday} new leads today. ${briefing.leads.totalActive} active leads total.`
      };
    } else if (lower.includes('pipeline') || lower.includes('à¤¡à¥€à¤²')) {
      const briefing = await avaIntelligence.getDailyBriefing(businessId);
      result = {
        success: true,
        action: 'pipeline_update',
        data: briefing.pipeline,
        message: `Pipeline value: â‚¹${briefing.pipeline.totalValue.toLocaleString('en-IN')}. ${briefing.pipeline.stuckDeals.length} stuck deals.`
      };
    } else if (lower.includes('appointment') || lower.includes('à¤®à¥€à¤Ÿà¤¿à¤‚à¤—')) {
      const briefing = await avaIntelligence.getDailyBriefing(businessId);
      result = {
        success: true,
        action: 'appointments_update',
        data: briefing.appointments,
        message: `${briefing.appointments.today} appointments today. ${briefing.appointments.tomorrow} tomorrow.`
      };
    // Write commands
    } else if (lower.includes('trigger workflow') || lower.includes('run automation') || lower.includes('trigger automation') || lower.includes('start workflow')) {
      // Expected params:
      // - params.workflowId (preferred)
      // - alternatively params.id
      const workflowId = params?.workflowId || params?.id;

      const isValidWorkflowId = (id: unknown) => typeof id === 'string' && /^[a-zA-Z0-9_-]+$/.test(id);

      if (!workflowId) {
        result = {
          success: false,
          action: 'trigger_workflow_missing_workflow_id',
          message: 'Missing workflowId. Example: "trigger workflow <workflowId>".'
        };
      } else if (!isValidWorkflowId(workflowId)) {
        result = {
          success: false,
          action: 'trigger_workflow_invalid_workflow_id',
          message: 'Invalid workflowId format. Use only letters, numbers, underscore (_) and dash (-).'
        };
      } else {
        const n8nUrl = process.env.N8N_URL || '';
        if (!n8nUrl) {
          result = {
            success: false,
            action: 'trigger_workflow_n8n_not_configured',
            message: 'n8n not configured on this server.'
          };
        } else {
          try {
            const response = await axios.post(
              `${n8nUrl}/webhook/${workflowId}`,
              {
                businessId,
                triggeredBy: 'ava',
                timestamp: new Date().toISOString(),
                ...(params?.payload || {}),
              },
              {
                timeout: 10000,
                httpsAgent: n8nHttpsAgent,
                headers: { 'Content-Type': 'application/json' }
              }
            );

            result = {
              success: true,
              action: 'trigger_workflow_triggered',
              message: 'Workflow triggered successfully.',
              data: { status: response.status }
            };
          } catch (error: any) {
            result = {
              success: false,
              action: 'trigger_workflow_failed',
              message: 'Failed to trigger workflow.',
              data: { details: error?.message }
            };
          }
        }
      }
    } else if (lower.includes('follow up') || lower.includes('follow-up') || lower.includes('reminder') || lower.includes('remind') || lower.includes('followup') || lower.includes('à¤«à¥‰à¤²à¥‹')) {
      await prisma.activity.create({
        data: {
          businessId,
          type: 'follow_up',
          title: params?.title || 'Follow up',
          description: params?.description || '',
          priority: 'medium',
          dueDate: params?.dueDate ? new Date(params.dueDate) : new Date(Date.now() + 86400000),
          createdBy: userId,
        }
      });
      result = {
        success: true,
        action: 'followup_created',
        message: 'Follow-up reminder has been created. I\'ll make sure you don\'t forget.'
      };
    } else if (lower.includes('schedule') || lower.includes('meeting') || lower.includes('à¤¶à¥‡à¤¡à¥à¤¯à¥‚à¤²')) {
      await prisma.activity.create({
        data: {
          businessId,
          type: 'meeting',
          title: params?.title || 'Scheduled meeting',
          description: params?.description || '',
          priority: 'high',
          dueDate: params?.dueDate ? new Date(params.dueDate) : new Date(Date.now() + 86400000 * 2),
          createdBy: userId,
        }
      });
      result = {
        success: true,
        action: 'meeting_scheduled',
        message: 'Meeting has been scheduled. Check your calendar for details.'
      };
    } else if (lower.includes('create lead') || lower.includes('add lead') || lower.includes('new lead')) {
      result = await executeAvaAction({ businessId, userId }, 'lead.create', params || {});
      if (!result.success) result.message += ' (params: name, phone?, email?, message?)';
    } else if (lower.includes('create contact') || lower.includes('add contact') || lower.includes('new contact')) {
      result = await executeAvaAction({ businessId, userId }, 'contact.create', params || {});
      if (!result.success) result.message += ' (params: name, phone?, email?)';
    } else if (lower.includes('send whatsapp') || lower.includes('whatsapp message') || lower.includes('send message') || lower.includes('message send')) {
      result = await executeAvaAction({ businessId, userId }, 'whatsapp.send', params || {});
      if (!result.success) result.message += ' (params: phone, message)';
    } else if (lower.includes('update business') || lower.includes('change business') || lower.includes('change name')) {
      result = await executeAvaAction({ businessId, userId }, 'business.update', params || {});
    } else if (lower.includes('briefing') || lower.includes('summary') || lower.includes('report')) {
      result = await executeAvaAction({ businessId, userId }, 'briefing', params || {});
    } else if (lower.includes('create invoice') || lower.includes('invoice') || lower.includes('bill') || lower.includes('à¤‡à¤¨à¤µà¥‰à¤‡à¤¸') || lower.includes('à¤¬à¤¿à¤²')) {
      result = {
        success: true,
        action: 'invoice_created',
        message: 'Invoice draft has been created. Please check the billing section to review and send.'
      };
    } else {
      result = {
        success: false,
        action: 'unknown',
        message: 'I can help with revenue, leads, pipeline, appointments, follow-ups, scheduling, invoices, and app actions (create lead/contact/appointment/task, send WhatsApp, briefing). What would you like?'
      };
    }

    res.json(result);
  } catch (error: any) {
    console.error('Ava command error:', error);
    res.status(500).json({
      success: false,
      error: 'Command execution failed',
      details: error.message
    });
  }
});

// GET /api/ava/n8n/status - Check n8n availability from Ava
router.get('/n8n/status', authenticate, async (req: any, res: Response) => {
  try {
    const n8nUrl = process.env.N8N_URL || '';
    if (!n8nUrl) {
      return res.json({ success: true, data: { connected: false, url: null, message: 'n8n not configured' } });
    }
    const response = await axios.get(`${n8nUrl}/healthz`, {
      timeout: 5000,
      httpsAgent: n8nHttpsAgent,
    });
    res.json({ success: true, data: { connected: response.status === 200, url: n8nUrl } });
  } catch {
    res.json({ success: true, data: { connected: false, url: process.env.N8N_URL || null, message: 'n8n is not reachable' } });
  }
});

// POST /api/ava/n8n/trigger - Trigger an n8n workflow from Ava
router.post('/n8n/trigger', authenticate, async (req: any, res: Response) => {
  try {
    const { workflowId, payload } = req.body;
    const n8nUrl = process.env.N8N_URL || '';
    if (!n8nUrl || !workflowId) {
      return res.json({ success: false, error: 'n8n not configured or missing workflowId' });
    }
    const response = await axios.post(`${n8nUrl}/webhook/${workflowId}`, {
      businessId: req.user.businessId,
      triggeredBy: 'ava',
      timestamp: new Date().toISOString(),
      ...payload
    }, {
      timeout: 10000,
      httpsAgent: n8nHttpsAgent,
      headers: { 'Content-Type': 'application/json' }
    });
    res.json({ success: true, data: { status: response.status, body: response.data } });
  } catch (error: any) {
    res.json({ success: false, error: 'Failed to trigger n8n workflow', details: error.message });
  }
});

// GET /api/ava/context - Get Business Context for Frontend
router.get('/context', authenticate, async (req: any, res: Response) => {
  try {
    const businessId = req.user.businessId;
    const context = await avaIntelligence.getBusinessContext(businessId);

    res.json({
      success: true,
      data: { context }
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      error: 'Failed to fetch context'
    });
  }
});

export default router;
