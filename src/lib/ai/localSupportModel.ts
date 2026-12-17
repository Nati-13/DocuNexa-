'use client';

export const LOCAL_SUPPORT_MODEL_ID = 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC';
export const LOCAL_SUPPORT_MAX_OUTPUT_TOKENS = 256;

export interface LocalSupportMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

type LocalEngine = {
  chat: {
    completions: {
      create: (request: {
        messages: LocalSupportMessage[];
        temperature: number;
        top_p: number;
        max_tokens: number;
      }) => Promise<{
        choices?: Array<{
          message?: { content?: string | null };
        }>;
      }>;
    };
  };
};

let enginePromise: Promise<LocalEngine> | null = null;

/**
 * Preview/development only. Production stays on the deterministic verified guide
 * until the local model has passed real-device quality and accessibility checks.
 */
export function isLocalSupportAIAvailable(): boolean {
  return (
    process.env.NEXT_PUBLIC_DOCUNEXA_LOCAL_SUPPORT_AI_ENABLED === 'true' &&
    typeof navigator !== 'undefined' &&
    'gpu' in navigator
  );
}

async function loadLocalEngine(
  onProgress?: (message: string) => void
): Promise<LocalEngine> {
  if (!isLocalSupportAIAvailable()) {
    throw new Error('Local AI is disabled in Production or WebGPU is unavailable.');
  }

  if (!enginePromise) {
    enginePromise = (async () => {
      const webllm = await import('@mlc-ai/web-llm');
      const worker = new Worker(
        new URL('./localSupportWorker.ts', import.meta.url),
        { type: 'module' }
      );

      try {
        const engine = await webllm.CreateWebWorkerMLCEngine(
          worker,
          LOCAL_SUPPORT_MODEL_ID,
          {
            initProgressCallback: (progress) => {
              const percent = Math.max(0, Math.min(100, Math.round((progress.progress ?? 0) * 100)));
              const message = progress.text?.trim() || 'Loading local AI model: ' + percent + '%';
              try {
                onProgress?.(message);
              } catch {
                // UI progress callbacks must never interrupt model initialization.
              }
            },
          }
        );
        return engine as unknown as LocalEngine;
      } catch (error) {
        worker.terminate();
        throw error;
      }
    })();
  }

  try {
    return await enginePromise;
  } catch (error) {
    enginePromise = null;
    throw error;
  }
}

/**
 * Runs inference in a dedicated browser worker. The conversation is never sent
 * to a DocuNexa AI API or third-party inference endpoint.
 */
export async function generateLocalSupportReply(
  messages: LocalSupportMessage[],
  onProgress?: (message: string) => void
): Promise<string> {
  const engine = await loadLocalEngine(onProgress);
  const response = await engine.chat.completions.create({
    messages,
    temperature: 0.2,
    top_p: 0.85,
    max_tokens: LOCAL_SUPPORT_MAX_OUTPUT_TOKENS,
  });

  const content = response.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('The local model returned an empty response.');
  }
  return content.trim();
}
