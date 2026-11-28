'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  Cookie,
  ShieldCheck,
  Check,
  X,
  SlidersHorizontal,
  ChevronRight,
  Lock,
  BarChart2,
  Megaphone,
} from 'lucide-react';
import {
  getStoredConsent,
  saveConsent,
  acceptAllCookies,
  rejectNonEssentialCookies,
  StoredConsent,
  CookiePreferences,
  onConsentChange,
} from '@/lib/consent/cookieConsent';
import { useAccessibleDialog } from '@/lib/a11y/useAccessibleDialog';

export const OPEN_COOKIE_PREFERENCES_EVENT = 'docunexa:open_cookie_preferences';

/**
 * Triggers reopening the cookie preferences interface from any component (e.g. footer button).
 */
export function openCookiePreferencesModal(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_COOKIE_PREFERENCES_EVENT));
  }
}

export function CookieConsentBanner() {
  const [mounted, setMounted] = useState(false);
  const [showBanner, setShowBanner] = useState(false);
  const [showCustomizeModal, setShowCustomizeModal] = useState(false);
  const [preferences, setPreferences] = useState<CookiePreferences>({
    necessary: true,
    analytics: false,
    advertising: false,
  });

  const modalRef = useAccessibleDialog<HTMLDivElement>({
    isOpen: showCustomizeModal,
    onClose: () => setShowCustomizeModal(false),
  });

  useEffect(() => {
    setMounted(true);
    const existing = getStoredConsent();
    if (!existing) {
      setShowBanner(true);
    } else {
      setPreferences(existing.categories);
    }

    // Listen for external requests to reopen preferences (e.g. from footer)
    const handleOpenModal = () => {
      const current = getStoredConsent();
      if (current) {
        setPreferences(current.categories);
      }
      setShowCustomizeModal(true);
    };

    window.addEventListener(OPEN_COOKIE_PREFERENCES_EVENT, handleOpenModal);

    // Sync state when consent changes elsewhere
    const unsubscribe = onConsentChange((updated) => {
      if (updated) {
        setPreferences(updated.categories);
        setShowBanner(false);
      } else {
        setShowBanner(true);
      }
    });

    return () => {
      window.removeEventListener(OPEN_COOKIE_PREFERENCES_EVENT, handleOpenModal);
      unsubscribe();
    };
  }, []);

  if (!mounted) {
    return null;
  }

  const handleAcceptAll = () => {
    acceptAllCookies();
    setShowBanner(false);
    setShowCustomizeModal(false);
  };

  const handleRejectNonEssential = () => {
    rejectNonEssentialCookies();
    setShowBanner(false);
    setShowCustomizeModal(false);
  };

  const handleSavePreferences = () => {
    saveConsent(preferences, 'customized');
    setShowBanner(false);
    setShowCustomizeModal(false);
  };

  return (
    <>
      {/* 1. Floating Banner (Visible until affirmative choice is made) */}
      {showBanner && !showCustomizeModal && (
        <section
          role="region"
          aria-label="Cookie consent banner"
          className="fixed bottom-0 inset-x-0 z-50 p-4 sm:p-6 bg-surface/95 backdrop-blur-md border-t border-border shadow-2xl transition-all animate-in fade-in slide-in-from-bottom duration-300"
        >
          <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
            <div className="space-y-1.5 max-w-3xl">
              <div className="flex items-center gap-2 text-ink font-bold text-sm sm:text-base">
                <Cookie size={18} className="text-brand shrink-0" />
                <span>We respect your personal privacy &amp; local processing rights</span>
              </div>
              <p className="text-xs sm:text-sm text-muted leading-relaxed">
                DocuNexa processes your PDF documents 100% inside your local device RAM. We use strictly essential cookies for secure sessions. We also offer optional first-party analytics and non-intrusive advertising (Monetag) to support free platform operations. In compliance with international standards, non-essential tracking is <strong>blocked by default</strong> until you opt in.
              </p>
              <div className="flex items-center gap-3 pt-1 text-xs">
                <Link
                  href="/cookie-policy"
                  className="text-brand hover:underline font-medium"
                >
                  Read Cookie Policy
                </Link>
                <span>•</span>
                <Link
                  href="/privacy-policy"
                  className="text-brand hover:underline font-medium"
                >
                  Privacy Policy
                </Link>
              </div>
            </div>

            {/* Equal Prominence Action Buttons (Zero Dark Patterns) */}
            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5 w-full md:w-auto shrink-0">
              <button
                type="button"
                onClick={handleRejectNonEssential}
                className="flex-1 sm:flex-none px-4 py-2.5 rounded-lg border border-border hover:bg-paper text-xs sm:text-sm font-semibold text-ink transition-colors focus:outline-none focus:ring-2 focus:ring-brand focus:ring-offset-2"
              >
                Reject Non-Essential
              </button>
              <button
                type="button"
                onClick={() => setShowCustomizeModal(true)}
                className="flex-1 sm:flex-none px-4 py-2.5 rounded-lg border border-border hover:bg-paper text-xs sm:text-sm font-medium text-ink transition-colors flex items-center justify-center gap-1.5 focus:outline-none focus:ring-2 focus:ring-brand focus:ring-offset-2"
              >
                <SlidersHorizontal size={14} />
                <span>Customize</span>
              </button>
              <button
                type="button"
                onClick={handleAcceptAll}
                className="w-full sm:w-auto px-5 py-2.5 rounded-lg bg-brand hover:bg-brand/90 text-brand-fg text-xs sm:text-sm font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-brand focus:ring-offset-2 shadow-sm"
              >
                Accept All
              </button>
            </div>
          </div>
        </section>
      )}

      {/* 2. Granular Preferences Modal (Accessible via Customize or Footer Link) */}
      {showCustomizeModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cookie-preferences-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200"
        >
          <div
            ref={modalRef}
            className="w-full max-w-2xl bg-surface border border-border rounded-xl shadow-2xl p-6 sm:p-8 space-y-6 max-h-[90vh] overflow-y-auto text-ink animate-in zoom-in-95 duration-200"
          >
            <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <ShieldCheck size={20} className="text-brand shrink-0" />
                  <h2
                    id="cookie-preferences-title"
                    className="text-lg sm:text-xl font-bold tracking-tight text-ink"
                  >
                    Cookie &amp; Tracking Preferences
                  </h2>
                </div>
                <p className="text-xs sm:text-sm text-muted">
                  Customize which cookies and scripts are allowed to execute in your browser. Essential cookies remain active to provide core platform security.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCustomizeModal(false)}
                aria-label="Close preferences modal"
                className="p-1.5 rounded-md hover:bg-paper text-muted hover:text-ink transition-colors focus:outline-none focus:ring-2 focus:ring-brand"
              >
                <X size={18} />
              </button>
            </div>

            {/* Categories List */}
            <div className="space-y-4">
              {/* Category 1: Strictly Necessary */}
              <div className="p-4 rounded-lg bg-paper border border-border space-y-2">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2.5">
                    <Lock size={16} className="text-emerald-500 shrink-0" />
                    <div>
                      <span className="font-bold text-xs sm:text-sm text-ink">Strictly Necessary Cookies</span>
                      <span className="ml-2 text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-semibold">
                        Always Active
                      </span>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={true}
                    disabled={true}
                    aria-label="Strictly necessary cookies (always active)"
                    className="w-4 h-4 rounded text-brand cursor-not-allowed opacity-70"
                  />
                </div>
                <p className="text-xs text-muted leading-relaxed">
                  Required for user authentication (Supabase JWT), CSRF defense, secure session headers, and cloud edge routing. These cookies store zero document data and cannot be turned off.
                </p>
              </div>

              {/* Category 2: First-Party Analytics */}
              <div className="p-4 rounded-lg bg-surface border border-border space-y-2">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2.5">
                    <BarChart2 size={16} className="text-sky-500 shrink-0" />
                    <label
                      htmlFor="analytics-toggle"
                      className="font-bold text-xs sm:text-sm text-ink cursor-pointer"
                    >
                      First-Party Anonymous Analytics
                    </label>
                  </div>
                  <input
                    id="analytics-toggle"
                    type="checkbox"
                    checked={preferences.analytics}
                    onChange={(e) =>
                      setPreferences((prev) => ({ ...prev, analytics: e.target.checked }))
                    }
                    className="w-4 h-4 rounded border-border text-brand focus:ring-brand cursor-pointer"
                  />
                </div>
                <p className="text-xs text-muted leading-relaxed">
                  Measures page view volumes and tool popularity using daily-rotated salted visitor hashes. Does not store raw IP addresses or track users across external websites.
                </p>
              </div>

              {/* Category 3: Third-Party Advertising */}
              <div className="p-4 rounded-lg bg-surface border border-border space-y-2">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2.5">
                    <Megaphone size={16} className="text-amber-500 shrink-0" />
                    <label
                      htmlFor="advertising-toggle"
                      className="font-bold text-xs sm:text-sm text-ink cursor-pointer"
                    >
                      Third-Party Advertising (Monetag)
                    </label>
                  </div>
                  <input
                    id="advertising-toggle"
                    type="checkbox"
                    checked={preferences.advertising}
                    onChange={(e) =>
                      setPreferences((prev) => ({ ...prev, advertising: e.target.checked }))
                    }
                    className="w-4 h-4 rounded border-border text-brand focus:ring-brand cursor-pointer"
                  />
                </div>
                <p className="text-xs text-muted leading-relaxed">
                  Enables third-party banner and popunder ad scripts from Monetag to support free serverless infrastructure. Upgrading to any Ad-Free plan completely suppresses advertising regardless of this setting.
                </p>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-border">
              <button
                type="button"
                onClick={handleRejectNonEssential}
                className="w-full sm:w-auto px-4 py-2.5 rounded-lg border border-border hover:bg-paper text-xs sm:text-sm font-semibold text-ink transition-colors focus:outline-none focus:ring-2 focus:ring-brand"
              >
                Reject All Non-Essential
              </button>
              <div className="flex items-center gap-2.5 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={handleSavePreferences}
                  className="flex-1 sm:flex-none px-4 py-2.5 rounded-lg bg-paper hover:bg-border text-xs sm:text-sm font-semibold text-ink border border-border transition-colors focus:outline-none focus:ring-2 focus:ring-brand"
                >
                  Save My Preferences
                </button>
                <button
                  type="button"
                  onClick={handleAcceptAll}
                  className="flex-1 sm:flex-none px-5 py-2.5 rounded-lg bg-brand hover:bg-brand/90 text-brand-fg text-xs sm:text-sm font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-brand"
                >
                  Accept All
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
