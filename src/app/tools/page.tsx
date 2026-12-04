'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { COMING_SOON_TOOLS } from '@/config/comingSoonTools';
import { ALL_TOOLS, TOOL_CATEGORIES } from '@/config/tools';
import { DynamicIcon } from '@/components/common/DynamicIcon';
import { filterToolDiscovery } from '@/lib/toolDiscovery';
import type { ToolCategory } from '@/types';
import { Search, Star, ArrowRight } from 'lucide-react';
import { AdSlot } from '@/components/ads/AdSlot';

export default function ToolsDirectoryPage() {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<'all' | ToolCategory>('all');
  const [favorites, setFavorites] = useState<string[]>([]);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('docunexa-favorites');
      if (saved) setFavorites(JSON.parse(saved));
    } catch {
      // ignore unavailable or malformed local storage
    }
  }, []);

  const toggleFavorite = (event: React.MouseEvent, id: string) => {
    event.preventDefault();
    event.stopPropagation();
    const updated = favorites.includes(id)
      ? favorites.filter((favorite) => favorite !== id)
      : [...favorites, id];
    setFavorites(updated);
    try {
      localStorage.setItem('docunexa-favorites', JSON.stringify(updated));
    } catch {
      // Favorites are an enhancement; storage restrictions must not block tool access.
    }
  };

  const { available: filteredTools, upcoming: filteredComingSoonTools } = filterToolDiscovery(
    ALL_TOOLS,
    COMING_SOON_TOOLS,
    searchQuery,
    activeCategory,
  );
  const availableCount = ALL_TOOLS.filter((tool) => !tool.isHidden && tool.status !== 'hidden').length;

  return (
    <main className="min-h-screen bg-paper text-ink transition-colors py-10 md:py-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <header className="text-center max-w-3xl mx-auto space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-md bg-surface text-brand border border-border text-xs font-semibold uppercase tracking-wider">
            <span>DocuNexa Toolbox</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-serif font-bold tracking-tight text-ink">
            All PDF Tools & Upcoming Features
          </h1>
          <p className="text-muted text-sm sm:text-base leading-relaxed">
            Search the tools available today and browse planned features in the same directory. Upcoming entries are not available to open yet; core document processing remains in your browser.
          </p>
          <div className="relative max-w-xl mx-auto pt-2">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-muted w-4 h-4 pointer-events-none" aria-hidden="true" />
            <input
              type="search"
              id="tools-directory-search"
              aria-label="Search available and upcoming DocuNexa tools"
              placeholder="Search tools by name, category, or capability..."
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              className="w-full pl-11 pr-4 py-3 rounded-md bg-surface border border-border text-sm text-ink placeholder:text-muted focus:outline-hidden focus:ring-2 focus:ring-brand transition-colors"
            />
          </div>
        </header>

        <div role="group" aria-label="Filter tools by category" className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none justify-start md:justify-center px-1">
          <button
            type="button"
            data-tool-filter="all"
            aria-pressed={activeCategory === 'all'}
            onClick={() => setActiveCategory('all')}
            className={`px-3.5 py-2 rounded-md text-xs font-semibold shrink-0 transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-hidden ${
              activeCategory === 'all'
                ? 'bg-brand text-brand-fg'
                : 'bg-surface border border-border text-ink hover:bg-paper'
            }`}
          >
            All Tools ({availableCount} available + {COMING_SOON_TOOLS.length} upcoming)
          </button>
          {TOOL_CATEGORIES.map((category) => (
            <button
              key={category.id}
              type="button"
              data-tool-filter={category.id}
              aria-pressed={activeCategory === category.id}
              onClick={() => setActiveCategory(category.id)}
              className={`px-3.5 py-2 rounded-md text-xs font-semibold shrink-0 transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-hidden ${
                activeCategory === category.id
                  ? 'bg-brand text-brand-fg'
                  : 'bg-surface border border-border text-ink hover:bg-paper'
              }`}
            >
              {category.name}
            </button>
          ))}
        </div>

        <div
          data-tool-discovery-grid="true"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5"
        >
          {filteredTools.map((tool) => {
            const isFavorite = favorites.includes(tool.id);
            const isFlagship = tool.id === 'pdf-unit-cutter';
            return (
              <Link
                key={tool.id}
                data-tool-id={tool.id}
                data-tool-status="available"
                href={`/tools/${tool.slug}`}
                className={`dnx-tool-card group relative p-5 rounded-md transition-colors flex flex-col justify-between cursor-pointer focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-hidden ${
                  isFlagship
                    ? 'bg-surface border-2 border-brand'
                    : 'bg-surface border border-border hover:border-brand/60'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className={`w-10 h-10 rounded-md flex items-center justify-center transition-colors ${
                    isFlagship ? 'bg-brand text-brand-fg' : 'bg-paper text-brand border border-border'
                  }`}>
                    <DynamicIcon name={tool.iconName} size={20} />
                  </div>
                  <div className="flex items-center gap-1.5">
                    {tool.badge && (
                      <span className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider ${
                        tool.badge === 'Featured'
                          ? 'bg-brand/10 border border-brand/20 text-brand'
                          : 'bg-paper border border-border text-muted'
                      }`}>
                        {tool.badge}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={(event) => toggleFavorite(event, tool.id)}
                      aria-label={isFavorite ? `Remove ${tool.name} from favorites` : `Add ${tool.name} to favorites`}
                      className={`p-1.5 rounded cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-hidden ${
                        isFavorite ? 'text-accent hover:opacity-80' : 'text-border hover:text-muted'
                      }`}
                    >
                      <Star size={15} fill={isFavorite ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                </div>
                <div className="mt-4 space-y-1.5">
                  <h2 className="font-semibold text-sm text-ink group-hover:text-brand transition-colors">{tool.name}</h2>
                  <p className="text-xs text-muted line-clamp-2 leading-relaxed">{tool.description}</p>
                </div>
                <div className="mt-5 pt-3 border-t border-border flex items-center justify-between text-xs">
                  <span className="text-[11px] font-medium text-brand flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-brand" />Client-side
                  </span>
                  <span className="font-semibold text-brand flex items-center gap-1">
                    <span>Open tool</span>
                    <ArrowRight size={12} className="group-hover:translate-x-0.5 transition-transform" />
                  </span>
                </div>
              </Link>
            );
          })}

          {filteredComingSoonTools.map((tool) => (
            <article
              key={tool.id}
              data-tool-id={tool.id}
              data-tool-status="coming-soon"
              aria-label={`${tool.name} — Coming Soon`}
              aria-disabled="true"
              className="dnx-tool-card relative p-5 rounded-md border border-dashed border-accent/50 bg-surface/75 flex flex-col justify-between gap-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="w-10 h-10 rounded-md bg-accent/10 border border-accent/20 text-accent flex items-center justify-center">
                  <DynamicIcon name={tool.iconName} size={18} />
                </div>
                <span className="px-2 py-1 rounded-full bg-accent/10 border border-accent/25 text-accent text-[9px] font-bold uppercase tracking-wider">Coming Soon</span>
              </div>
              <div className="mt-4 space-y-2">
                <h2 className="font-semibold text-sm text-ink">{tool.name}</h2>
                <p className="text-xs text-muted leading-relaxed line-clamp-3">{tool.description}</p>
              </div>
              <div className="mt-4 pt-3 border-t border-border flex items-center justify-between text-[11px] font-semibold">
                <span className="text-muted">{tool.categoryName}</span>
                <span className="text-accent">Not available yet</span>
              </div>
            </article>
          ))}

          {filteredTools.length === 0 && filteredComingSoonTools.length === 0 && (
            <div
              data-tool-discovery-empty="true"
              role="status"
              aria-live="polite"
              className="col-span-full p-10 text-center rounded-md bg-surface border border-border space-y-3"
            >
              <p className="text-base font-bold text-ink">No matching tools found</p>
              <p className="text-xs text-muted">Try another keyword or reset the category filter.</p>
              <button
                type="button"
                onClick={() => { setSearchQuery(''); setActiveCategory('all'); }}
                className="px-4 py-2 rounded-md bg-brand text-brand-fg text-xs font-semibold focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-hidden"
              >
                Reset filters
              </button>
            </div>
          )}
        </div>

        <div className="pt-2 max-w-5xl mx-auto">
          <AdSlot slotId="tools-directory-bottom" format="horizontal" />
        </div>
      </div>
    </main>
  );
}
