/**
 * DocuNexa — Cookie Consent & Pre-Consent Tracking Protection Subsystem
 *
 * Implements privacy-first, default-deny consent storage and category evaluation.
 * In compliance with international standards (GDPR Art. 6/7, ePrivacy Directive),
 * non-essential cookies and tracking scripts (analytics, advertising) are STRICTLY
 * BLOCKED until the user grants affirmative consent.
 *
 * Essential storage key: `docunexa_cookie_consent_v1`
 * Applicable Legal Policy Version: `2026.11`
 */

export type CookieCategory = 'necessary' | 'analytics' | 'advertising';

export interface CookiePreferences {
  necessary: true; // Always true; essential for authentication & security
  analytics: boolean; // Default false (opt-in required)
  advertising: boolean; // Default false (opt-in required for Monetag)
}

export type ConsentStatus = 'all' | 'rejected' | 'customized';

export interface StoredConsent {
  version: string;
  policyVersion: string;
  timestamp: string;
  categories: CookiePreferences;
  status: ConsentStatus;
}

export const CONSENT_STORAGE_KEY = 'docunexa_cookie_consent_v1';
export const SERVER_CONSENT_COOKIE_NAME = 'docunexa_consent';
export const CURRENT_CONSENT_VERSION = '1.0';
export const CURRENT_LEGAL_POLICY_VERSION = '2026.11';
export const DOCUNEXA_CONSENT_CHANGE_EVENT = 'docunexa:consent_change';

/**
 * Returns a server-readable JSON token of currently granted consent categories.
 */
export function getClientConsentToken(): string | null {
  const stored = getStoredConsent();
  if (!stored) return null;
  return JSON.stringify(stored.categories);
}

let clientConsentSyncQueue: Promise<void> = Promise.resolve();
let lastClientConsentSeqMs = 0;
let latestQueuedClientSeqMs = 0;

/**
 * Serializes browser consent synchronization calls in strict preference order
 * so rapid consecutive updates receive and revoke prior HttpOnly tokens safely.
 */
export function syncVerifiedConsentWithServer(
  categories: CookiePreferences,
  action: 'save' | 'withdraw' = 'save'
): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  const seqMs = Math.max(Date.now(), lastClientConsentSeqMs + 1);
  lastClientConsentSeqMs = seqMs;
  latestQueuedClientSeqMs = seqMs;

  const task = async () => {
    // Drop superseded queued save requests before issuing network call
    if (action === 'save' && seqMs < latestQueuedClientSeqMs) {
      return;
    }
    try {
      if (typeof fetch === 'function') {
        await fetch('/api/consent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ categories, action, clientUpdatedAt: seqMs }),
          credentials: 'same-origin',
        });
      }
    } catch {
      // Non-fatal if offline or test environment
    }
  };

  clientConsentSyncQueue = clientConsentSyncQueue.then(task, task);
  return clientConsentSyncQueue;
}

/**
 * Synchronizes client-side consent preferences to a server-readable HTTP cookie.
 */
function syncServerConsentCookie(categories: CookiePreferences | null): void {
  if (typeof document === 'undefined') return;
  try {
    if (categories) {
      const value = encodeURIComponent(JSON.stringify(categories));
      document.cookie = `${SERVER_CONSENT_COOKIE_NAME}=${value}; path=/; max-age=31536000; SameSite=Lax`;
    } else {
      document.cookie = `${SERVER_CONSENT_COOKIE_NAME}=; path=/; max-age=0; SameSite=Lax`;
    }
  } catch {
    // Non-fatal if cookies restricted
  }
}

/**
 * Default preferences: Default-Deny for all non-essential categories.
 */
export const DEFAULT_PREFERENCES: CookiePreferences = {
  necessary: true,
  analytics: false,
  advertising: false,
};

/**
 * Reads stored consent from localStorage.
 * Returns null if no affirmative choice has been recorded yet.
 */
