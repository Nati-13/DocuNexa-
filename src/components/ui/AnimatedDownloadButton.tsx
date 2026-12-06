'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Download, LoaderCircle } from 'lucide-react';

interface AnimatedDownloadButtonProps {
  onDownload: () => void | Promise<void>;
  label?: string;
  successLabel?: string;
  className?: string;
  compact?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
}

const MINIMUM_FEEDBACK_DURATION_MS = 480;
const SUCCESS_DISPLAY_DURATION_MS = 1500;

export function AnimatedDownloadButton({
  onDownload,
  label = 'Download',
  successLabel = 'Started',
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

  const handleClick = async () => {
    if (disabled || inFlightRef.current) return;

    inFlightRef.current = true;
    setHasError(false);
    setIsActive(true);
    const startedAt = Date.now();

    try {
      await onDownload();
    } catch (error) {
      // Keep the accessible retry state while preserving the underlying failure
      // in browser diagnostics for reliable production troubleshooting.
      console.error('Download action failed:', error);
      setIsActive(false);
      setHasError(true);
      inFlightRef.current = false;
      return;
    }

    // A completed handler means the browser download was requested, not that
    // the browser has confirmed that the file was saved.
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

  const visualState = hasError ? 'error' : isActive ? 'loading' : hasSucceeded ? 'success' : 'idle';
  const visualLabel = hasError ? 'Try again' : isActive ? 'Starting…' : hasSucceeded ? successLabel : label;
  const statusMessage = hasError
    ? 'Download failed. Please try again.'
    : isActive
      ? 'Starting download.'
      : hasSucceeded
        ? 'Download started.'
        : '';
  const buttonClasses = [
    'dnx-download-button',
    compact ? 'dnx-download-button--compact' : '',
    'is-' + visualState,
    disabled ? 'is-disabled' : '',
    className,
  ].filter(Boolean).join(' ');

  return (
    <button
      type="button"
      className={buttonClasses}
      disabled={disabled || isActive || hasSucceeded}
      aria-label={ariaLabel || label}
      aria-busy={isActive}
      onClick={() => void handleClick()}
    >
      <span className="dnx-download-button__icon-wrap" aria-hidden="true">
        {hasError ? (
          <AlertCircle className="dnx-download-button__icon dnx-download-button__icon--pop" />
        ) : isActive ? (
          <LoaderCircle className="dnx-download-button__icon dnx-download-button__icon--spin" />
        ) : hasSucceeded ? (
          <Check className="dnx-download-button__icon dnx-download-button__icon--pop" />
        ) : (
          <Download className="dnx-download-button__icon" />
        )}
      </span>
      <span className="dnx-download-button__label" key={visualState}>
        {visualLabel}
      </span>
      <span className="dnx-download-button__status" role="status" aria-live="polite">
        {statusMessage}
      </span>
    </button>
  );
}
