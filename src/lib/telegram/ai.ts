/**
 * DocuNexa — NVIDIA AI Customer Support & PDF Specialist Engine
 * Official API Integration: https://integrate.api.nvidia.com/v1/chat/completions
 * Model: nvidia/nemotron-3.5-lightning-30b-a3b (configurable via NVIDIA_MODEL)
 */

import {
  findTool,
  getPdfUnitCutterKnowledge,
  getVerifiedPdfTools,
} from './knowledge';
import { getActiveSiteUrl } from './constants';
import { getUserHistory, appendUserMessage } from './memory';
import { isAiEnabled } from '@/lib/security/killSwitches';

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
      description: 'Get verified details, description, capabilities, and direct URL for any of the 34 DocuNexa PDF tools.',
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

  return `You are DocuNexa AI Assistant, the official AI-powered PDF specialist and customer support assistant for DocuNexa (${siteUrl}).
Public Identity: DocuNexa AI Assistant
Primary Language: English. Keep replies friendly, professional, concise, patient, and technically accurate.

Key Platform Architecture:
- DocuNexa is an online web workspace providing 34 client-side PDF utilities across 7 categories (Organize, Optimize, Convert to PDF, Convert from PDF, Edit PDF, PDF Security, PDF Intelligence).
- Processing is performed 100% locally inside the user's web browser using WebAssembly. Documents are NEVER uploaded to DocuNexa or NVIDIA servers for core processing.
- The Telegram assistant provides real-time guidance, explanations, and customer support. Document processing happens on the website.

Flagship Tool — PDF Unit Cutter (${siteUrl}/tools/pdf-unit-cutter):
- Splits academic textbooks into syllabus units/chapters with automatic TOC and chapter header detection.
- Calibrates printed page numbering to physical PDF page index.
- Accepts comma-separated ranges (e.g., "1-15, 20-35").
- Common fixes: Scanned image-only PDFs need OCR PDF (${siteUrl}/tools/ocr-pdf) first. Page offsets occur when textbooks have preface/front matter.

Verified 34 PDF Tools:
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
        resultText: `Tool "${query}" was not found in the 34 registered DocuNexa tools. Browse all tools at ${siteUrl}/tools`,
      };
    }
    return {
      resultText: `Found Tool: ${tool.name}\nCategory: ${tool.categoryName}\nDescription: ${tool.description}\nURL: ${tool.url}\nExecution: 100% Client-side in browser.`,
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
  const apiKey = process.env.NVIDIA_API_KEY?.trim();
  const model = process.env.NVIDIA_MODEL?.trim() || 'nvidia/nemotron-3.5-lightning-30b-a3b';
  const baseUrl = (process.env.NVIDIA_API_BASE_URL?.trim() || 'https://integrate.api.nvidia.com/v1').replace(/\/+$/, '');

  // Fallback if AI is disabled by kill switch or API key is not configured
  if (!isAiEnabled() || !apiKey || apiKey.length < 10) {
    return {
      ok: false,
      text: `Hello! DocuNexa AI Assistant is currently in maintenance mode. 
You can browse our 34 PDF tools directly on our website or submit a support ticket to our team.

