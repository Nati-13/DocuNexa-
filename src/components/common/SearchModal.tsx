'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Search, X, ArrowRight } from 'lucide-react';
import { ALL_TOOLS } from '@/config/tools';
import { DynamicIcon } from '@/components/common/DynamicIcon';
import { ToolItem } from '@/types';
import { useAccessibleDialog } from '@/lib/a11y/useAccessibleDialog';

interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SearchModal: React.FC<SearchModalProps> = ({ isOpen, onClose }) => {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useAccessibleDialog<HTMLDivElement>({
    isOpen,
    onClose,
    initialFocusRef: inputRef,
  });

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
    }
  }, [isOpen]);

  // Filter tools based on query
  const filteredTools = React.useMemo(() => {
    const publicTools = ALL_TOOLS.filter((t) => !t.isHidden);
    if (!query.trim()) {
      return publicTools.slice(0, 8); // show popular / first batch when empty
    }
    const cleanQuery = query.toLowerCase().trim();
    return publicTools.filter((tool) => {
      return (
        tool.name.toLowerCase().includes(cleanQuery) ||
        tool.description.toLowerCase().includes(cleanQuery) ||
        tool.category.toLowerCase().includes(cleanQuery) ||
        tool.keywords.some((k) => k.toLowerCase().includes(cleanQuery))
      );
    });
  }, [query]);

  // Keyboard navigation
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % Math.max(1, filteredTools.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + filteredTools.length) % Math.max(1, filteredTools.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredTools[selectedIndex]) {
        handleSelect(filteredTools[selectedIndex]);
      }
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  const handleSelect = (tool: ToolItem) => {
    router.push(`/tools/${tool.slug}`);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Search PDF tools"
      className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4 bg-ink/40  animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className="w-full max-w-2xl bg-surface rounded-md shadow-subtle border border-border overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search input header */}
        <div className="relative flex items-center px-4 py-3.5 border-b border-border">
          <Search className="w-5 h-5 text-muted mr-3 shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            aria-label="Search PDF tools"
            placeholder="Search PDF tools... (e.g., 'split', 'word', 'compress', 'unit')"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            className="w-full bg-transparent text-ink placeholder-slate-500 dark:placeholder-slate-400 text-sm focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search dialog"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 hover:bg-slate-100 dark:hover:bg-surface transition-colors"
          >
            <X size={18} />
          </button>
        </div>

        {/* Results List */}
        <div className="max-h-96 overflow-y-auto p-2">
          {filteredTools.length === 0 ? (
            <div className="py-12 text-center text-muted">
              <p className="text-sm">No PDF tools found matching &ldquo;{query}&rdquo;</p>
              <p className="text-xs text-muted mt-1">
                Try searching for &ldquo;merge&rdquo;, &ldquo;cutter&rdquo;, &ldquo;ocr&rdquo;, or &ldquo;watermark&rdquo;
              </p>
            </div>
          ) : (
            <div className="space-y-1">
              <div className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-muted">
                {query ? `Matching Tools (${filteredTools.length})` : 'Popular Tools'}
              </div>
              {filteredTools.map((tool, idx) => {
                const isSelected = idx === selectedIndex;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => handleSelect(tool)}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onFocus={() => setSelectedIndex(idx)}
                    className={`w-full text-left flex items-center justify-between px-3 py-2.5 rounded-md cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-none ${
                      isSelected
                        ? 'bg-brand-50 dark:bg-brand-950/60 text-brand-900 dark:text-brand-100'
                        : 'hover:bg-slate-50 dark:hover:bg-surface/60 text-ink'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'bg-brand-600 text-white'
                            : 'bg-paper text-muted'
                        }`}
                      >
                        <DynamicIcon name={tool.iconName} size={16} aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm truncate">{tool.name}</span>
                          {tool.badge && (
                            <span className="px-1.5 py-0.5 text-[9px] font-bold rounded bg-brand-100 dark:bg-brand-900/60 text-brand-700 dark:text-brand-300">
                              {tool.badge}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted truncate">
                          {tool.description}
                        </p>
                      </div>
                    </div>
                    <ArrowRight
                      size={15}
                      aria-hidden="true"
                      className={`shrink-0 ml-3 transition-opacity ${
                        isSelected ? 'opacity-100 text-brand' : 'opacity-0'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer shortcuts */}
        <div className="px-4 py-2.5 bg-slate-50 dark:bg-ink/40 border-t border-border flex items-center justify-between text-[11px] text-muted">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="px-1.5 py-0.5 rounded bg-surface border border-border shadow-xs">
                ↑
              </kbd>{' '}
              <kbd className="px-1.5 py-0.5 rounded bg-surface border border-border shadow-xs">
                ↓
              </kbd>{' '}
              to navigate
            </span>
            <span>
              <kbd className="px-1.5 py-0.5 rounded bg-surface border border-border shadow-xs">
                ↵
              </kbd>{' '}
              to select
            </span>
          </div>
          <span>
            <kbd className="px-1.5 py-0.5 rounded bg-surface border border-border shadow-xs">
              ESC
            </kbd>{' '}
            to close
          </span>
        </div>
      </div>
    </div>
  );
};
