import { getPublicTools } from '@/config/tools';

export type ToolWorkloadClass = 'light' | 'standard' | 'conversion' | 'heavy';
export type ToolQuotaTier = 'free' | 'standard' | 'pro' | 'lifetime';

export interface ToolDailyQuotaView {
  available: boolean;
  toolId: string;
  tier: ToolQuotaTier;
  workload: string;
  limit: number;
  used: number | null;
  remaining: number | null;
  resetAt: string;
}


export const DAILY_TOOL_RUN_LIMITS: Record<ToolQuotaTier, Record<ToolWorkloadClass, number>> = {
  free: { light: 15, standard: 5, conversion: 3, heavy: 1 },
  standard: { light: 60, standard: 25, conversion: 15, heavy: 8 },
  pro: { light: 120, standard: 60, conversion: 30, heavy: 15 },
  lifetime: { light: 60, standard: 25, conversion: 15, heavy: 8 },
};

const TOOL_WORKLOAD_CLASS: Record<string, ToolWorkloadClass> = {
  'pdf-unit-cutter': 'standard',
  'split-pdf': 'standard',
  'merge-pdf': 'standard',
  'remove-pages': 'standard',
  'extract-pages': 'standard',
  'organize-pdf': 'standard',
  'scan-to-pdf': 'conversion',
  'compress-pdf': 'standard',
  'repair-pdf': 'standard',
  'ocr-pdf': 'heavy',
  'jpg-to-pdf': 'conversion',
  'word-to-pdf': 'conversion',
  'powerpoint-to-pdf': 'conversion',
  'excel-to-pdf': 'conversion',
  'html-to-pdf': 'conversion',
  'pdf-to-jpg': 'heavy',
  'pdf-to-word': 'conversion',
  'pdf-to-powerpoint': 'conversion',
  'pdf-to-excel': 'conversion',
  'pdf-to-pdfa': 'conversion',
  'rotate-pdf': 'standard',
  'add-page-numbers': 'standard',
  'add-watermark': 'standard',
  'crop-pdf': 'standard',
  'edit-pdf': 'standard',
  'pdf-forms': 'standard',
  'protect-pdf': 'standard',
  'unlock-pdf': 'standard',
  'sign-pdf': 'standard',
  'compare-pdf': 'heavy',
  'ai-summarizer': 'standard',
  'translate-pdf': 'standard',
  'pdf-to-markdown': 'standard',
  'batch-pdf-processing': 'heavy',
  'ai-pdf-translator': 'standard',
  'ai-humanizer': 'light',
  'ai-writing-detector': 'light',
  'chat-with-pdf': 'standard',
  'secure-pdf-redaction': 'heavy',
  'pdf-metadata-editor': 'standard',
  'flatten-pdf': 'standard',
  'pdf-accessibility-checker': 'standard',
  'extract-images-from-pdf': 'heavy',
};

export function getToolWorkloadClass(toolId: string): ToolWorkloadClass | null {
  return TOOL_WORKLOAD_CLASS[toolId] || null;
}

export function getToolDailyRunLimit(toolId: string, tier: ToolQuotaTier): number {
  const workload = getToolWorkloadClass(toolId);
  if (!workload) return 0;
  return DAILY_TOOL_RUN_LIMITS[tier][workload];
}

export function getDailyRunLimitSummary(tier: ToolQuotaTier): string {
  const limits = DAILY_TOOL_RUN_LIMITS[tier];
  return `${limits.light} light-text / ${limits.standard} standard PDF / ${limits.conversion} conversion / ${limits.heavy} resource-intensive runs per tool per day`;
}

export function getToolQuotaPolicyCoverage(): { publicTools: number; missing: string[]; extra: string[] } {
  const publicIds = getPublicTools().map((tool) => tool.id);
  const missing = publicIds.filter((id) => !TOOL_WORKLOAD_CLASS[id]);
  const extra = Object.keys(TOOL_WORKLOAD_CLASS).filter((id) => !publicIds.includes(id));
  return { publicTools: publicIds.length, missing, extra };
}
