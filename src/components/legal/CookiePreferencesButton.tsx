'use client';

import React from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { openCookiePreferencesModal } from './CookieConsentBanner';

interface CookiePreferencesButtonProps {
  className?: string;
  variant?: 'link' | 'button';
}

export function CookiePreferencesButton({
  className = '',
  variant = 'link',
}: CookiePreferencesButtonProps) {
  const handleClick = (e: React.MouseEvent) => {
    e.preventDefault();
    openCookiePreferencesModal();
  };

  if (variant === 'button') {
    return (
      <button
        type="button"
        onClick={handleClick}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border bg-surface hover:bg-paper text-xs text-ink font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-brand ${className}`}
      >
        <SlidersHorizontal size={13} />
        <span>Cookie Preferences</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      className={`hover:text-ink transition-colors cursor-pointer text-left focus:outline-none focus:underline ${className}`}
    >
      Cookie Preferences
    </button>
  );
}
