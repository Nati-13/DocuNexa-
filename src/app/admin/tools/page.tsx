'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Wrench,
  ShieldCheck,
  Lock,
  Globe,
  Search,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Loader2,
  ArrowRight,
  Filter,
} from 'lucide-react';
import { TOOL_CATEGORIES } from '@/config/tools';

interface ToolAccessItem {
  id: string;
  name: string;
  slug: string;
  category: string;
  description: string;
  badge?: string;
  isFlagship: boolean;
  accessMode: 'public' | 'signup_required';
  updatedAt?: string | null;
}

export default function AdminToolAccessPage() {
  const [tools, setTools] = useState<ToolAccessItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [modeFilter, setModeFilter] = useState<'all' | 'public' | 'signup_required'>('all');
  const [updatingToolId, setUpdatingToolId] = useState<string | null>(null);
  const [notification, setNotification] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const fetchTools = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch('/api/admin/tools/access');
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Unable to load tool access configurations. Please retry.');
      }
      setTools(data.tools || []);
    } catch (err: any) {
      setLoadError(err.message || 'Unable to load tool access configurations. Please retry.');
      setNotification({
        type: 'error',
        message: err.message || 'Error fetching tool settings.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTools();
  }, [fetchTools]);

  const handleToggleAccessMode = async (tool: ToolAccessItem) => {
    const nextMode = tool.accessMode === 'public' ? 'signup_required' : 'public';
    setUpdatingToolId(tool.id);
    setNotification(null);

    // Optimistic UI update
    setTools((prev) =>
      prev.map((t) => (t.id === tool.id ? { ...t, accessMode: nextMode } : t))
    );

    try {
      const res = await fetch('/api/admin/tools/access', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toolId: tool.id,
          accessMode: nextMode,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Failed to update tool access setting.');
      }

      setNotification({
        type: 'success',
        message: `"${tool.name}" is now set to ${nextMode === 'signup_required' ? 'Sign-up required' : 'Public'}.`,
      });
    } catch (err: any) {
      // Revert optimistic update
      setTools((prev) =>
        prev.map((t) => (t.id === tool.id ? { ...t, accessMode: tool.accessMode } : t))
      );
      setNotification({
        type: 'error',
        message: err.message || 'Error toggling access mode.',
      });
    } finally {
      setUpdatingToolId(null);
    }
  };

  const filteredTools = tools.filter((t) => {
    const matchesSearch =
      t.name.toLowerCase().includes(search.toLowerCase()) ||
      t.id.toLowerCase().includes(search.toLowerCase()) ||
      t.description.toLowerCase().includes(search.toLowerCase());

    const matchesCategory =
      categoryFilter === 'all' || t.category === categoryFilter;

    const matchesMode =
      modeFilter === 'all' || t.accessMode === modeFilter;

    return matchesSearch && matchesCategory && matchesMode;
  });

  const totalCount = tools.length;
  const publicCount = tools.filter((t) => t.accessMode === 'public').length;
  const protectedCount = tools.filter((t) => t.accessMode === 'signup_required').length;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-ink flex items-center gap-2">
            <Wrench className="text-brand" size={28} />
            Tool Access Management
          </h1>
          <p className="text-xs sm:text-sm text-muted mt-1">
            Configure access restrictions per tool. Public tools are usable without an account; protected tools require verified authentication.
          </p>
        </div>

        <button
          onClick={fetchTools}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3 py-2 rounded-md bg-paper border border-border text-xs font-semibold text-ink hover:bg-slate-100 dark:hover:bg-surface transition-colors cursor-pointer"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Overview Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-md bg-surface border border-border space-y-1">
          <span className="text-xs font-medium text-muted">Total Registered Tools</span>
          <p className="text-2xl font-extrabold text-ink">{loadError ? '—' : totalCount}</p>
        </div>

        <div className="p-4 rounded-md bg-surface border border-border space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted">Public (No Sign-up)</span>
            <span className="p-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
              <Globe size={14} />
            </span>
          </div>
          <p className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
            {loadError ? '—' : publicCount}
          </p>
        </div>

        <div className="p-4 rounded-md bg-surface border border-border space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted">Sign-up Required</span>
            <span className="p-1 rounded-full bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400">
              <Lock size={14} />
            </span>
          </div>
          <p className="text-2xl font-extrabold text-amber-600 dark:text-amber-400">
            {loadError ? '—' : protectedCount}
          </p>
        </div>
      </div>

      {/* Notification Toast */}
      {notification && (
        <div
          role="alert"
          className={`p-3.5 rounded-md flex items-start gap-2.5 text-xs font-medium ${
            notification.type === 'success'
              ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300'
          }`}
        >
          {notification.type === 'success' ? (
            <CheckCircle2 size={16} className="shrink-0 mt-0.5 text-emerald-600" />
          ) : (
            <AlertCircle size={16} className="shrink-0 mt-0.5 text-rose-600" />
          )}
          <span className="flex-1">{notification.message}</span>
          <button
            onClick={() => setNotification(null)}
            className="text-muted hover:text-ink text-xs font-bold px-1"
          >
            ✕
          </button>
        </div>
      )}

      {/* Filters Toolbar */}
      <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between bg-surface p-3.5 rounded-md border border-border text-xs">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tools by name, ID, or description..."
            className="w-full pl-9 pr-3.5 py-2 rounded-md bg-paper border border-border text-ink placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-brand focus:border-brand"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Category filter */}
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 rounded-md bg-paper border border-border text-ink focus:outline-none focus:ring-1 focus:ring-brand"
          >
            <option value="all">All Categories</option>
            {TOOL_CATEGORIES.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>

          {/* Access mode filter */}
          <select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value as any)}
            className="px-3 py-2 rounded-md bg-paper border border-border text-ink focus:outline-none focus:ring-1 focus:ring-brand"
          >
            <option value="all">All Modes</option>
            <option value="public">Public Only</option>
            <option value="signup_required">Sign-up Required Only</option>
          </select>
        </div>
      </div>

      {/* Tools Table */}
      <div className="bg-surface rounded-md border border-border shadow-subtle overflow-hidden">
        {loadError ? (
          <div role="alert" className="p-8 text-center space-y-3">
            <p className="text-xs text-rose-600 dark:text-rose-400">{loadError}</p>
            <button type="button" onClick={() => void fetchTools()} className="px-3 py-1.5 rounded-md border border-border text-xs font-semibold text-ink hover:bg-paper">
              Retry
            </button>
          </div>
        ) : loading ? (
          <div className="p-12 text-center text-muted flex flex-col items-center gap-3">
            <Loader2 size={24} className="animate-spin text-brand" />
            <span className="text-xs">Loading tool configurations...</span>
          </div>
        ) : filteredTools.length === 0 ? (
          <div className="p-12 text-center text-muted text-xs">
            No tools found matching your current filter criteria.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-paper border-b border-border text-muted font-bold uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-3 px-4">Tool Name & Info</th>
                  <th className="py-3 px-4">Tool ID</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Current Access Mode</th>
                  <th className="py-3 px-4 text-right">Access Mode Toggle</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filteredTools.map((t) => {
                  const isProtected = t.accessMode === 'signup_required';
                  const isUpdating = updatingToolId === t.id;

                  return (
                    <tr
                      key={t.id}
                      className="hover:bg-slate-50 dark:hover:bg-surface/50 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-ink text-sm">{t.name}</span>
                            {t.isFlagship && (
                              <span className="px-1.5 py-0.2 rounded bg-brand/10 text-brand font-bold text-[9px] uppercase tracking-wider">
                                Flagship
                              </span>
                            )}
                            {t.badge && (
                              <span className="px-1.5 py-0.2 rounded bg-slate-100 dark:bg-surface text-muted text-[9px]">
                                {t.badge}
                              </span>
                            )}
                          </div>
                          <span className="text-muted text-[11px] line-clamp-1">
                            {t.description}
                          </span>
                        </div>
                      </td>

                      <td className="py-3 px-4 font-mono text-muted text-xs">
                        <code>{t.id}</code>
                      </td>

                      <td className="py-3 px-4 capitalize text-muted">
                        {t.category.replace('-', ' ')}
                      </td>

                      <td className="py-3 px-4">
                        {isProtected ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-700 dark:text-amber-300 font-bold text-[10px]">
                            <Lock size={11} /> Sign-up Required
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 font-bold text-[10px]">
                            <Globe size={11} /> Public
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-2 justify-end">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={isProtected}
                            disabled={isUpdating}
                            onClick={() => handleToggleAccessMode(t)}
                            title={`Toggle access mode for ${t.name}`}
                            className={`relative inline-flex h-6 w-12 items-center rounded-full transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-brand focus:ring-offset-1 disabled:opacity-50 ${
                              isProtected
                                ? 'bg-amber-500'
                                : 'bg-slate-300 dark:bg-surface'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                                isProtected ? 'translate-x-7' : 'translate-x-1'
                              }`}
                            />
                          </button>

                          <span className="text-[11px] font-semibold w-24 text-left">
                            {isUpdating ? (
                              <Loader2 size={12} className="animate-spin text-muted" />
                            ) : isProtected ? (
                              <span className="text-amber-600 dark:text-amber-400">Sign-up required</span>
                            ) : (
                              <span className="text-emerald-600 dark:text-emerald-400">Public</span>
                            )}
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

