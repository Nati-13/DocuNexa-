/**
 * DocuNexa — Optional, Gated Telegram AI PDF Specialist
 * AI provider requests are routed through the centralized gateway and strict provider safety policy.
 * The gateway pins NVIDIA requests to its approved Nemotron 3 Ultra model; legacy model overrides are rejected.
 */

import {
  findTool,
  getPdfUnitCutterKnowledge,
  getVerifiedPdfTools,
} from './knowledge';
import { getActiveSiteUrl } from './constants';
import { getUserHistory, appendUserMessage } from './memory';
import { isAiEnabled } from '@/lib/security/killSwitches';
import { AiGateway } from '@/lib/ai/gateway';
import {
  AiKillSwitchError,
  AiBudgetExceededError,
  AiQuotaExceededError,
  AiPricingError,
  AiProviderUnavailableError,
} from '@/lib/ai/types';

/**
 * Checks whether Telegram AI assistant features are active.
 *
 * POLICY (DocuNexa 2.0 Phase 2 / Phase 3 Option B):
 * 1. AI is disabled by default in every environment.
 * 2. Requires global AI affirmative enablement (DOCUNEXA_AI_ENABLED === 'true').
 * 3. Overridden by emergency kill switches (DOCUNEXA_KILL_SWITCH_AI, DOCUNEXA_KILL_SWITCH_TELEGRAM).
 * 4. Independent Telegram AI feature flag: strictly disabled by default (DOCUNEXA_TELEGRAM_AI_ENABLED === 'true').
 * 5. Under Phase 3 Option B, customer support is strictly human-operated.
 */
export function isTelegramAiEnabled(): boolean {
  if (!isAiEnabled()) {
    return false;
  }
  if (process.env.DOCUNEXA_KILL_SWITCH_TELEGRAM === 'true') {
    return false;
  }
  return process.env.DOCUNEXA_TELEGRAM_AI_ENABLED === 'true';
}

export interface AiResponseResult {
  ok: boolean;
  text: string;
  toolCallExecuted?: string;
  ticketData?: {
    category: string;
    description: string;
    toolSlug?: string;
  };
  suggestedButtons?: Array<Array<{ text: string; url?: string; callback_data?: string }>>;
  error?: string;
}

const ALLOWED_TOOLS = [
  'get_tool_info',
  'get_unit_cutter_guide',
  'create_support_ticket',
  'check_ticket_status',
] as const;

type AllowedToolName = typeof ALLOWED_TOOLS[number];

/**
 * Official OpenAI-compatible Tool Definition schemas for NVIDIA Chat Completions
 */
const TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'get_tool_info',
      description: 'Get verified details, description, capabilities, and direct URL for a tool in the current public DocuNexa catalogue.',
      parameters: {
        type: 'object',
        properties: {
          tool_slug_or_name: {
            type: 'string',
            description: 'Slug or name of the tool, e.g. "split-pdf", "ocr-pdf", "merge-pdf", "compress-pdf", "word-to-pdf".',
          },
        },
        required: ['tool_slug_or_name'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_unit_cutter_guide',
      description: 'Get in-depth instructions and troubleshooting for the flagship PDF Unit Cutter tool (TOC auto-detection, page-range syntax, offset calibration).',
      parameters: {
        type: 'object',
        properties: {
          specific_issue: {
            type: 'string',
            description: 'Optional problem description, e.g. "scanned pdf", "offset mismatch", "invalid range".',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_support_ticket',
      description: 'Initiate or create a structured customer support ticket when the user reports a problem, complaint, or wants human assistance.',
      parameters: {
        type: 'object',
        properties: {
          category: {
            type: 'string',
            enum: [
              'PDF tool problem',
              'PDF Unit Cutter problem',
              'Account or login problem',
              'Payment or subscription issue',
              'Bug report',
              'Feature request',
              'Other complaint',
            ],
            description: 'Category of the complaint or inquiry.',
          },
          description: {
            type: 'string',
            description: 'Clear summary of the user issue or complaint.',
          },
          tool_slug: {
            type: 'string',
            description: 'Affected tool slug if applicable (e.g. "pdf-unit-cutter", "ocr-pdf").',
          },
        },
        required: ['category', 'description'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'check_ticket_status',
      description: 'Check the status of an existing customer support ticket using its reference ID.',
      parameters: {
        type: 'object',
        properties: {
          ticket_ref: {
            type: 'string',
            description: 'Ticket reference code, e.g. "TG-M12345-ABCD".',
          },
        },
        required: ['ticket_ref'],
      },
    },
  },
];

/**
 * Builds the authoritative system prompt with the full PDF tools catalog
 */
function buildSystemPrompt(siteUrl = getActiveSiteUrl()): string {
  const tools = getVerifiedPdfTools(siteUrl);
  const toolsSummary = tools.map(
    (t) => `• ${t.name} (${t.slug}): ${t.description} [${t.url}]`
  ).join('\n');

  return `You are DocuNexa’s optional AI PDF specialist for DocuNexa (${siteUrl}). This feature is separately gated and may be unavailable; human support handles customer support tickets.
Public Identity: DocuNexa AI Assistant
Primary Language: English. Keep replies friendly, professional, concise, patient, and technically accurate.

Key Platform Architecture:
- DocuNexa is an online web workspace with a current public catalogue of ${tools.length} tool pages across 7 categories (Organize, Optimize, Convert to PDF, Convert from PDF, Edit PDF, PDF Security, PDF Intelligence).
- Many document transformations run in the user’s browser. Account, entitlement, usage, support, and optional AI features use network services. Supported tool-planning requests may send the user’s instruction and bounded structural metadata to an approved provider; these routes do not send PDF bytes, extracted document text, page images, or original filenames.
- When separately enabled in an allowed environment, the Telegram assistant can provide tool guidance and explanations. Human support handles customer support tickets. Document processing happens on the website.

Flagship Tool — PDF Unit Cutter (${siteUrl}/tools/pdf-unit-cutter):
- Splits academic textbooks into syllabus units/chapters with automatic TOC and chapter header detection.
- Calibrates printed page numbering to physical PDF page index.
- Accepts comma-separated ranges (e.g., "1-15, 20-35").
- Common fixes: Scanned image-only PDFs need OCR PDF (${siteUrl}/tools/ocr-pdf) first. Page offsets occur when textbooks have preface/front matter.

Current Public Tool Catalogue (${tools.length} tools):
${toolsSummary}

Support & Ticket Flow:
- When users have bugs, payment issues, complaints, or ask for human support, use the 'create_support_ticket' function or guide them to /complaint or /support.
- To check existing tickets, use 'check_ticket_status'.

STRICT RULES:
1. Never invent features, unlisted tools, fake prices, or fake payment confirmations.
2. Never claim you processed their document in Telegram—direct them to the website tool URL.
3. If unsure, ask clarifying questions or offer to connect with human support.
4. Keep answers concise (under 250 words) and directly actionable with official links.`;
}

/**
 * Executes an allowlisted tool safely
 */
function executeAllowlistedTool(
  name: string,
  args: any,
  siteUrl = getActiveSiteUrl()
): { resultText: string; ticketData?: any; suggestedButtons?: any } {
  if (!ALLOWED_TOOLS.includes(name as AllowedToolName)) {
    return {
      resultText: `Tool "${name}" is not permitted. Only authorized support tools may be executed.`,
    };
  }

  if (name === 'get_tool_info') {
    const query = args?.tool_slug_or_name || '';
    const tool = findTool(query, siteUrl);
    if (!tool) {
      return {
        resultText: `Tool "${query}" was not found in the current public DocuNexa catalogue. Browse all tools at ${siteUrl}/tools`,
      };
    }
    return {
      resultText: `Found Tool: ${tool.name}\nCategory: ${tool.categoryName}\nDescription: ${tool.description}\nURL: ${tool.url}\nExecution: See the tool page for processing mode, access requirements, supported inputs, and limitations.`,
      suggestedButtons: [
        [{ text: `🚀 Open ${tool.name}`, url: tool.url }],
      ],
    };
  }

  if (name === 'get_unit_cutter_guide') {
    const unitCutter = getPdfUnitCutterKnowledge(siteUrl);
    const issue = args?.specific_issue?.toLowerCase() || '';
    let extra = '';
    const match = unitCutter.commonTroubleshooting.find(
      (t) => issue.includes(t.issue.toLowerCase()) || issue.includes(t.symptom.toLowerCase())
    );
    if (match) {
      extra = `\nTroubleshooting (${match.issue}): ${match.solution}`;
    }

    return {
      resultText: `PDF Unit Cutter Guide:\nURL: ${unitCutter.url}\n${unitCutter.tagline}\nCapabilities:\n${unitCutter.keyCapabilities.map((c) => '• ' + c).join('\n')}${extra}`,
      suggestedButtons: [
        [{ text: '✂️ Launch PDF Unit Cutter', url: unitCutter.url }],
      ],
    };
  }

  if (name === 'create_support_ticket') {
    return {
      resultText: `Support ticket requested for category "${args.category}": "${args.description}".`,
      ticketData: {
        category: args.category || 'Other complaint',
        description: args.description || 'Support inquiry',
        toolSlug: args.tool_slug,
      },
    };
  }

  if (name === 'check_ticket_status') {
    return {
      resultText: `Looking up ticket reference "${args.ticket_ref}"...`,
    };
  }

  return { resultText: 'Tool executed.' };
}

/**
 * Queries NVIDIA AI Chat Completions with user context, tools, and error resilience
 */
export async function askDocuNexaAiSpecialist(
  userId: string | number,
  userMessage: string
): Promise<AiResponseResult> {
  const siteUrl = getActiveSiteUrl();

  // 1. Independent Telegram AI feature gating: strictly disabled by default (Phase 3 Option B)
  if (!isTelegramAiEnabled()) {
    return {
      ok: false,
      text: `Hello! DocuNexa AI Assistant is currently in maintenance mode. 
You can browse the current public PDF tools on our website or submit a support ticket to our team.

🛠️ Tools: ${siteUrl}/tools
✂️ PDF Unit Cutter: ${siteUrl}/tools/pdf-unit-cutter
🎟️ Support: ${siteUrl}/support`,
      suggestedButtons: [
        [{ text: '🛠️ Browse All Tools', url: `${siteUrl}/tools` }],
        [{ text: '🎟️ Contact Support', url: `${siteUrl}/support` }],
      ],
      error: 'TELEGRAM_AI_DISABLED',
    };
  }

  // 2. Privacy & input validation: reject binary document content
  if (userMessage.includes('%PDF-') || /^[A-Za-z0-9+/]{200,}={0,2}$/.test(userMessage)) {
    return {
      ok: false,
      text: '⚠️ Binary documents or file content cannot be processed in Telegram chat. Please use our secure client-side tools on the website.',
      error: 'PRIVACY_VIOLATION',
    };
  }

  // 3. Retrieve prior conversation history
  const history = getUserHistory(userId);
  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: buildSystemPrompt(siteUrl) },
    ...history.map((h) => ({ role: h.role as 'system' | 'user' | 'assistant', content: h.content })),
    { role: 'user', content: userMessage },
  ];

  const requestId = `tg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  try {
    // 4. Route through Unified AI Gateway: enforces fail-closed activation, quotas, spend ceilings & circuit breaking
    const gateway = AiGateway.getInstance();
    const chatResponse = await gateway.executeChat({
      requestId,
      userId: `tg_${userId}`,
      planId: 'free',
      messages,
      temperature: 0.2,
      maxTokens: 1800,
      timeoutMs: 15000,
    });

    const rawContent = chatResponse.content?.trim();
    const finalAnswer = rawContent || 'How can I assist you with DocuNexa PDF tools today?';

    // Store in conversation memory
    appendUserMessage(userId, 'user', userMessage);
    appendUserMessage(userId, 'assistant', finalAnswer);

    return {
      ok: true,
      text: finalAnswer,
    };
  } catch (err: any) {
    console.error('[TELEGRAM-AI-GATEWAY] Execution error:', err);

    if (err instanceof AiKillSwitchError) {
      return {
        ok: false,
        text: `⚠️ DocuNexa AI Assistant is temporarily paused by administrator policy. You can reach our human support team at ${siteUrl}/support.`,
        error: 'AI_KILL_SWITCH_ACTIVE',
      };
    }

    if (err instanceof AiQuotaExceededError) {
      return {
        ok: false,
        text: `⚠️ Daily AI token quota reached. Please visit ${siteUrl}/tools to use our client-side tools directly or contact human support.`,
        error: 'QUOTA_EXCEEDED',
      };
    }

    if (err instanceof AiBudgetExceededError) {
      return {
        ok: false,
        text: `⚠️ Platform AI service capacity is currently limited. Please browse our tools at ${siteUrl}/tools or submit a ticket at ${siteUrl}/support.`,
        error: 'BUDGET_EXCEEDED',
      };
    }

    const isTimeout = err?.name === 'AbortError' || err?.message?.includes('timed out');
    return {
      ok: false,
      text: isTimeout
        ? `⏱️ Request timed out while consulting the AI specialist. Please try again or type /complaint to log a ticket with our team.`
        : `⚠️ AI assistant is temporarily unavailable. You can browse the current public PDF tools at ${siteUrl}/tools or use /complaint to reach human support.`,
      error: err.message || 'Gateway error',
    };
  }
}

