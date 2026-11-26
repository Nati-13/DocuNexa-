'use client';

import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export interface UseAccessibleDialogOptions {
  /** Whether the dialog/drawer/popover is currently open. */
  isOpen: boolean;
  /** Callback invoked when the user presses Escape (unless disabled). */
  onClose?: () => void;
  /** Disable Escape key dismissal (e.g. during non-cancellable processing). */
  disableEscapeClose?: boolean;
  /** Optional ref to focus when the dialog opens. Defaults to first focusable element or container. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Lock document body scrolling while open (default: true). */
  lockScroll?: boolean;
  /** Suspend key handling (e.g., while a nested child dialog is open) without losing parent focus-return target. */
  isSuspended?: boolean;
}

/**
 * Accessible dialog/modal/drawer behavior hook:
 * - Captures the previously focused trigger element and restores focus on close.
 * - Moves focus inside the container on open.
 * - Traps Tab / Shift+Tab navigation inside the container.
 * - Handles Escape key dismissal cleanly.
 */
export function useAccessibleDialog<T extends HTMLElement = HTMLDivElement>(
  options: UseAccessibleDialogOptions
): RefObject<T | null> {
  const {
    isOpen,
    onClose,
    disableEscapeClose = false,
    initialFocusRef,
    lockScroll = true,
    isSuspended = false,
  } = options;

  const containerRef = useRef<T | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const isSuspendedRef = useRef(isSuspended);
  isSuspendedRef.current = isSuspended;
  const disableEscapeCloseRef = useRef(disableEscapeClose);
  disableEscapeCloseRef.current = disableEscapeClose;

  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') {
      return;
    }

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const previousOverflow = lockScroll ? document.body.style.overflow : '';
    if (lockScroll) {
      document.body.style.overflow = 'hidden';
    }

    const focusTimer = window.requestAnimationFrame(() => {
      if (isSuspendedRef.current) return;
      const container = containerRef.current;
      if (!container) return;

      const preferred = initialFocusRef?.current;
      if (preferred && container.contains(preferred)) {
        preferred.focus();
        return;
      }

      const focusables = getFocusableElements(container);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        if (!container.hasAttribute('tabindex')) {
          container.setAttribute('tabindex', '-1');
        }
        container.focus();
      }
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (isSuspendedRef.current) return;
      const container = containerRef.current;
      if (!container) return;

      if (event.key === 'Escape' && !disableEscapeCloseRef.current && onCloseRef.current) {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (event.key !== 'Tab') {
        return;
      }

      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;

      if (event.shiftKey) {
        if (active === first || !container.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !container.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.cancelAnimationFrame(focusTimer);
      document.removeEventListener('keydown', handleKeyDown, true);
      if (lockScroll) {
        document.body.style.overflow = previousOverflow;
      }
      const prev = previousFocusRef.current;
      if (prev && typeof prev.focus === 'function' && document.contains(prev)) {
        prev.focus();
      }
    };
  }, [isOpen, initialFocusRef, lockScroll]);

  return containerRef;
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const nodes = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return nodes.filter((el) => {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') {
      return false;
    }
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  });
}
