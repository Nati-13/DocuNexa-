import type { ToolCategory } from '@/types';

export interface ComingSoonToolInfo {
  id: string;
  name: string;
  description: string;
  category: ToolCategory;
  categoryName: string;
  iconName: string;
  keywords: string[];
  availability: 'coming-soon';
}

export const COMING_SOON_TOOLS: ComingSoonToolInfo[] = [
  {
    id: 'ai-pdf-translator',
    name: 'AI PDF Translator',
    description: 'Translate PDF documents into selected target languages while preserving structure and layout where supported.',
    category: 'intelligence',
    categoryName: 'PDF Intelligence',
    iconName: 'Languages',
    keywords: ['translator', 'translation', 'translate pdf', 'languages', 'multilingual'],
    availability: 'coming-soon',
  },
  {
    id: 'ai-humanizer',
    name: 'AI Humanizer',
    description: 'Improve supported document text for clarity, tone, flow, and natural readability.',
    category: 'intelligence',
    categoryName: 'PDF Intelligence',
    iconName: 'Sparkles',
    keywords: ['humanizer', 'rewrite', 'writing', 'tone', 'clarity'],
    availability: 'coming-soon',
  },
  {
    id: 'ai-writing-detector',
    name: 'AI Writing Detector',
    description: 'Review writing patterns for indicative AI-generated signals. Results are probabilistic and cannot prove authorship.',
    category: 'intelligence',
    categoryName: 'PDF Intelligence',
    iconName: 'Search',
    keywords: ['detector', 'ai writing', 'authorship', 'writing analysis'],
    availability: 'coming-soon',
  },
  {
    id: 'chat-with-pdf',
    name: 'Chat with PDF',
    description: 'Ask questions about a document and explore summaries, key passages, and page references while preserving file privacy.',
    category: 'intelligence',
    categoryName: 'PDF Intelligence',
    iconName: 'MessageSquare',
    keywords: ['chat', 'ask pdf', 'questions', 'document assistant'],
    availability: 'coming-soon',
  },
  {
    id: 'secure-pdf-redaction',
    name: 'Secure PDF Redaction',
    description: 'Permanently remove sensitive content with independent verification that redacted information cannot be recovered.',
    category: 'security',
    categoryName: 'PDF Security',
    iconName: 'ShieldCheck',
    keywords: ['redaction', 'redact', 'remove sensitive text', 'privacy'],
    availability: 'coming-soon',
  },
  {
    id: 'batch-pdf-processing',
    name: 'Batch PDF Processing',
    description: 'Convert, organize, and process multiple documents together in one guided workflow.',
    category: 'organize',
    categoryName: 'Organize PDF',
    iconName: 'Layers',
    keywords: ['batch', 'bulk', 'multiple files', 'workflow'],
    availability: 'coming-soon',
  },
];
