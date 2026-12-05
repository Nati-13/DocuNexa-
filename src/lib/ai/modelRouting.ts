/**
 * DocuNexa AI task-to-model routing.
 *
 * The existing Nemotron 3.5 model remains the default for support and structured
 * instruction-planning tasks. Nemotron 3 Ultra is selected only for explicitly
 * allowlisted free-form document tasks.
 */

const DOCUMENT_AI_TASKS = new Set([
  'document_translation',
  'document_chat',
  'document_summarization',
  'document_rewriting',
  'document_assistance',
]);

const DEFAULT_NVIDIA_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';

export function isDocumentAiTask(task: unknown): boolean {
  return typeof task === 'string' && DOCUMENT_AI_TASKS.has(task.trim().toLowerCase());
}

export function resolveNvidiaModel(
  task: unknown,
  explicitModel?: string,
  defaultModel = process.env.NVIDIA_MODEL?.trim() || DEFAULT_NVIDIA_MODEL
): string {
  // Explicit model selection is reserved for trusted server-side callers.
  if (typeof explicitModel === 'string' && explicitModel.trim()) {
    return explicitModel.trim();
  }

  if (isDocumentAiTask(task)) {
    const documentModel = process.env.NVIDIA_DOCUMENT_MODEL?.trim();
    if (!documentModel) {
      throw new Error('NVIDIA_DOCUMENT_MODEL is not configured; document AI is unavailable.');
    }
    return documentModel;
  }

  return defaultModel;
}
