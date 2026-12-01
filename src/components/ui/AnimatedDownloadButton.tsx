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

const MINIMUM_FEEDBACK_DURATION_MS = 3500;
const SUCCESS_DISPLAY_DURATION_MS = 4100;

export function AnimatedDownloadButton({
  onDownload,
  label = 'Download',
  successLabel = 'Open',
  className = '',
  compact = false,
  disabled = false,
  ariaLabel,
}: AnimatedDownloadButtonProps) {
  const [isActive, setIsActive] = useState(false);
  const [hasSucceeded, setHasSucceeded] = useState(false);
  const [hasError, setHasError] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef(false);

  useEffect(() => () => {
    if (resetTimer.current) clearTimeout(resetTimer.current);
  }, []);

  const handleChange = async (checked: boolean) => {
    if (!checked || disabled || inFlightRef.current || isActive || hasSucceeded) return;

    inFlightRef.current = true;
    setHasError(false);
    setIsActive(true);
    const startedAt = Date.now();

    try {
      await onDownload();
    } catch {
      setIsActive(false);
      setHasError(true);
      inFlightRef.current = false;
      return;
    }

    // Keep the Uiverse animation's minimum duration, but never expose "Open"
    // until the actual download handler has completed successfully.
    const remainingFeedbackTime = Math.max(
      0,
      MINIMUM_FEEDBACK_DURATION_MS - (Date.now() - startedAt),
    );

    if (resetTimer.current) clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => {
      setIsActive(false);
      setHasSucceeded(true);
      resetTimer.current = setTimeout(() => {
        setHasSucceeded(false);
        inFlightRef.current = false;
        resetTimer.current = null;
      }, SUCCESS_DISPLAY_DURATION_MS);
    }, remainingFeedbackTime);
  };

  const isChecked = isActive || hasSucceeded;

  return (
    <label
      className={`dnx-download-switch ${compact ? 'dnx-download-switch--compact' : ''} ${isActive ? 'is-downloading' : ''} ${hasSucceeded ? 'is-success' : ''} ${hasError ? 'has-error' : ''} ${disabled ? 'is-disabled' : ''} ${className}`}
    >
      <input
        type="checkbox"
        role="switch"
        className="dnx-download-switch__input"
        checked={isChecked}
        disabled={disabled || isChecked}
        aria-label={ariaLabel || label}
        aria-checked={isChecked}
        aria-busy={isActive}
        onChange={(event) => void handleChange(event.target.checked)}
      />
      <span className="dnx-download-switch__circle" aria-hidden="true">
        <svg className="dnx-download-switch__icon" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
          <path stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M12 19V5m0 14-4-4m4 4 4-4" />
        </svg>
        <span className="dnx-download-switch__square" />
      </span>
      <span className="dnx-download-switch__title">{hasError ? 'Try again' : label}</span>
      <span className="dnx-download-switch__title dnx-download-switch__title--success">{successLabel}</span>
      <span className="dnx-download-switch__status" role="status" aria-live="polite">
        {hasError ? 'Download failed. Please try again.' : isActive ? 'Download in progress.' : hasSucceeded ? 'Download started successfully.' : ''}
      </span>
    </label>
  );
}
