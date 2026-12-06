import { NextRequest } from 'next/server';
import { isAiEnabled, isToolAiAssistanceEnabled } from '@/lib/security/killSwitches';
import { guardApiRequest, readBoundedJson, secureJsonResponse } from '@/lib/security/apiGuard';
import {
  Phase7ToolId,
  MergeFileMetadata,
  ToolPlannerRequestMetadata,
  ToolPlannerProposal,
  validateToolPlannerProposal,
  mockToolPlannerProposal,
  parseToolInstructionLocally,
} from '@/lib/ai/toolPlanner';
import { AiGateway } from '@/lib/ai/gateway';
import { getAiRequesterEntitlement } from '@/lib/ai/requestEntitlements';
import { parseJsonObjectResponse } from '@/lib/ai/jsonResponse';
import {
  AiGatewayError,
  AiKillSwitchError,
  AiQuotaExceededError,
  AiBudgetExceededError,
  AiTimeoutError,
} from '@/lib/ai/types';

export const dynamic = 'force-dynamic';

interface RequestPayload {
  toolId: Phase7ToolId;
  instruction: string;
  totalPages?: number;
  imageCount?: number;
  files?: MergeFileMetadata[];
}

/**
 * Server-side AI Gateway endpoint for Phase 7 Document Tools:
 * - Split PDF (`split-pdf`)
 * - Extract Pages (`extract-pages`)
 * - Merge PDF (`merge-pdf`)
 * - Organize PDF (`organize-pdf`)
 *
 * Privacy Invariants:
 * 1. ZERO document text, chapter titles, page images, or PDF bytes are transmitted.
 * 2. ZERO original filenames or file paths are transmitted.
 * 3. Only the user's natural instruction and minimal structural integers (page counts, anonymous file indices) are accepted.
 * 4. Enforces rate limits, maximum body size of 16 KB, and request timeouts.
 * 5. Protected by DOCUNEXA_KILL_SWITCH_AI and DOCUNEXA_KILL_SWITCH_TOOL_AI.
 * 6. Deterministic validation verifies all ranges, sequences, and rotations against document bounds.
 */
