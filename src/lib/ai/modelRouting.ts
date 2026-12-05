/**
 * DocuNexa AI model selection.
 *
 * Every NVIDIA task uses the single configured Nemotron 3 Ultra model. Task
 * metadata remains useful for audit, policy and reasoning-effort selection,
 * but no task or caller can switch the NVIDIA deployment to another model.
 */

const DOCUMENT_AI_TASKS = new Set([
  'document_translation',
  'document_chat',
  'document_summarization',
  'document_rewriting',
  'document_assistance',
]);

export const DEFAULT_NVIDIA_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';

export function isDocumentAiTask(task: unknown): boolean {
  return typeof task === 'string' && DOCUMENT_AI_TASKS.has(task.trim().toLowerCase());
}

export function resolveNvidiaModel(
  _task: unknown,
  explicitModel?: string,
  defaultModel = process.env.NVIDIA_MODEL?.trim() || DEFAULT_NVIDIA_MODEL
): string {
  const selectedModel = defaultModel.trim() || DEFAULT_NVIDIA_MODEL;
  const requestedModel = typeof explicitModel === 'string' ? explicitModel.trim() : '';

  if (requestedModel && requestedModel !== selectedModel) {
    throw new Error(
      'DocuNexa uses one configured NVIDIA model for all tasks; per-request model overrides are disabled.'
    );
  }

  return selectedModel;
}