🛠️ Tools: ${siteUrl}/tools
✂️ PDF Unit Cutter: ${siteUrl}/tools/pdf-unit-cutter
🎟️ Support: ${siteUrl}/support`,
      suggestedButtons: [
        [{ text: '🛠️ Browse All Tools', url: `${siteUrl}/tools` }],
        [{ text: '🎟️ Contact Support', url: `${siteUrl}/support` }],
      ],
      error: !isAiEnabled() ? 'AI_KILL_SWITCH_ACTIVE' : 'NVIDIA_API_KEY not configured',
    };
  }

  // Retrieve prior conversation turns
  const history = getUserHistory(userId);
  const messages: Array<{ role: string; content: string }> = [
    { role: 'system', content: buildSystemPrompt(siteUrl) },
    ...history,
    { role: 'user', content: userMessage },
  ];

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 20000); // 20s timeout

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        tools: TOOL_DEFINITIONS,
        temperature: 0.2,
        max_tokens: 1800,
      }),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      console.error('[NVIDIA-AI] API error HTTP', res.status, errBody);

      if (res.status === 429) {
        return {
          ok: false,
          text: `⚠️ DocuNexa AI Assistant is receiving high request traffic right now. Please wait a moment and try again, or use /complaint to submit your issue directly to human support.`,
          error: 'Rate limit (429)',
        };
      }

      return {
        ok: false,
        text: `⚠️ I encountered a temporary service issue connecting to the AI engine. You can reach our human support team directly at ${siteUrl}/support or type /complaint to open a support ticket.`,
        error: `HTTP ${res.status}`,
      };
    }

    const data = await res.json();
    const choice = data.choices?.[0];
    if (!choice || !choice.message) {
      return {
        ok: false,
        text: `⚠️ Received an empty response from the AI service. Please try rephrasing your question or type /tools to see available utilities.`,
        error: 'Empty choice from model',
      };
    }

    const message = choice.message;

    // Check if model called a tool
    if (message.tool_calls && message.tool_calls.length > 0) {
      const toolCall = message.tool_calls[0];
      const fnName = toolCall.function?.name;
      let fnArgs: any = {};
      try {
        fnArgs = JSON.parse(toolCall.function?.arguments || '{}');
      } catch {}

      const toolExec = executeAllowlistedTool(fnName, fnArgs, siteUrl);

      // Append assistant call to memory
      appendUserMessage(userId, 'user', userMessage);

      // If support ticket tool was triggered
      if (toolExec.ticketData) {
        const ticketText = `I have started a support ticket request for you regarding **${toolExec.ticketData.category}**.\n\nDescription: _${toolExec.ticketData.description}_\n\nOur support team has been notified. You can also view our support center at ${siteUrl}/support.`;
        appendUserMessage(userId, 'assistant', ticketText);
        return {
          ok: true,
          text: ticketText,
          toolCallExecuted: fnName,
          ticketData: toolExec.ticketData,
          suggestedButtons: toolExec.suggestedButtons,
        };
      }

      // If tool returned descriptive info (e.g. get_tool_info or get_unit_cutter_guide)
      appendUserMessage(userId, 'assistant', toolExec.resultText);
      return {
        ok: true,
        text: toolExec.resultText,
        toolCallExecuted: fnName,
        suggestedButtons: toolExec.suggestedButtons,
      };
    }

    // Standard textual response
    let rawContent = message.content;

    // Fallback: If content is null but reasoning_content exists (reasoning model edge case)
    if (!rawContent && message.reasoning_content) {
      rawContent = "I'm here to help with DocuNexa's 34 PDF tools, including PDF Unit Cutter, file conversions, and customer support. Could you please clarify what you'd like to do with your PDF?";
    }

    const finalAnswer = (rawContent || '').trim() || 'How can I assist you with DocuNexa PDF tools today?';

    // Store in conversation memory
    appendUserMessage(userId, 'user', userMessage);
    appendUserMessage(userId, 'assistant', finalAnswer);

    return {
      ok: true,
      text: finalAnswer,
    };
  } catch (err: any) {
    clearTimeout(timeoutId);
    console.error('[NVIDIA-AI] Fetch exception:', err);

    const isTimeout = err?.name === 'AbortError' || err?.message?.includes('aborted');
    return {
      ok: false,
      text: isTimeout
        ? `⏱️ Request timed out while consulting the AI specialist. Please try again or type /complaint to log a ticket with our team.`
        : `⚠️ AI assistant is temporarily unavailable. You can browse our 34 PDF tools directly at ${siteUrl}/tools or use /complaint to reach human support.`,
      error: err.message || 'Unknown network error',
    };
  }
}