export async function POST(req: NextRequest) {
  // 1. Guard API request: method enforcement, 16 KB body limit, per-IP rate limiting, and fail-closed security
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: 16 * 1024, // 16 KB strict body limit
    rateLimitAction: 'ai_tool_planner',
    maxRequests: 30,
    windowSeconds: 60,
    failClosedOnUnavailable: true,
  });

  if (errorResponse) {
    return errorResponse;
  }

  // 2. Operational Kill Switch Check (Fail-closed)
  if (!isAiEnabled() || !isToolAiAssistanceEnabled()) {
    return secureJsonResponse(
      {
        success: false,
        error: 'AI_KILL_SWITCH_ACTIVE',
        message: 'AI tool assistant is temporarily paused by administrator policy.',
      },
      { status: 503 },
      requestId
    );
  }

  // 3. Read and audit request payload with byte-bounded streaming
  const { data: rawPayload, errorResponse: bodyError } = await readBoundedJson<RequestPayload>(
    req,
    16 * 1024,
    requestId
  );

  if (bodyError) {
    return bodyError;
  }

  if (!rawPayload || typeof rawPayload !== 'object') {
    return secureJsonResponse(
      { success: false, error: 'EMPTY_PAYLOAD', message: 'Request payload is required.' },
      { status: 400 },
      requestId
    );
  }

  const payload: RequestPayload = rawPayload;
  const toolId = payload.toolId;
  if (
    toolId !== 'split-pdf' &&
    toolId !== 'extract-pages' &&
    toolId !== 'merge-pdf' &&
    toolId !== 'organize-pdf' &&
    toolId !== 'remove-pages' &&
    toolId !== 'rotate-pdf' &&
    toolId !== 'add-page-numbers' &&
    toolId !== 'add-watermark' &&
    toolId !== 'crop-pdf' &&
    toolId !== 'compress-pdf' &&
    toolId !== 'jpg-to-pdf' &&
    toolId !== 'pdf-to-jpg' &&
    toolId !== 'pdf-to-word' &&
    toolId !== 'pdf-to-excel' &&
    toolId !== 'pdf-to-powerpoint' &&
    toolId !== 'scan-to-pdf'
  ) {
    return secureJsonResponse(
      {
        success: false,
        error: 'INVALID_TOOL_ID',
        message:
          'toolId must be "split-pdf", "extract-pages", "merge-pdf", "organize-pdf", "remove-pages", "rotate-pdf", "add-page-numbers", "add-watermark", "crop-pdf", "compress-pdf", "jpg-to-pdf", "pdf-to-jpg", "pdf-to-word", "pdf-to-excel", "pdf-to-powerpoint", or "scan-to-pdf".',
      },
      { status: 400 },
      requestId
    );
  }

  // 4. Validate metadata bounds per tool
  let validatedFiles: MergeFileMetadata[] = [];
  let validatedTotalPages = 0;
  let validatedImageCount = 0;

  if (toolId === 'merge-pdf') {
    const files = payload.files;
    if (!Array.isArray(files) || files.length < 2 || files.length > 50) {
      return secureJsonResponse(
        {
          success: false,
          error: 'INVALID_FILES_METADATA',
          message: 'Merge PDF requires between 2 and 50 files metadata items.',
        },
        { status: 400 },
        requestId
      );
    }

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (!f || typeof f !== 'object') {
        return secureJsonResponse(
          { success: false, error: 'INVALID_FILES_METADATA', message: `File at index ${i} is not a valid object.` },
          { status: 400 },
          requestId
        );
      }
      if (!Number.isInteger(f.fileIndex) || f.fileIndex < 1 || f.fileIndex > files.length) {
        return secureJsonResponse(
          { success: false, error: 'INVALID_FILES_METADATA', message: `File at index ${i} has invalid fileIndex.` },
          { status: 400 },
          requestId
        );
      }
      if (typeof f.sizeBytes !== 'number' || f.sizeBytes < 0) {
        return secureJsonResponse(
          { success: false, error: 'INVALID_FILES_METADATA', message: `File at index ${i} has invalid sizeBytes.` },
          { status: 400 },
          requestId
        );
      }
    }
    validatedFiles = files;
  } else if (toolId === 'jpg-to-pdf' || toolId === 'scan-to-pdf') {
    const rawCount = payload.imageCount ?? payload.totalPages;
    if (typeof rawCount !== 'number' || !Number.isInteger(rawCount) || rawCount < 2 || rawCount > 500) {
      return secureJsonResponse(
        {
          success: false,
          error: 'INVALID_IMAGE_COUNT',
          message: `${toolId === 'scan-to-pdf' ? 'Scan to PDF' : 'JPG to PDF'} reordering requires an integer imageCount between 2 and 500.`,
        },
        { status: 400 },
        requestId
      );
    }
    validatedImageCount = rawCount;
  } else {
    const rawTotalPages = payload.totalPages;
    if (typeof rawTotalPages !== 'number' || !Number.isInteger(rawTotalPages) || rawTotalPages < 1 || rawTotalPages > 10000) {
      return secureJsonResponse(
        {
          success: false,
          error: 'INVALID_PAGE_COUNT',
          message: 'totalPages must be an integer between 1 and 10,000.',
        },
        { status: 400 },
        requestId
      );
    }
    validatedTotalPages = rawTotalPages;
  }

  const instruction = payload.instruction?.trim();
  if (!instruction) {
    return secureJsonResponse(
      { success: false, error: 'EMPTY_INSTRUCTION', message: 'Instruction string is required.' },
      { status: 400 },
      requestId
    );
  }

  // 5. Privacy & Payload Security Guards
  if (instruction.length > 500) {
    return secureJsonResponse(
      {
        success: false,
        error: 'INSTRUCTION_TOO_LONG',
        message: 'Instruction exceeds maximum allowed length of 500 characters.',
      },
      { status: 400 },
      requestId
    );
  }

  // Ensure no binary PDF headers (%PDF-) or base64 blobs are embedded in instruction
  if (instruction.includes('%PDF-') || /[A-Za-z0-9+/]{180,}={0,2}/.test(instruction)) {
    return secureJsonResponse(
      {
        success: false,
        error: 'DOCUMENT_CONTENT_REJECTED',
        message: 'Document contents, binary data, or base64 strings must not be submitted to the AI assistant.',
      },
      { status: 400 },
      requestId
    );
  }

  // 6. Fast Deterministic Local Evaluation Pre-Flight
  const localParse = parseToolInstructionLocally(
    toolId,
    instruction,
    toolId === 'merge-pdf' ? undefined : toolId === 'jpg-to-pdf' ? validatedImageCount : validatedTotalPages,
    toolId === 'merge-pdf' ? validatedFiles : undefined
  );
  if (localParse.success && localParse.confidence >= 95) {
    return secureJsonResponse(
      {
        success: true,
        source: 'local_deterministic',
        proposal: localParse,
      },
      { status: 200 },
      requestId
    );
  }

  // 7. Test Environment / Mock Offline Gateway
  const isTestOrDev =
    process.env.DOCUNEXA_TEST_ENV === 'true' ||
    process.env.NODE_ENV === 'test' ||
    process.env.DOCUNEXA_MOCK_AI === 'true';

  if (isTestOrDev) {
    const isImageSequenceTool = toolId === 'jpg-to-pdf' || toolId === 'scan-to-pdf';
    const mockProposal = mockToolPlannerProposal({
      toolId,
      instruction,
      totalPages: toolId === 'merge-pdf' ? undefined : isImageSequenceTool ? validatedImageCount : validatedTotalPages,
      imageCount: isImageSequenceTool ? validatedImageCount : undefined,
      files: toolId === 'merge-pdf' ? validatedFiles : undefined,
    });
    const validationTarget =
      toolId === 'merge-pdf'
        ? validatedFiles
        : isImageSequenceTool
        ? validatedImageCount
        : validatedTotalPages;
    const validation = validateToolPlannerProposal(mockProposal, validationTarget);
    if (!validation.valid || !validation.proposal) {
      return secureJsonResponse(
        {
          success: false,
          error: 'VALIDATION_FAILED',
          message: validation.error || 'Mock proposal failed boundary validation.',
        },
        { status: 422 },
        requestId
      );
    }
    return secureJsonResponse(
      {
        success: true,
        source: 'ai_gateway',
        proposal: validation.proposal,
      },
      { status: 200 },
      requestId
    );
  }

  // 8. Live Production AI Gateway Execution
  try {
    const gateway = AiGateway.getInstance();

    let systemPrompt = '';
    let userContext = '';

    if (toolId === 'split-pdf') {
      systemPrompt = `You are the DocuNexa Tool Planning Assistant.
Your task is to interpret a natural-language document operation instruction for the tool "split-pdf" given a document with exactly ${validatedTotalPages} pages.
Output ONLY a strict JSON object matching this schema without markdown fences:
{"splitMode":"ranges"|"every-n","ranges":[{"start":number,"end":number,"name":string}],"everyN":number,"explanation":string,"confidence":number}
Rules:
- All page numbers must be >= 1 and <= ${validatedTotalPages}.
- For split ranges: start <= end.
- No explanation outside the JSON object.`;
      userContext = `Tool: split-pdf\nTotal Pages: ${validatedTotalPages}\nInstruction: ${instruction}`;
    } else if (toolId === 'extract-pages') {
      systemPrompt = `You are the DocuNexa Tool Planning Assistant.
Your task is to interpret a natural-language document operation instruction for the tool "extract-pages" given a document with exactly ${validatedTotalPages} pages.
Output ONLY a strict JSON object matching this schema without markdown fences:
{"pageNumbers":[number],"explanation":string,"confidence":number}
Rules:
- All page numbers must be >= 1 and <= ${validatedTotalPages}.
- No explanation outside the JSON object.`;
      userContext = `Tool: extract-pages\nTotal Pages: ${validatedTotalPages}\nInstruction: ${instruction}`;
    } else if (toolId === 'merge-pdf') {
      const fileSummary = validatedFiles.map((f) => `File ${f.fileIndex}: ${f.pageCount} page(s), ${f.sizeBytes} bytes`).join('\n');
      systemPrompt = `You are the DocuNexa Tool Planning Assistant.
Your task is to interpret a natural-language document operation instruction for the tool "merge-pdf" given ${validatedFiles.length} files.
Output ONLY a strict JSON object matching this schema without markdown fences:
{"fileOrder":[number],"explanation":string,"confidence":number}
Rules:
- fileOrder must contain all file indices from 1 to ${validatedFiles.length} in the desired order.
- Do NOT include filenames or personal details.
- No explanation outside the JSON object.`;
      userContext = `Tool: merge-pdf\nFile Count: ${validatedFiles.length}\nFiles:\n${fileSummary}\nInstruction: ${instruction}`;
    } else if (toolId === 'organize-pdf') {
      systemPrompt = `You are the DocuNexa Tool Planning Assistant.
Your task is to interpret a natural-language document operation instruction for the tool "organize-pdf" given a document with exactly ${validatedTotalPages} pages.
Output ONLY a strict JSON object matching this schema without markdown fences:
{"pageConfigs":[{"pageNumber":number,"rotation":0|90|180|270}],"explanation":string,"confidence":number}
Rules:
- Each pageNumber must be >= 1 and <= ${validatedTotalPages}.
- Valid rotations are 0, 90, 180, or 270.
- No explanation outside the JSON object.`;
      userContext = `Tool: organize-pdf\nTotal Pages: ${validatedTotalPages}\nInstruction: ${instruction}`;
    } else if (toolId === 'remove-pages') {
      systemPrompt = `You are the DocuNexa Tool Planning Assistant.
Your task is to interpret a natural-language document operation instruction for the tool "remove-pages" given a document with exactly ${validatedTotalPages} pages.
Output ONLY a strict JSON object matching this schema without markdown fences:
{"pageNumbers":[number],"explanation":string,"confidence":number}
Rules:
- pageNumbers must be an array of 1-based page numbers to REMOVE.
- All page numbers must be >= 1 and <= ${validatedTotalPages}.
- You must NOT remove all pages: at least one page must remain in the document.
- No explanation outside the JSON object.`;
      userContext = `Tool: remove-pages\nTotal Pages: ${validatedTotalPages}\nInstruction: ${instruction}`;
    } else if (toolId === 'rotate-pdf') {
      systemPrompt = `You are the DocuNexa Tool Planning Assistant.
Your task is to interpret a natural-language document operation instruction for the tool "rotate-pdf" given a document with exactly ${validatedTotalPages} pages.
Output ONLY a strict JSON object matching this schema without markdown fences:
{"rotations":{"1":number},"rotationAngle":number,"explanation":string,"confidence":number}
Rules:
- rotations maps 1-based page number string to cumulative rotation degrees (0, 90, 180, 270).
- If rotating all pages, set rotationAngle and populate rotations for all pages 1 to ${validatedTotalPages}.
- Only 0, 90, 180, and 270 degrees are supported.
- No explanation outside the JSON object.`;
      userContext = `Tool: rotate-pdf\nTotal Pages: ${validatedTotalPages}\nInstruction: ${instruction}`;
    } else if (toolId === 'add-page-numbers') {
      systemPrompt = `You are the DocuNexa Tool Planning Assistant.
Your task is to interpret a natural-language document operation instruction for the tool "add-page-numbers" given a document with exactly ${validatedTotalPages} pages.
Output ONLY a strict JSON object matching this schema without markdown fences:
{"pageNumberConfig":{"position":"bottom-center"|"bottom-right"|"bottom-left"|"top-right"|"top-center"|"top-left","format":"number"|"page-of-total"|"roman","startNumber":number,"fontSize":number,"margin":number,"colorHex":string},"explanation":string,"confidence":number}
Rules:
- Valid positions: "bottom-center", "bottom-right", "bottom-left", "top-right", "top-center", "top-left".
- Valid formats: "number", "page-of-total", "roman".
- startNumber must be an integer between 1 and 10000.
- fontSize must be between 6 and 36 pt.
- margin must be between 10 and 100 px.
- colorHex must be a hex string like "#000000".
- No explanation outside the JSON object.`;
      userContext = `Tool: add-page-numbers\nTotal Pages: ${validatedTotalPages}\nInstruction: ${instruction}`;
    } else if (toolId === 'add-watermark') {
      systemPrompt = `You are the DocuNexa Tool Planning Assistant.
Your task is to interpret a natural-language document operation instruction for the tool "add-watermark" given a document with exactly ${validatedTotalPages} pages.
Output ONLY a strict JSON object matching this schema without markdown fences:
{"watermarkConfig":{"text":string,"opacity":number,"rotation":0|45,"fontSize":number,"pageScope":"all"|"first"|"even"|"odd","colorHex":string},"explanation":string,"confidence":number}
Rules:
- text must be 1 to 60 characters.
- opacity must be between 0.05 and 1.0.
- rotation MUST be strictly 0 (horizontal) or 45 (diagonal). No other angles allowed.
- fontSize must be between 12 and 120 pt.
- pageScope must be "all", "first", "even", or "odd".
- colorHex must be a hex string like "#6b7280".
- No explanation outside the JSON object.`;
      userContext = `Tool: add-watermark\nTotal Pages: ${validatedTotalPages}\nInstruction: ${instruction}`;
    } else if (toolId === 'crop-pdf') {
      systemPrompt = `You are the DocuNexa Tool Planning Assistant.
Your task is to interpret a natural-language document operation instruction for the tool "crop-pdf" given a document with exactly ${validatedTotalPages} pages.
Output ONLY a strict JSON object matching this schema without markdown fences:
{"cropConfig":{"preset":"custom"|"margins-5"|"margins-10"|"header"|"footer","scope":"all"|"current","marginPercent":number,"trimTopPercent":number,"trimBottomPercent":number},"explanation":string,"confidence":number}
Rules:
- Valid presets: "custom", "margins-5", "margins-10", "header", "footer".
- Valid scope: "all" or "current".
- DO NOT describe cropping as redaction, secure deletion, or permanent removal of sensitive data.
- Cropping only adjusts visible page clipping boundaries.
- No explanation outside the JSON object.`;
      userContext = `Tool: crop-pdf\nTotal Pages: ${validatedTotalPages}\nInstruction: ${instruction}`;
    } else if (toolId === 'compress-pdf') {
      systemPrompt = `You are the DocuNexa Tool Planning Assistant.
Your task is to interpret a natural-language document operation instruction for the tool "compress-pdf" given a document with exactly ${validatedTotalPages} pages.
Output ONLY a strict JSON object matching this schema without markdown fences:
{"compressConfig":{"level":"low"|"balanced"|"strong"},"explanation":string,"confidence":number}
Rules:
- Valid levels: "low", "balanced", "strong".
- Note that "balanced" and "strong" execute identical structural object stream optimization.
- DO NOT claim image recompression, DPI reduction, or guaranteed file size reduction.
- No explanation outside the JSON object.`;
      userContext = `Tool: compress-pdf\nTotal Pages: ${validatedTotalPages}\nInstruction: ${instruction}`;
    } else if (toolId === 'jpg-to-pdf') {
      systemPrompt = `You are the DocuNexa Tool Planning Assistant.
Your task is to interpret a natural-language document operation instruction for the tool "jpg-to-pdf" given exactly ${validatedImageCount} images.
Output ONLY a strict JSON object matching this schema without markdown fences:
{"fileOrder":[number],"explanation":string,"confidence":number}
Rules:
- fileOrder must contain a full permutation of numbers from 1 to ${validatedImageCount}.
- All numbers must be >= 1 and <= ${validatedImageCount}.
- No explanation outside the JSON object.`;
      userContext = `Tool: jpg-to-pdf\nImage Count: ${validatedImageCount}\nInstruction: ${instruction}`;
    } else if (toolId === 'pdf-to-jpg') {
      systemPrompt = `You are the DocuNexa Tool Planning Assistant.
Your task is to interpret a natural-language document operation instruction for the tool "pdf-to-jpg" given a document with exactly ${validatedTotalPages} pages.
Output ONLY a strict JSON object matching this schema without markdown fences:
{"pdfToImagesConfig":{"pageScope":"all"|"single"|"range"|"custom","selectedPages":[number],"scale":1.0|1.5|2.0|3.0,"format":"jpeg"|"png"},"explanation":string,"confidence":number}
Rules:
- All selectedPages must be integers >= 1 and <= ${validatedTotalPages}.
- scale must be 1.0, 1.5, 2.0, or 3.0.
- format must be "jpeg" or "png".
- No explanation outside the JSON object.`;
      userContext = `Tool: pdf-to-jpg\nTotal Pages: ${validatedTotalPages}\nInstruction: ${instruction}`;
    } else if (toolId === 'pdf-to-word') {
      systemPrompt = `You are the DocuNexa Tool Planning Assistant.
Your task is to interpret a natural-language document operation instruction for the tool "pdf-to-word" given a document with exactly ${validatedTotalPages} pages.
Output ONLY a strict JSON object matching this schema without markdown fences:
{"pdfToWordConfig":{"pageScope":"all"|"single"|"range"|"custom","selectedPages":[number]},"explanation":string,"confidence":number}
Rules:
- All selectedPages must be integers >= 1 and <= ${validatedTotalPages}.
- pageScope must be "all", "single", "range", or "custom".
- No explanation outside the JSON object.`;
      userContext = `Tool: pdf-to-word\nTotal Pages: ${validatedTotalPages}\nInstruction: ${instruction}`;
    } else if (toolId === 'pdf-to-excel') {
      systemPrompt = `You are the DocuNexa Tool Planning Assistant.
Your task is to interpret a natural-language document operation instruction for the tool "pdf-to-excel" given a document with exactly ${validatedTotalPages} pages.
Output ONLY a strict JSON object matching this schema without markdown fences:
{"pdfToExcelConfig":{"pageScope":"all"|"single"|"range"|"custom","selectedPages":[number]},"explanation":string,"confidence":number}
Rules:
- All selectedPages must be integers >= 1 and <= ${validatedTotalPages}.
- pageScope must be "all", "single", "range", or "custom".
- No explanation outside the JSON object.`;
      userContext = `Tool: pdf-to-excel\nTotal Pages: ${validatedTotalPages}\nInstruction: ${instruction}`;
    } else if (toolId === 'pdf-to-powerpoint') {
      systemPrompt = `You are the DocuNexa Tool Planning Assistant.
Your task is to interpret a natural-language document operation instruction for the tool "pdf-to-powerpoint" given a document with exactly ${validatedTotalPages} pages.
Output ONLY a strict JSON object matching this schema without markdown fences:
{"pdfToPowerPointConfig":{"pageScope":"all"|"single"|"range"|"custom","selectedPages":[number]},"explanation":string,"confidence":number}
Rules:
- All selectedPages must be integers >= 1 and <= ${validatedTotalPages}.
- pageScope must be "all", "single", "range", or "custom".
- No explanation outside the JSON object.`;
      userContext = `Tool: pdf-to-powerpoint\nTotal Pages: ${validatedTotalPages}\nInstruction: ${instruction}`;
    } else if (toolId === 'scan-to-pdf') {
      systemPrompt = `You are the DocuNexa Tool Planning Assistant.
Your task is to interpret a natural-language document operation instruction for the tool "scan-to-pdf" given exactly ${validatedImageCount} scans.
Output ONLY a strict JSON object matching this schema without markdown fences:
{"fileOrder":[number],"explanation":string,"confidence":number}
Rules:
- fileOrder must contain a full permutation of numbers from 1 to ${validatedImageCount}.
- All numbers must be >= 1 and <= ${validatedImageCount}.
- No explanation outside the JSON object.`;
      userContext = `Tool: scan-to-pdf\nScan Count: ${validatedImageCount}\nInstruction: ${instruction}`;
    }

    let requester;
    try {
      requester = await getAiRequesterEntitlement(req);
    } catch {
      return secureJsonResponse(
        {
          success: false,
          error: 'AI_ENTITLEMENT_UNAVAILABLE',
          message: 'Your account and AI token allowance could not be verified. No AI request was sent. Please retry shortly.',
        },
        { status: 503 },
        requestId
      );
    }

    const chatResponse = await gateway.executeChat({
      requestId: `tool-plan-${requestId}`,
      userId: requester.userId,
      planId: requester.planId,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContext },
      ],
      maxTokens: 1600,
      temperature: 0.1,
      // Ultra returns prompted JSON; validate the extracted object against the tool schema below.
      metadata: { task: 'tool_planning', reasoningEffort: 'medium' },
    });

    const rawContent = chatResponse.content?.trim() || '';
    let parsed: any;
    try {
      parsed = parseJsonObjectResponse(rawContent);
    } catch {
      return secureJsonResponse(
        {
          success: false,
          error: 'MODEL_SYNTAX_ERROR',
          message: 'AI response was not valid JSON.',
        },
        { status: 502 },
        requestId
      );
    }

    parsed.toolId = toolId;
    parsed.source = 'ai_gateway';

    const isImageSequenceTool = toolId === 'jpg-to-pdf' || toolId === 'scan-to-pdf';
    const validationTarget =
      toolId === 'merge-pdf'
        ? validatedFiles
        : isImageSequenceTool
        ? validatedImageCount
        : validatedTotalPages;
    const validation = validateToolPlannerProposal(parsed, validationTarget);
    if (!validation.valid || !validation.proposal) {
      return secureJsonResponse(
        {
          success: false,
          error: 'OUTPUT_VALIDATION_FAILED',
          message: validation.error || 'AI proposal failed document bounds check.',
        },
        { status: 422 },
        requestId
      );
    }

    return secureJsonResponse(
      {
        success: true,
        source: 'ai_gateway',
        proposal: validation.proposal,
      },
      { status: 200 },
      requestId
    );
  } catch (err: any) {
    if (err instanceof AiKillSwitchError) {
      return secureJsonResponse(
        { success: false, error: 'AI_KILL_SWITCH_ACTIVE', message: err.message },
        { status: 503 },
        requestId
      );
    }
    if (err instanceof AiQuotaExceededError || err instanceof AiBudgetExceededError) {
      return secureJsonResponse(
        { success: false, error: 'AI_QUOTA_EXCEEDED', message: 'Monthly AI budget limit reached.' },
        { status: 429 },
        requestId
      );
    }
    if (err instanceof AiTimeoutError) {
      return secureJsonResponse(
        { success: false, error: 'AI_TIMEOUT', message: 'AI request timed out. Please try again.' },
        { status: 504 },
        requestId
      );
    }

    return secureJsonResponse(
      {
        success: false,
        error: 'AI_GATEWAY_ERROR',
        message: 'AI assistant is currently unavailable.',
      },
      { status: 502 },
      requestId
    );
  }
}
