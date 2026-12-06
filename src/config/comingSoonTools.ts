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

export const COMING_SOON_TOOLS: ComingSoonToolInfo[] = [];
