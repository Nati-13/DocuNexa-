/**
 * DocuNexa AI model selection.
 *
 * Every NVIDIA role is pinned to Nemotron 3 Ultra. Legacy model settings and
 * per-request overrides are rejected rather than silently selecting another model.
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

export function resolveNvidiaModel(_task: unknown, explicitModel?: string): string {
  const configuredModel = process.env.NVIDIA_MODEL?.trim();
  if (configuredModel && configuredModel !== DEFAULT_NVIDIA_MODEL) {
    throw new Error(
      `NVIDIA_MODEL is configured as "${configuredModel}", but DocuNexa now supports only "${DEFAULT_NVIDIA_MODEL}". Update the deployment configuration before enabling AI.`
    );
  }

  const requestedModel = typeof explicitModel === 'string' ? explicitModel.trim() : '';
  if (requestedModel && requestedModel !== DEFAULT_NVIDIA_MODEL) {
    throw new Error(
      'DocuNexa uses one Nemotron 3 Ultra model for every NVIDIA task; per-request model overrides are disabled.'
    );
  }

  return DEFAULT_NVIDIA_MODEL;
}
