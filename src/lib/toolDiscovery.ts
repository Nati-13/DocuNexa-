import type { ToolCategory } from '@/types';

export type ToolDiscoveryCategory = 'all' | ToolCategory;

export interface ToolDiscoveryCandidate {
  id: string;
  name: string;
  description: string;
  category: ToolCategory;
  keywords: readonly string[];
  isHidden?: boolean;
  status?: 'active' | 'beta' | 'hidden';
}

function matchesToolQuery(
  tool: ToolDiscoveryCandidate,
  query: string,
  category: ToolDiscoveryCategory,
): boolean {
  if (category !== 'all' && tool.category !== category) return false;
  if (!query) return true;

  return (
    tool.name.toLowerCase().includes(query) ||
    tool.description.toLowerCase().includes(query) ||
    tool.keywords.some((keyword) => keyword.toLowerCase().includes(query))
  );
}

export function filterToolDiscovery<TAvailable extends ToolDiscoveryCandidate, TUpcoming extends ToolDiscoveryCandidate>(
  availableTools: readonly TAvailable[],
  upcomingTools: readonly TUpcoming[],
  searchQuery: string,
  activeCategory: ToolDiscoveryCategory,
): { available: TAvailable[]; upcoming: TUpcoming[] } {
  const query = searchQuery.trim().toLowerCase();
  return {
    available: availableTools.filter(
      (tool) => !tool.isHidden && tool.status !== 'hidden' && matchesToolQuery(tool, query, activeCategory),
    ),
    upcoming: upcomingTools.filter((tool) => matchesToolQuery(tool, query, activeCategory)),
  };
}

export function getToolCatalogIssues(
  availableTools: readonly ToolDiscoveryCandidate[],
  upcomingTools: readonly ToolDiscoveryCandidate[],
): string[] {
  const issues: string[] = [];
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const entries = [
    ...availableTools.filter((tool) => !tool.isHidden && tool.status !== 'hidden'),
    ...upcomingTools,
  ];

  for (const tool of entries) {
    const id = tool.id.trim().toLowerCase();
    const name = tool.name.trim().replace(/\s+/g, ' ').toLowerCase();
    if (seenIds.has(id)) issues.push(`Duplicate tool id: ${tool.id}`);
    if (seenNames.has(name)) issues.push(`Duplicate tool name: ${tool.name}`);
    seenIds.add(id);
    seenNames.add(name);
  }
  return issues;
}
