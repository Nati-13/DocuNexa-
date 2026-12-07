'use client';

import { useEffect } from 'react';

type ClientErrorCode =
  | 'UNHANDLED_WINDOW_ERROR'
  | 'UNHANDLED_PROMISE_REJECTION';

export function ClientErrorReporter() {
  useEffect(() => {
    let reportsInThisPage = 0;

    const report = (code: ClientErrorCode) => {
      if (reportsInThisPage >= 8) return;
      reportsInThisPage += 1;

      // Do not transmit error.message, stack traces, form values, or document content.
      void fetch('/api/monitoring/client-error', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        keepalive: true,
        body: JSON.stringify({
          code,
          path: window.location.pathname,
        }),
      }).catch(() => {
        // Error reporting is best-effort and must not cascade into another UI error.
      });
    };

    const onWindowError = () => report('UNHANDLED_WINDOW_ERROR');
    const onUnhandledRejection = () => report('UNHANDLED_PROMISE_REJECTION');

    window.addEventListener('error', onWindowError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);

    return () => {
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
    };
  }, []);

  return null;
}
