import type { ToolCategory } from '@/types';

export interface ComingSoonToolInfo {
  id: string;
  name: string;
  description: string;
  category: ToolCategory;
  categoryName: string;
  iconName: string;
  keywords: string[];
}

export const COMING_SOON_TOOLS: ComingSoonToolInfo[] = [
  {
    id: 'ai-humanizer',
    name: 'AI Humanizer',
    description: 'Improve writing clarity, tone, flow, and natural readability in supported document text.',
    category: 'intelligence',
    categoryName: 'PDF Intelligence',
    iconName: 'WandSparkles',
    keywords: ['humanizer', 'rewrite', 'writing', 'tone', 'clarity'],
  },
  {
    id: 'ai-writing-detector',
    name: 'AI Writing Detector',
    description: 'Review writing patterns for indicative AI-generated signals. Results will be probabilistic and will not prove authorship.',
    category: 'intelligence',
    categoryName: 'PDF Intelligence',
    iconName: 'ScanSearch',
    keywords: ['detector', 'ai writing', 'authorship', 'writing analysis'],
  },
  {
    id: 'chat-with-pdf',
    name: 'Chat with PDF',
    description: 'Ask questions about a document and explore summaries, key passages, and page references without losing sight of file privacy.',
    category: 'intelligence',
    categoryName: 'PDF Intelligence',
    iconName: 'MessageCircle',
    keywords: ['chat', 'ask pdf', 'questions', 'document assistant'],
  },
  {
    id: 'secure-pdf-redaction',
    name: 'Secure PDF Redaction',
    description: 'Permanently remove sensitive content with independent verification that redacted information cannot be recovered.',
    category: 'security',
    categoryName: 'PDF Security',
    iconName: 'ShieldCheck',
    keywords: ['redaction', 'redact', 'remove sensitive text', 'privacy'],
  },
  {
    id: 'batch-pdf-processing',
    name: 'Batch PDF Processing',
    description: 'Convert, organize, and process multiple documents together in one guided workflow.',
    category: 'organize',
    categoryName: 'Organize PDF',
    iconName: 'Layers',
    keywords: ['batch', 'bulk', 'multiple files', 'workflow'],
  },
];
