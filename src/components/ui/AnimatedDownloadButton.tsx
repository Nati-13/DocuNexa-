/*
 * From Uiverse.io by nazar-gavrylyk - https://uiverse.io/nazar-gavrylyk/evil-dragon-24
 * MIT License, Copyright (c) nazar-gavrylyk (Nazar)
 */
'use client';

import React, { useEffect, useRef, useState } from 'react';

interface AnimatedDownloadButtonProps {
  onDownload: () => void | Promise<void>;
  label?: string;
  successLabel?: string;
  className?: string;
  compact?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
}

export function AnimatedDownloadButton({
  onDownload,
  label = 'Download',
  successLabel = 'Open',
  className = '',
  compact = false,
  disabled = false,
  ariaLabel,
}: AnimatedDownloadButtonProps) {
  const [isDownloaded, setIsDownloaded] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (resetTimer.current) clearTimeout(resetTimer.current);
  }, []);

  const handleChange = async (checked: boolean) => {
    if (!checked || disabled || isDownloaded) return;

    setIsDownloaded(true);
    try {
      await onDownload();
    } catch {
      setIsDownloaded(false);
      return;
    }

    if (resetTimer.current) clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => setIsDownloaded(false), 4100);
  };

  return (
    <label
      className={`dnx-download-switch ${compact ? 'dnx-download-switch--compact' : ''} ${isDownloaded ? 'is-downloading' : ''} ${disabled ? 'is-disabled' : ''} ${className}`}
    >
      <input
        type="checkbox"
        role="switch"
        className="dnx-download-switch__input"
        checked={isDownloaded}
        disabled={disabled || isDownloaded}
        aria-label={ariaLabel || label}
        aria-checked={isDownloaded}
        onChange={(event) => void handleChange(event.target.checked)}
      />
      <span className="dnx-download-switch__circle" aria-hidden="true">
        <svg className="dnx-download-switch__icon" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
          <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M12 19V5m0 14-4-4m4 4 4-4" />
        </svg>
        <span className="dnx-download-switch__square" />
      </span>
      <span className="dnx-download-switch__title">{label}</span>
      <span className="dnx-download-switch__title dnx-download-switch__title--success">{successLabel}</span>
    </label>
  );
}
