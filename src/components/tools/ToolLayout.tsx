'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronRight, ShieldCheck, ArrowRight, Lock, LogIn, UserPlus } from 'lucide-react';
import { ToolItem } from '@/types';
import { DynamicIcon } from '@/components/common/DynamicIcon';
import { ALL_TOOLS, TOOL_CATEGORIES } from '@/config/tools';
import { useAuth } from '@/context/AuthContext';
import { ToolSeoSection } from './ToolSeoSection';
import type { ToolDailyQuotaView } from '@/lib/tools/toolUsagePolicy';

interface ToolLayoutProps {
  tool: ToolItem;
  children: React.ReactNode;
}

export const ToolLayout: React.FC<ToolLayoutProps> = ({ tool, children }) => {
  const pathname = usePathname();
  const { user, loading: authLoading } = useAuth();
  const [accessMode, setAccessMode] = useState<'public' | 'signup_required'>('public');
  // The server uses the `intelligence` category as its Pro/Admin test gate.
  // Keep that category gated while the access API is loading or unavailable.
  const [requiresPro, setRequiresPro] = useState(tool.category.toLowerCase() === 'intelligence');
  const [serverAccessAllowed, setServerAccessAllowed] = useState<boolean | null>(null);
  const [serverAccessError, setServerAccessError] = useState('');
  const [checkingAccess, setCheckingAccess] = useState(true);
  const [dailyQuota, setDailyQuota] = useState<ToolDailyQuotaView | null>(null);

  useEffect(() => {
    let isMounted = true;
    // Do not show the previous route's quota while a different tool is loading.
    setDailyQuota(null);
    setAccessMode('public');
    setRequiresPro(tool.category.toLowerCase() === 'intelligence');
    setServerAccessAllowed(null);
    setServerAccessError('');
    setCheckingAccess(true);
    async function loadAccess() {
      try {
        const res = await fetch(`/api/tools/${tool.id}/access`, { cache: 'no-store' });
        const data = await res.json();
        if (isMounted && res.ok) {
          if (data.accessMode) setAccessMode(data.accessMode);
          setRequiresPro(data.requiresPro === true || tool.category.toLowerCase() === 'intelligence');
          setServerAccessAllowed(typeof data.allowed === 'boolean' ? data.allowed : null);
          setServerAccessError(typeof data.error === 'string' ? data.error : '');
          if (data.dailyQuota) setDailyQuota(data.dailyQuota as ToolDailyQuotaView);
        } else if (isMounted && data.code === 'TOOL_QUOTA_NOT_CONFIGURED') {
          setDailyQuota(null);
        }
      } catch {
        // Keep the workspace visible; execution still fails closed at the POST quota guard.
      } finally {
        if (isMounted) setCheckingAccess(false);
      }
    }
    const refresh = () => { void loadAccess(); };
    loadAccess();
    window.addEventListener('docunexa-tool-usage-updated', refresh);
    return () => {
      isMounted = false;
      window.removeEventListener('docunexa-tool-usage-updated', refresh);
    };
  }, [tool.id, tool.category]);

  const categoryInfo = TOOL_CATEGORIES.find((c) => c.id === tool.category);
  const publicToolCount = ALL_TOOLS.filter((item) => !item.isHidden && item.status !== 'hidden').length;
  const relatedTools = ALL_TOOLS.filter(
    (item) => item.id !== tool.id && item.category === tool.category && !item.isHidden && item.status !== 'hidden',
  ).slice(0, 3);
  const currentUrl = pathname || `/tools/${tool.slug}`;
  const isProtected = accessMode === 'signup_required' || requiresPro;
  const showAuthPrompt =
    !user &&
    (accessMode === 'signup_required' || (requiresPro && serverAccessAllowed !== true)) &&
    !authLoading &&
    !checkingAccess;
  const showProPrompt =
    Boolean(user) && requiresPro && serverAccessAllowed !== true && !authLoading && !checkingAccess;

  return (
    <div className="min-h-screen flex flex-col bg-paper text-ink transition-colors">
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 md:py-12">
        {/* Breadcrumb Navigation */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs font-medium text-muted mb-6">
          <Link href="/" className="hover:text-brand transition-colors focus-visible:ring-2 focus-visible:ring-brand rounded px-1">
            Home
          </Link>
          <ChevronRight size={13} aria-hidden="true" />
          <Link href="/tools" className="hover:text-brand transition-colors focus-visible:ring-2 focus-visible:ring-brand rounded px-1">
            Tools
          </Link>
          <ChevronRight size={13} aria-hidden="true" />
          {categoryInfo && (
            <>
              <span className="text-muted px-1">{categoryInfo.name}</span>
              <ChevronRight size={13} aria-hidden="true" />
            </>
          )}
          <span className="font-semibold text-ink px-1" aria-current="page">{tool.name}</span>
        </nav>

        {/* Tool Header Section */}
        <div className="text-center max-w-2xl mx-auto mb-10 space-y-3">
          {/* Tool Icon */}
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-md bg-surface text-brand border border-border mb-1">
            <DynamicIcon name={tool.iconName} size={24} />
          </div>

          <div className="flex items-center justify-center gap-2 flex-wrap">
            <h1 className="text-3xl sm:text-4xl font-serif font-bold tracking-tight text-ink">
              {tool.name}
            </h1>
            {tool.badge === 'Beta' && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 font-bold text-[10px] uppercase tracking-wider border border-amber-300 dark:border-amber-700">
                Beta
              </span>
            )}
            {isProtected && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-700 dark:text-amber-300 font-bold text-[10px] uppercase tracking-wider">
                <Lock size={10} /> {requiresPro ? 'Pro/Admin Access' : 'Sign-in Required'}
              </span>
            )}
          </div>

          <p className="text-sm sm:text-base text-muted leading-relaxed">
            {tool.description}
          </p>

          {/* Privacy & Guarantee Pill */}
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-surface border border-border text-muted text-xs font-medium">
            <ShieldCheck size={14} className="text-brand shrink-0" />
            <span>Document processing runs locally in your browser; account and usage checks may use the network.</span>
          </div>
          {dailyQuota && (
            <div
              className="mx-auto w-fit max-w-full rounded-md border border-border bg-surface px-3 py-2 text-xs text-muted"
              role="status"
              aria-live="polite"
            >
              {dailyQuota.available && dailyQuota.remaining !== null ? (
                <span>
                  <strong>Daily allowance:</strong> {dailyQuota.remaining} of {dailyQuota.limit} runs remaining for this tool · resets at 00:00 UTC
                </span>
              ) : (
                <span>
                  {dailyQuota.message
                    ? `Daily allowance unavailable: ${dailyQuota.message}`
                    : dailyQuota.limit > 0
                      ? `Daily allowance: ${dailyQuota.limit} runs for this tool. The current usage counter is temporarily unavailable; each run is checked by the server.`
                      : 'Daily allowance could not be loaded. The server will verify your allowance before processing.'}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Workspace is shown only after the server-provided access policy is resolved. */}
        <div className="w-full mb-16">
          {showAuthPrompt ? (
            <div className="w-full max-w-xl mx-auto my-8 p-6 sm:p-8 bg-surface border border-border rounded-xl shadow-subtle text-center space-y-6 animate-fade-in">
              <div className="w-14 h-14 mx-auto rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-900/60 flex items-center justify-center text-amber-600 dark:text-amber-400">
                <Lock size={26} />
              </div>

              <div className="space-y-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-700 dark:text-amber-300 font-bold text-[10px] uppercase tracking-wider">
                  Account Required
                </span>
                <h2 className="text-xl sm:text-2xl font-serif font-bold text-ink">
                  {requiresPro ? `Sign in for ${tool.name}` : `Sign in to use ${tool.name}`}
                </h2>
                <p className="text-xs sm:text-sm text-muted max-w-md mx-auto leading-relaxed">
                  {requiresPro
                    ? 'PDF Intelligence is restricted to active Pro subscribers and administrators during the beta. Sign in with an eligible account or review the available plans.'
                    : 'This tool requires an account to process documents. Sign in with your existing account or create a free account to continue.'}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                <Link
                  href={`/login?returnTo=${encodeURIComponent(currentUrl)}`}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-md bg-brand text-white font-semibold text-xs hover:bg-brand/90 transition-all shadow-xs"
                >
                  <LogIn size={14} />
                  <span>Sign In</span>
                </Link>
                <Link
                  href={`/signup?returnTo=${encodeURIComponent(currentUrl)}`}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-md bg-paper border border-border text-ink font-semibold text-xs hover:bg-slate-100 dark:hover:bg-surface transition-colors"
                >
                  <UserPlus size={14} />
                  <span>{requiresPro ? 'Create Account' : 'Create Free Account'}</span>
                </Link>
              </div>

              <div className="pt-4 border-t border-border flex items-center justify-center gap-4 text-[11px] text-muted">
                <span className="flex items-center gap-1">
                  <ShieldCheck size={12} className="text-brand" />
                  {requiresPro ? 'Active Pro subscription or administrator access required' : 'Free tier available (daily limits apply)'}
                </span>
                <span>•</span>
                <span>Document files are processed locally where supported</span>
              </div>
            </div>
          ) : showProPrompt ? (
            <div className="w-full max-w-xl mx-auto my-8 p-6 sm:p-8 bg-surface border border-border rounded-xl shadow-subtle text-center space-y-6 animate-fade-in" role="status">
              <div className="w-14 h-14 mx-auto rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-900/60 flex items-center justify-center text-amber-600 dark:text-amber-400">
                <Lock size={26} />
              </div>
              <div className="space-y-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-700 dark:text-amber-300 font-bold text-[10px] uppercase tracking-wider">
                  Pro/Admin Access Required
                </span>
                <h2 className="text-xl sm:text-2xl font-serif font-bold text-ink">{tool.name} is part of PDF Intelligence</h2>
                <p className="text-xs sm:text-sm text-muted max-w-md mx-auto leading-relaxed">
                  {serverAccessError || (serverAccessAllowed === false
                    ? 'An active Pro subscription or administrator entitlement is required to use this PDF Intelligence beta.'
                    : 'We could not verify your Pro/Admin entitlement. The workspace stays locked until the access service can confirm your account. Please retry or contact support.')}
                </p>
              </div>
              <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
                <Link href="/pricing" className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-md bg-brand text-white font-semibold text-xs hover:bg-brand/90 transition-all shadow-xs">
                  View Pro plans <ArrowRight size={14} />
                </Link>
                <Link href="/support" className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-md bg-paper border border-border text-ink font-semibold text-xs hover:border-brand/40 transition-colors">
                  Contact support
                </Link>
              </div>
            </div>
          ) : (
            children
          )}
        </div>

        {/* Informative Server-Rendered Documentation & Specifications */}
        <ToolSeoSection tool={tool} />

        {/* Related Tools Section */}
        {relatedTools.length > 0 && (
          <div className="pt-10 border-t border-border space-y-6">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-serif font-bold text-ink">
                More {categoryInfo?.name || 'Related'} Tools
              </h3>
              <Link
                href="/tools"
                className="text-xs font-semibold text-brand hover:underline flex items-center gap-1 focus-visible:ring-2 focus-visible:ring-brand rounded px-1"
              >
                <span>{`View all ${publicToolCount} tools`}</span>
                <ArrowRight size={13} />
              </Link>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
              {relatedTools.map((rel) => (
                <Link
                  key={rel.id}
                  href={`/tools/${rel.slug}`}
                  className="group p-5 rounded-md bg-surface border border-border hover:border-brand/60 transition-colors flex flex-col justify-between cursor-pointer focus-visible:ring-2 focus-visible:ring-brand focus-visible:outline-hidden"
                >
                  <div className="space-y-2.5">
                    <div className="w-9 h-9 rounded-md bg-paper text-brand flex items-center justify-center transition-colors border border-border">
                      <DynamicIcon name={rel.iconName} size={18} />
                    </div>
                    <h4 className="font-semibold text-sm text-ink group-hover:text-brand transition-colors">
                      {rel.name}
                    </h4>
                    <p className="text-xs text-muted line-clamp-2 leading-relaxed">
                      {rel.description}
                    </p>
                  </div>
                  <div className="mt-4 flex items-center text-xs font-semibold text-brand">
                    <span>Open tool</span>
                    <ArrowRight size={12} className="ml-1 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