export function getStoredConsent(): StoredConsent | null {
  if (typeof window === 'undefined') {
    return null;
  }

  try {
    const raw = localStorage.getItem(CONSENT_STORAGE_KEY);
    if (!raw) {
      return null;
    }

    const parsed: StoredConsent = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.categories) {
      return null;
    }

    // Ensure necessary is always true
    parsed.categories.necessary = true;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Saves consent preferences to localStorage and broadcasts the change event.
 */
export function saveConsent(
  preferences: Partial<CookiePreferences>,
  status: ConsentStatus
): StoredConsent {
  const categories: CookiePreferences = {
    necessary: true,
    analytics: Boolean(preferences.analytics),
    advertising: Boolean(preferences.advertising),
  };

  const consentRecord: StoredConsent = {
    version: CURRENT_CONSENT_VERSION,
    policyVersion: CURRENT_LEGAL_POLICY_VERSION,
    timestamp: new Date().toISOString(),
    categories,
    status,
  };

  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(consentRecord));
      syncServerConsentCookie(categories);
      syncVerifiedConsentWithServer(categories, 'save').catch(() => {});
      window.dispatchEvent(
        new CustomEvent(DOCUNEXA_CONSENT_CHANGE_EVENT, { detail: consentRecord })
      );
    } catch {
      // LocalStorage quota or access denied; fail safe
    }
  }

  return consentRecord;
}

/**
 * Convenience helper to grant consent to all categories.
 */
export function acceptAllCookies(): StoredConsent {
  return saveConsent(
    {
      necessary: true,
      analytics: true,
      advertising: true,
    },
    'all'
  );
}

/**
 * Convenience helper to reject all non-essential categories.
 */
export function rejectNonEssentialCookies(): StoredConsent {
  return saveConsent(
    {
      necessary: true,
      analytics: false,
      advertising: false,
    },
    'rejected'
  );
}

/**
 * Withdraws consent completely (clears stored preferences and resets to default-deny).
 */
export function withdrawConsent(): void {
  if (typeof window !== 'undefined') {
    try {
      localStorage.removeItem(CONSENT_STORAGE_KEY);
      syncServerConsentCookie(null);
      syncVerifiedConsentWithServer(DEFAULT_PREFERENCES, 'withdraw').catch(() => {});
      window.dispatchEvent(
        new CustomEvent(DOCUNEXA_CONSENT_CHANGE_EVENT, { detail: null })
      );
    } catch {
      // Ignore
    }
  }
}

/**
 * Checks whether the user has affirmatively granted consent for a specific category.
 * Defaults to false (Default-Deny) if no consent has been given.
 */
export function hasConsentFor(category: CookieCategory): boolean {
  if (category === 'necessary') {
    return true;
  }

  const stored = getStoredConsent();
  if (!stored) {
    return false; // Default-Deny
  }

  return Boolean(stored.categories[category]);
}

/**
 * Subscribes to consent change events with cross-tab synchronization.
 * Listens to both window custom events (intra-tab) and window 'storage' events (cross-tab).
 * Returns an unsubscribe cleanup function.
 */
export function onConsentChange(
  callback: (consent: StoredConsent | null) => void
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  // 1. Intra-tab listener (CustomEvent)
  const handleCustomEvent = (e: Event) => {
    const customEvent = e as CustomEvent<StoredConsent | null>;
    callback(customEvent.detail ?? null);
  };

  // 2. Cross-tab listener (StorageEvent)
  const handleStorageEvent = (e: StorageEvent) => {
    if (e.key === CONSENT_STORAGE_KEY) {
      if (!e.newValue) {
        callback(null);
      } else {
        try {
          const parsed: StoredConsent = JSON.parse(e.newValue);
          if (parsed && typeof parsed === 'object' && parsed.categories) {
            parsed.categories.necessary = true;
            callback(parsed);
          } else {
            callback(null);
          }
        } catch {
          callback(null);
        }
      }
    }
  };

  window.addEventListener(DOCUNEXA_CONSENT_CHANGE_EVENT, handleCustomEvent);
  window.addEventListener('storage', handleStorageEvent);

  return () => {
    window.removeEventListener(DOCUNEXA_CONSENT_CHANGE_EVENT, handleCustomEvent);
    window.removeEventListener('storage', handleStorageEvent);
  };
}
