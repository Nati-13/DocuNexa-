 /**
 * DocuNexa — Telegram Support Bot & NVIDIA AI PDF Specialist Engine
 * Features:
 * - Customer <-> Owner <-> Customer Bidirectional Support Routing
 * - NVIDIA-Powered AI PDF Specialist (@docunexa_bot)
 * - Visual Branded Welcome Experience via sendPhoto
 * - Structured Multi-Category Support Ticket Wizard
 * - Isolated Conversation Memory & Sliding-Window Rate Limiting
 * - Fail-Closed Webhook Verification & Deduplication
 */

import crypto from 'crypto';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import {
  extractSupabaseProjectRef,
  PRODUCTION_SUPABASE_PROJECT_REF,
  STAGING_SUPABASE_PROJECT_REF,
} from '@/lib/supabase/envGuard';
import type { Database } from '@/lib/supabase/types';
import {
  TELEGRAM_BOT_USERNAME,
  TELEGRAM_BOT_HANDLE,
  TELEGRAM_BOT_URL,
  TELEGRAM_BOT_COMMANDS,
  TELEGRAM_WELCOME_MESSAGE,
  DOCUNEXA_SITE_URL,
  DOCUNEXA_MINI_APP_URL,
  DOCUNEXA_WELCOME_IMAGE_URL,
  getActiveSiteUrl,
  getActiveMiniAppUrl,
  getActiveWelcomeImageUrl,
  getActiveTelegramBotUsername,
  getActiveTelegramBotHandle,
  getActiveTelegramBotUrl,
  stripTelegramCommandSuffix,
  getTelegramFaqTopics,
  getMainNavigationKeyboard,
  getComplaintCategoryKeyboard,
  TELEGRAM_FAQ_TOPICS,
  getTelegramReplyForText,
  type TelegramBotStatus,
} from './constants';
import {
  checkUserRateLimit,
  clearUserMemory,
  startComplaintFlow,
  getActiveFlow,
  updateActiveFlow,
  clearActiveFlow,
} from './memory';
import { askDocuNexaAiSpecialist } from './ai';
import { PRIVACY_DISCLOSURE, getPrivacyDisclosure } from './knowledge';
import {
  enqueueTelegramOutboxMessage,
  processTelegramOutboxBatch,
  type EnqueueTelegramOutboxParams,
  type EnqueueTelegramOutboxResult,
  type ProcessOutboxOptions,
  type OutboxProcessSummary,
} from './outbox';

export {
  enqueueTelegramOutboxMessage,
  processTelegramOutboxBatch,
};
export type {
  EnqueueTelegramOutboxParams,
  EnqueueTelegramOutboxResult,
  ProcessOutboxOptions,
  OutboxProcessSummary,
};

export {
  TELEGRAM_BOT_USERNAME,
  TELEGRAM_BOT_HANDLE,
  TELEGRAM_BOT_URL,
  TELEGRAM_BOT_COMMANDS,
  TELEGRAM_WELCOME_MESSAGE,
  DOCUNEXA_SITE_URL,
  DOCUNEXA_MINI_APP_URL,
  DOCUNEXA_WELCOME_IMAGE_URL,
  getActiveSiteUrl,
  getActiveMiniAppUrl,
  getActiveWelcomeImageUrl,
  getActiveTelegramBotUsername,
  getActiveTelegramBotHandle,
  getActiveTelegramBotUrl,
  stripTelegramCommandSuffix,
  getTelegramFaqTopics,
  getMainNavigationKeyboard,
  getComplaintCategoryKeyboard,
  TELEGRAM_FAQ_TOPICS,
  getTelegramReplyForText,
};
export type { TelegramBotStatus };

export interface TelegramBotIdentity {
  id: number;
  isBot: boolean;
  username: string;
  firstName: string;
}

export interface VerifyBotIdentityResult {
  ok: boolean;
  identity?: TelegramBotIdentity;
  error?: string;
  errorCode?: number;
}

export interface TelegramEnvironmentMatchResult {
  valid: boolean;
  environment?: 'production' | 'staging';
  projectRef?: string;
  botUsername?: string;
  error?: string;
}

let botVerificationCache: {
  identity: TelegramBotIdentity;
  verifiedAt: number;
  tokenHash: string;
} | null = null;

let mockBotIdentity: TelegramBotIdentity | null = null;

export function setMockTelegramBotIdentity(identity: TelegramBotIdentity | null) {
  mockBotIdentity = identity;
}

export function resetTelegramBotVerificationCache() {
  botVerificationCache = null;
  mockBotIdentity = null;
}

/**
 * Sanitizes Telegram error strings to ensure bot tokens and sensitive values are never logged or persisted.
 */
export function sanitizeTelegramError(errorMsg?: string | null): string {
  if (!errorMsg) return 'Unknown delivery failure';
  return String(errorMsg)
    .replace(/bot\d+:[A-Za-z0-9_-]+/gi, 'bot[REDACTED_TOKEN]')
    .replace(/\b\d+:[A-Za-z0-9_-]{20,}\b/gi, '[REDACTED_BOT_TOKEN]')
    .replace(/DNX-ENROLL-[A-Za-z0-9_-]+/gi, 'DNX-ENROLL-[REDACTED]')
    .slice(0, 500);
}

/**
 * Verifies actual Telegram bot identity through authenticated getMe at runtime.
 * Caches successful verification safely; changes to the token hash automatically invalidate cache.
 */
export async function verifyTelegramBotIdentity(
  token = process.env.TELEGRAM_BOT_TOKEN,
  options?: { forceRefresh?: boolean }
): Promise<VerifyBotIdentityResult> {
  // Test mock injection
  if (mockBotIdentity) {
    return { ok: true, identity: mockBotIdentity };
  }

  const cleanToken = (token || '').trim();
  if (!cleanToken) {
    return {
      ok: false,
      error: 'TELEGRAM_BOT_TOKEN is not configured in server environment.',
    };
  }

  const tokenHash = crypto.createHash('sha256').update(cleanToken).digest('hex');
  const now = Date.now();
  const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

  if (
    !options?.forceRefresh &&
    botVerificationCache &&
    botVerificationCache.tokenHash === tokenHash &&
    now - botVerificationCache.verifiedAt < CACHE_TTL_MS
  ) {
    return { ok: true, identity: botVerificationCache.identity };
  }

  // Fallback for automated test harness when not explicitly mocked:
  // Synthesize identity matching the configured bot username without external network calls
  if (process.env.DOCUNEXA_TEST_ENV === 'true' && !mockBotIdentity) {
    const rawUser = getActiveTelegramBotUsername();
    const identity: TelegramBotIdentity = {
      id: 123456789,
      isBot: true,
      username: rawUser,
      firstName: 'DocuNexa Test Bot',
    };
    return { ok: true, identity };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${cleanToken}/getMe`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      next: { revalidate: 0 },
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok || !data.result) {
      return {
        ok: false,
        error: sanitizeTelegramError(data?.description || `Telegram API getMe returned status ${res.status}`),
        errorCode: data?.error_code || res.status,
      };
    }

    const identity: TelegramBotIdentity = {
      id: data.result.id,
      isBot: Boolean(data.result.is_bot),
      username: String(data.result.username || '').replace(/^@+/, ''),
      firstName: data.result.first_name || '',
    };

    botVerificationCache = {
      identity,
      verifiedAt: now,
      tokenHash,
    };

    return { ok: true, identity };
  } catch (err: any) {
    return {
      ok: false,
      error: sanitizeTelegramError(err?.message || 'Network error querying Telegram getMe.'),
    };
  }
}

/**
 * Cross-environment validation: Matches verified Telegram bot identity to active Supabase project ref.
 * Enforces fail-closed isolation between Staging and Production.
 */
export function assertTelegramEnvironmentMatch(
  verifiedBotUsername: string,
  rawSupabaseUrl?: string
): TelegramEnvironmentMatchResult {
  const url = rawSupabaseUrl || process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const projectRef = extractSupabaseProjectRef(url);

  if (!projectRef) {
    return {
      valid: false,
      error: '[TELEGRAM_ISOLATION_VIOLATION] Cannot determine active Supabase project reference. Database URL is missing or malformed.',
    };
  }

  const cleanUser = String(verifiedBotUsername || '').trim().replace(/^@+/, '').toLowerCase();
  if (!cleanUser) {
    return {
      valid: false,
      error: '[TELEGRAM_ISOLATION_VIOLATION] Verified Telegram bot username is empty or missing.',
    };
  }

  // PRODUCTION DATABASE REF (sztdcptdaxsqbazfbvhh)
  if (projectRef === PRODUCTION_SUPABASE_PROJECT_REF) {
    if (cleanUser !== 'docunexa_bot') {
      return {
        valid: false,
        environment: 'production',
        projectRef,
        botUsername: verifiedBotUsername,
        error: `[TELEGRAM_ISOLATION_VIOLATION] Cross-environment mismatch: Production database (${PRODUCTION_SUPABASE_PROJECT_REF}) cannot dispatch via non-production bot @${verifiedBotUsername}. Expected @docunexa_bot.`,
      };
    }
    return {
      valid: true,
      environment: 'production',
      projectRef,
      botUsername: verifiedBotUsername,
    };
  }

  // STAGING DATABASE REF (geohojaknkovgecxgroa)
  if (projectRef === STAGING_SUPABASE_PROJECT_REF) {
    if (cleanUser === 'docunexa_bot') {
      return {
        valid: false,
        environment: 'staging',
        projectRef,
        botUsername: verifiedBotUsername,
        error: `[TELEGRAM_ISOLATION_VIOLATION] Cross-environment mismatch: Staging database (${STAGING_SUPABASE_PROJECT_REF}) cannot dispatch via PRODUCTION bot @docunexa_bot. Expected staging bot @DocuNexa_Staging_Support_bot.`,
      };
    }
    if (cleanUser !== 'docunexa_staging_support_bot') {
      return {
        valid: false,
        environment: 'staging',
        projectRef,
        botUsername: verifiedBotUsername,
        error: `[TELEGRAM_ISOLATION_VIOLATION] Staging database (${STAGING_SUPABASE_PROJECT_REF}) cannot dispatch via unrecognized bot @${verifiedBotUsername}. Expected @DocuNexa_Staging_Support_bot.`,
      };
    }
    return {
      valid: true,
      environment: 'staging',
      projectRef,
      botUsername: verifiedBotUsername,
    };
  }

  // ANY OTHER UNRECOGNIZED PROJECT REF FAILS CLOSED
  return {
    valid: false,
    projectRef,
    error: `[TELEGRAM_ISOLATION_VIOLATION] Unrecognized Supabase project ref (${projectRef}). Dispatch is prohibited.`,
  };
}

/**
 * Asserts that outbound Telegram dispatch is authorized:
 * 1. Verifies bot identity via authenticated getMe (or cache).
 * 2. Asserts strict pairing between verified bot identity and active Supabase project reference.
 * 3. Returns fail-closed on any mismatch, missing ref, or unconfigured token.
 */
export async function assertTelegramDispatchAuthorized(): Promise<{
  ok: boolean;
  error?: string;
  environment?: 'production' | 'staging';
  projectRef?: string;
  botUsername?: string;
}> {
  const botIdentityRes = await verifyTelegramBotIdentity();
  if (!botIdentityRes.ok || !botIdentityRes.identity) {
    const error = sanitizeTelegramError(
      botIdentityRes.error || 'Failed to verify Telegram bot identity before dispatch.'
    );
    return { ok: false, error };
  }

  const envMatch = assertTelegramEnvironmentMatch(botIdentityRes.identity.username);
  if (!envMatch.valid) {
    const error = sanitizeTelegramError(
      envMatch.error || 'Telegram environment mismatch prohibited dispatch.'
    );
    return { ok: false, error };
  }

  return {
    ok: true,
    environment: envMatch.environment,
    projectRef: envMatch.projectRef,
    botUsername: envMatch.botUsername,
  };
}

export interface TelegramMappingData {
  customer_chat_id: string | number;
  customer_message_id?: number;
  customer_name?: string;
  customer_user_id?: string | number;
  ticket_ref: string;
}

export interface TelegramTicketRecord {
  id?: string;
  ticketRef: string;
  updateId?: string;
  customerChatId: string | number;
  customerMessageId?: number;
  customerUserId?: string | number;
  customerName: string;
  customerUsername?: string;
  messageText: string;
  category?: string;
  ticketStatus?: 'open' | 'in_progress' | 'resolved' | 'closed';
  hasMedia?: boolean;
  mediaType?: string;
  deliveryStatus: 'pending' | 'delivered' | 'failed' | 'resolved';
  ownerChatId?: string;
  ownerMessageId?: string;
  deliveryAttempts: number;
  lastError?: string | null;
  customerAcknowledged?: boolean;
  metadata?: Record<string, any>;
  createdAt: string;
  updatedAt: string;
  deliveredAt?: string | null;
  resolvedAt?: string | null;
}

export interface SaveTelegramTicketResult {
  success: boolean;
  id?: string;
  ticketRef?: string;
  ticket?: TelegramTicketRecord;
  deduplicated?: boolean;
  enhancementColumnsPersisted?: boolean;
  error?: string;
  canonicalTicketId?: string;
}

export interface UpdateTelegramTicketResult {
  success: boolean;
  ticket?: TelegramTicketRecord;
  enhancementColumnsPersisted?: boolean;
  resolvedAt?: string | null;
  error?: string;
}

// Optional columns added in 20261110000000_telegram_ai_support_enhancements.sql
const OPTIONAL_ENHANCEMENT_COLUMNS = ['category', 'ticket_status', 'metadata', 'resolved_at'] as const;

// In-memory caches for low-latency serverless deduplication and routing (populated ONLY after DB confirmation)
const localMappingCache = new Map<string, TelegramMappingData>();
const processedUpdatesCache = new Set<string>();
const localTicketsCache = new Map<string, TelegramTicketRecord>();

export interface AuthorizedAdminResult {
  isAuthorized: boolean;
  adminUserId: string | null;
  telegramUserId: number | null;
  isLegacyOwnerFallback: boolean;
}

interface CachedAdminIdentity {
  isAdmin: boolean;
  adminUserId?: string;
  telegramUserId?: number;
  isLegacyOwnerFallback: boolean;
  cachedAt: number;
}

const adminIdentityCache = new Map<string, CachedAdminIdentity>();
const ADMIN_CACHE_TTL_MS = 30_000; // 30 seconds

/**
 * Clears in-process Telegram caches (used in tests to verify database-first recovery after cold starts)
 */
export function clearTelegramLocalCaches(): void {
  localMappingCache.clear();
  processedUpdatesCache.clear();
  localTicketsCache.clear();
  adminIdentityCache.clear();
}

/**
 * Validates that a PostgREST/PostgreSQL error strictly indicates a missing optional enhancement column.
 * Never activates on 23502, 23505, 42501, permission errors, network failures, or missing base columns.
 */
function isConfirmedOptionalColumnSchemaError(error: any): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = String(error.code || '').trim().toUpperCase();
  const message = String(error.message || '');

  if (code !== 'PGRST204' && code !== '42703') {
    return false;
  }

  const pgrstMatch = message.match(/Could not find the '([a-zA-Z0-9_]+)' column\b/i);
  const pgQuotedMatch = message.match(/column "([a-zA-Z0-9_]+)"(?: of relation "[^"]+")? does not exist/i);
  const pgQualifiedMatch = message.match(/column [a-zA-Z0-9_.]+\.([a-zA-Z0-9_]+) does not exist/i);

  const missingCol = (pgrstMatch?.[1] || pgQuotedMatch?.[1] || pgQualifiedMatch?.[1] || '').toLowerCase();
  if (!missingCol) {
    return false;
  }

  return (OPTIONAL_ENHANCEMENT_COLUMNS as readonly string[]).includes(missingCol);
}

/**
 * Returns a copy of a DB record with only the optional enhancement columns stripped.
 */
function stripOptionalEnhancementColumns<T extends Record<string, any>>(record: T): Omit<T, typeof OPTIONAL_ENHANCEMENT_COLUMNS[number]> {
  const stripped: Record<string, any> = { ...record };
  for (const col of OPTIONAL_ENHANCEMENT_COLUMNS) {
    delete stripped[col];
  }
  return stripped as Omit<T, typeof OPTIONAL_ENHANCEMENT_COLUMNS[number]>;
}

/**
 * Maps a persisted Supabase telegram_support_tickets row into TelegramTicketRecord.
 */
function mapDbRowToTelegramTicketRecord(
  data: any,
  options?: { enhancementColumnsPersisted?: boolean }
): TelegramTicketRecord {
  const enhanced = options?.enhancementColumnsPersisted !== false;
  return {
    id: data.id,
    ticketRef: data.ticket_ref,
    updateId: data.update_id || undefined,
    customerChatId: data.customer_chat_id,
    customerMessageId: data.customer_message_id ? Number(data.customer_message_id) : undefined,
    customerUserId: data.customer_user_id || undefined,
    customerName: data.customer_name || 'Customer',
    customerUsername: data.customer_username || undefined,
    messageText: data.message_text || '',
    category: enhanced ? (data.category ?? undefined) : undefined,
    ticketStatus: enhanced ? (data.ticket_status ?? undefined) : undefined,
    hasMedia: Boolean(data.has_media),
    mediaType: data.media_type || undefined,
    deliveryStatus: data.delivery_status || 'pending',
    ownerChatId: data.owner_chat_id || undefined,
    ownerMessageId: data.owner_message_id || undefined,
    deliveryAttempts: data.delivery_attempts || 0,
    lastError: data.last_error || null,
    customerAcknowledged: Boolean(data.customer_acknowledged),
    metadata: enhanced ? (data.metadata ?? undefined) : undefined,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
    deliveredAt: data.delivered_at || null,
    resolvedAt: enhanced ? (data.resolved_at || null) : null,
  };
}

/**
 * Derives a deterministic ticket reference for webhook updates so concurrent or retried
 * deliveries share an identifier alongside the database update_id unique constraint.
 */
function generateTicketRefForUpdate(updateId?: number | string): string {
  if (updateId !== undefined && updateId !== null && String(updateId).trim().length > 0) {
    const clean = String(updateId).trim().replace(/[^a-zA-Z0-9_-]/g, '');
    if (/^\d+$/.test(clean)) {
      return `TG-U${BigInt(clean).toString(36).toUpperCase()}`;
    }
    return `TG-U${clean.toUpperCase()}`;
  }
  return `TG-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

/**
 * Escapes HTML characters for Telegram HTML parse mode
 */
export function escapeHtml(text: string): string {
  if (!text) return '';
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Escapes characters for Telegram Markdown (V1)
 */
export function escapeMarkdown(text: string): string {
  if (!text) return '';
  return text.replace(/[_*[\]()~`>#+\-=|{}.!\\]/g, '\\$&');
}

/**
 * Validates Telegram Mini App initData signature using HMAC-SHA256
 */
export function verifyTelegramInitData(
  initData: string,
  botToken = process.env.TELEGRAM_BOT_TOKEN
): { valid: boolean; user?: any; error?: string } {
  if (!initData || !botToken) {
    return { valid: false, error: 'Missing initData or bot token' };
  }

  try {
    const params = new URLSearchParams(initData);
    const hash = params.get('hash');
    if (!hash) {
      return { valid: false, error: 'No hash found in initData' };
    }

    params.delete('hash');
    const dataCheckString = Array.from(params.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v}`)
      .join('\n');

    const secretKey = crypto
      .createHmac('sha256', 'WebAppData')
      .update(botToken)
      .digest();

    const computedHash = crypto
      .createHmac('sha256', secretKey)
      .update(dataCheckString)
      .digest('hex');

    if (computedHash !== hash) {
      return { valid: false, error: 'Invalid HMAC signature' };
    }

    const userRaw = params.get('user');
    const user = userRaw ? JSON.parse(userRaw) : undefined;
    return { valid: true, user };
  } catch (err: any) {
    return { valid: false, error: err.message || 'Error validating initData' };
  }
}

/**
 * Returns current configuration status of the Telegram bot without exposing secrets
 */
export function getTelegramBotStatus(): TelegramBotStatus {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const ownerChatId = process.env.TELEGRAM_OWNER_CHAT_ID;
  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const activeUsername = getActiveTelegramBotUsername();
  const activeHandle = getActiveTelegramBotHandle();
  const activeUrl = getActiveTelegramBotUrl();

  const isConfigured = Boolean(token && token.trim().length > 10);
  const isOwnerConfigured = Boolean(ownerChatId && ownerChatId.trim().length > 0);
  const isSecretConfigured = Boolean(webhookSecret && webhookSecret.trim().length > 0);

  let message = `Telegram bot username is registered as ${activeHandle}.`;
  if (isConfigured && isOwnerConfigured) {
    message = 'Telegram support bot is securely configured with live token, AI assistant, and owner routing.';
  } else if (isConfigured && !isOwnerConfigured) {
    message = 'Telegram bot token is active, but TELEGRAM_OWNER_CHAT_ID is awaiting configuration.';
  } else {
    message = 'Telegram bot is dormant awaiting server-side TELEGRAM_BOT_TOKEN.';
  }

  return {
    username: activeUsername,
    handle: activeHandle,
    url: activeUrl,
    configured: isConfigured,
    ownerConfigured: isOwnerConfigured,
    webhookSecretConfigured: isSecretConfigured,
    message,
  };
}

/**
 * Resolves whether a given Telegram sender is an authorized administrator.
 * Primary: Looks up active enrollment in `admin_telegram_identities`.
 * Transitional Fallback: Checks legacy `TELEGRAM_OWNER_CHAT_ID` environment variable.
 */
export async function getAuthorizedAdmin(
  senderId: string | number
): Promise<AuthorizedAdminResult> {
  const normalizedSenderId = String(senderId).trim();
  if (!normalizedSenderId) {
    return {
      isAuthorized: false,
      adminUserId: null,
      telegramUserId: null,
      isLegacyOwnerFallback: false,
    };
  }

  const cached = adminIdentityCache.get(normalizedSenderId);
  const now = Date.now();
  if (cached && now - cached.cachedAt < ADMIN_CACHE_TTL_MS) {
    return {
      isAuthorized: cached.isAdmin,
      adminUserId: cached.adminUserId ?? null,
      telegramUserId: cached.telegramUserId ?? null,
      isLegacyOwnerFallback: cached.isLegacyOwnerFallback,
    };
  }

  const numericSenderId = Number(normalizedSenderId);
  if (!Number.isNaN(numericSenderId) && numericSenderId > 0) {
    try {
      const adminClient = createAdminSupabaseClient();
      const { data: identity, error } = await adminClient
        .from('admin_telegram_identities')
        .select('admin_user_id, status, telegram_user_id')
        .eq('telegram_user_id', numericSenderId)
        .eq('status', 'active')
        .maybeSingle();

      if (!error && identity && identity.status === 'active') {
        const result: CachedAdminIdentity = {
          isAdmin: true,
          adminUserId: identity.admin_user_id,
          telegramUserId: Number(identity.telegram_user_id),
          isLegacyOwnerFallback: false,
          cachedAt: now,
        };
        adminIdentityCache.set(normalizedSenderId, result);
        return {
          isAuthorized: true,
          adminUserId: identity.admin_user_id,
          telegramUserId: Number(identity.telegram_user_id),
          isLegacyOwnerFallback: false,
        };
      }
    } catch {
      // Non-fatal, fall through to transitional fallback check
    }
  }

  // Transitional fallback: TELEGRAM_OWNER_CHAT_ID
  const legacyOwnerChatId = process.env.TELEGRAM_OWNER_CHAT_ID?.trim();
  if (legacyOwnerChatId && normalizedSenderId === legacyOwnerChatId) {
    let rootAdminId: string | null = null;
    try {
      const adminClient = createAdminSupabaseClient();
      const { data: rootAdmin } = await adminClient
        .from('admin_users')
        .select('user_id')
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();
      if (rootAdmin) {
        rootAdminId = rootAdmin.user_id;
      }
    } catch {
      // Non-fatal
    }

    const fallbackResult: CachedAdminIdentity = {
      isAdmin: true,
      adminUserId: rootAdminId ?? undefined,
      telegramUserId: Number.isNaN(numericSenderId) ? undefined : numericSenderId,
      isLegacyOwnerFallback: true,
      cachedAt: now,
    };
    adminIdentityCache.set(normalizedSenderId, fallbackResult);
    return {
      isAuthorized: true,
      adminUserId: rootAdminId,
      telegramUserId: Number.isNaN(numericSenderId) ? null : numericSenderId,
      isLegacyOwnerFallback: true,
    };
  }

  const negativeResult: CachedAdminIdentity = {
    isAdmin: false,
    isLegacyOwnerFallback: false,
    cachedAt: now,
  };
  adminIdentityCache.set(normalizedSenderId, negativeResult);
  return {
    isAuthorized: false,
    adminUserId: null,
    telegramUserId: null,
    isLegacyOwnerFallback: false,
  };
}

/**
 * Returns all active enrolled administrators from `admin_telegram_identities`.
 */
export async function getActiveEnrolledAdmins(): Promise<Array<{
  id: string;
  admin_user_id: string;
  telegram_user_id: number;
  telegram_username: string | null;
}>> {
  try {
    const adminClient = createAdminSupabaseClient();
    const { data, error } = await adminClient
      .from('admin_telegram_identities')
      .select('id, admin_user_id, telegram_user_id, telegram_username')
      .eq('status', 'active');

    if (error || !data) {
      return [];
    }
    return data.map((d) => ({
      id: d.id,
      admin_user_id: d.admin_user_id,
      telegram_user_id: Number(d.telegram_user_id),
      telegram_username: d.telegram_username,
    }));
  } catch {
    return [];
  }
}

/**
 * Processes `/enroll <token>` submission from Telegram.
 * Hashes the token with SHA-256 and calls `complete_admin_telegram_enrollment` RPC.
 */
export async function processAdminTelegramEnrollment(
  token: string,
  telegramUserId: number,
  telegramUsername?: string
): Promise<{ success: boolean; message: string; data?: any }> {
  const cleanedToken = token.trim();
  if (!cleanedToken) {
    return {
      success: false,
      message: '⚠️ <b>Enrollment Error:</b> Missing challenge token.\n\nUsage: <code>/enroll DNX-ENROLL-...</code>\n\nGenerate an enrollment challenge from the DocuNexa Admin Web Console.',
    };
  }

  // Cryptographic SHA-256 hash
  const tokenHash = crypto.createHash('sha256').update(cleanedToken).digest('hex');

  try {
    const adminClient = createAdminSupabaseClient();
    const { data, error } = await adminClient.rpc('complete_admin_telegram_enrollment', {
      p_challenge_token_hash: tokenHash,
      p_telegram_user_id: telegramUserId,
      p_telegram_username: telegramUsername || null,
    });

    if (error) {
      return {
        success: false,
        message: `❌ <b>Enrollment Failed:</b> ${escapeHtml(error.message || 'Database error')}`,
      };
    }

    const payload = (typeof data === 'string' ? JSON.parse(data) : data) as {
      success?: boolean;
      error?: string;
      code?: string;
      admin_user_id?: string;
      telegram_user_id?: number;
    } | null;

    if (!payload?.success) {
      let friendlyReason = payload?.error || 'Challenge token invalid or rejected.';
      if (payload?.code === 'CHALLENGE_NOT_FOUND') {
        friendlyReason = 'The enrollment token is invalid or does not exist.';
      } else if (payload?.code === 'CHALLENGE_ALREADY_CLAIMED') {
        friendlyReason = 'This enrollment token has already been claimed or revoked.';
      } else if (payload?.code === 'CHALLENGE_EXPIRED') {
        friendlyReason = 'This enrollment token has expired. Challenge tokens are valid for 15 minutes.';
      } else if (payload?.code === 'ADMIN_ACCOUNT_SUSPENDED') {
        friendlyReason = 'Target administrator account is suspended or invalid.';
      } else if (payload?.code === 'REVOKED_IDENTITY_REQUIRES_REINSTATEMENT') {
        friendlyReason = 'This Telegram identity was revoked. Reinstatement requires explicit administrative un-revocation.';
      } else if (payload?.code === 'TELEGRAM_USER_ALREADY_MAPPED') {
        friendlyReason = 'This Telegram account is already bound to another administrator.';
      }

      return {
        success: false,
        message: `❌ <b>Enrollment Failed:</b> ${escapeHtml(friendlyReason)}`,
      };
    }

    // Bust local cache for immediate effect
    adminIdentityCache.delete(String(telegramUserId));

    return {
      success: true,
      message: `🎉 <b>Administrator Verification Complete!</b>\n\nYour Telegram account (ID: <code>${telegramUserId}</code>) is now cryptographically bound to DocuNexa Administrator: <code>${escapeHtml(payload.admin_user_id || '')}</code>.\n\nYou now have verified staff access to support tickets, direct card replies, and administrative commands.`,
      data: payload,
    };
  } catch (err: any) {
    return {
      success: false,
      message: `❌ <b>Enrollment Error:</b> ${escapeHtml(err?.message || 'Unexpected server error')}`,
    };
  }
}

/**
 * Fetches Telegram webhook status from Telegram's official Bot API (getWebhookInfo)
 */
export async function getTelegramWebhookInfo(): Promise<{
  success: boolean;
  configured: boolean;
  info?: {
    url: string;
    hasCustomCertificate: boolean;
    pendingUpdateCount: number;
    lastErrorDate?: string | null;
    lastErrorMessage?: string | null;
    maxConnections?: number;
  };
  error?: string;
}> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    return {
      success: false,
      configured: false,
      error: 'TELEGRAM_BOT_TOKEN is not configured in server environment.',
    };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/getWebhookInfo`, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      next: { revalidate: 0 },
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      return {
        success: false,
        configured: false,
        error: data.description || `Telegram API returned status ${res.status}`,
      };
    }

    const result = data.result || {};
    return {
      success: true,
      configured: Boolean(result.url && result.url.length > 0),
      info: {
        url: result.url || '',
        hasCustomCertificate: Boolean(result.has_custom_certificate),
        pendingUpdateCount: result.pending_update_count || 0,
        lastErrorDate: result.last_error_date ? new Date(result.last_error_date * 1000).toISOString() : null,
        lastErrorMessage: result.last_error_message || null,
        maxConnections: result.max_connections,
      },
    };
  } catch (err: any) {
    return {
      success: false,
      configured: false,
      error: err.message || 'Network error querying Telegram getWebhookInfo.',
    };
  }
}

/**
 * Registers the live webhook with Telegram Bot API
 */
export async function setTelegramWebhook(
  webhookUrl: string,
  secretToken?: string
): Promise<{ ok: boolean; description?: string }> {
  const auth = await assertTelegramDispatchAuthorized();
  if (!auth.ok) {
    console.error('[tg-dispatch] setTelegramWebhook blocked by environment guard:', auth.error);
    return { ok: false, description: auth.error };
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    return { ok: false, description: 'TELEGRAM_BOT_TOKEN is not configured.' };
  }

  try {
    const body: any = {
      url: webhookUrl,
      drop_pending_updates: false,
    };
    const resolvedSecret = secretToken?.trim() || process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
    if (resolvedSecret && resolvedSecret.length > 0) {
      body.secret_token = resolvedSecret;
    }

    const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({}));
    return {
      ok: Boolean(res.ok && data.ok),
      description: data.description || (res.ok ? 'Webhook registered successfully.' : `HTTP ${res.status}`),
    };
  } catch (err: any) {
    return { ok: false, description: err.message };
  }
}

/**
 * Registers official bot commands with Telegram Bot API via setMyCommands
 */
export async function registerTelegramCommands(): Promise<{ ok: boolean; description?: string }> {
  const auth = await assertTelegramDispatchAuthorized();
  if (!auth.ok) {
    console.error('[tg-dispatch] registerTelegramCommands blocked by environment guard:', auth.error);
    return { ok: false, description: auth.error };
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    return { ok: false, description: 'TELEGRAM_BOT_TOKEN is not configured.' };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/setMyCommands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commands: TELEGRAM_BOT_COMMANDS }),
    });

    const data = await res.json().catch(() => ({}));
    return {
      ok: Boolean(res.ok && data.ok),
      description: data.description || (res.ok ? 'Commands registered successfully.' : `HTTP ${res.status}`),
    };
  } catch (err: any) {
    return { ok: false, description: err.message };
  }
}

/**
 * Configures the Telegram chat menu button
 */
export async function setTelegramChatMenuButton(
  webAppUrl = getActiveMiniAppUrl()
): Promise<{ ok: boolean; description?: string }> {
  const auth = await assertTelegramDispatchAuthorized();
  if (!auth.ok) {
    console.error('[tg-dispatch] setTelegramChatMenuButton blocked by environment guard:', auth.error);
    return { ok: false, description: auth.error };
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    return { ok: false, description: 'TELEGRAM_BOT_TOKEN is not configured.' };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/setChatMenuButton`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        menu_button: {
          type: 'web_app',
          text: 'Open DocuNexa',
          web_app: { url: webAppUrl },
        },
      }),
    });

    const data = await res.json().catch(() => ({}));
    return {
      ok: Boolean(res.ok && data.ok),
      description: data.description || (res.ok ? 'Chat menu button configured successfully.' : `HTTP ${res.status}`),
    };
  } catch (err: any) {
    return { ok: false, description: err.message };
  }
}

/**
 * Sends a message via Telegram Bot API with automatic format fallback
 */
export async function sendTelegramMessage(
  chatId: number | string,
  text: string,
  options?: {
    reply_to_message_id?: number;
    parse_mode?: 'HTML' | 'Markdown';
    reply_markup?: any;
    disable_web_page_preview?: boolean;
  }
): Promise<{ ok: boolean; messageId?: number; errorCode?: number; description?: string }> {
  const auth = await assertTelegramDispatchAuthorized();
  if (!auth.ok) {
    console.error('[tg-dispatch] sendTelegramMessage blocked by environment guard:', auth.error);
    return { ok: false, errorCode: 403, description: auth.error };
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return { ok: false, description: 'TELEGRAM_BOT_TOKEN not configured' };

  const parseMode = options?.parse_mode ?? 'HTML';

  try {
    const body: any = {
      chat_id: chatId,
      text,
      disable_web_page_preview: options?.disable_web_page_preview ?? true,
    };
    if (parseMode) body.parse_mode = parseMode;
    if (options?.reply_to_message_id) body.reply_to_message_id = options.reply_to_message_id;
    if (options?.reply_markup) body.reply_markup = options.reply_markup;

    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok && data.ok) {
      return { ok: true, messageId: data.result?.message_id };
    }

    // Auto-fallback: If formatting parse error occurs, resend as plain text
    if (data.description && /can't parse/i.test(data.description) && parseMode) {
      const fallbackBody = { ...body };
      delete fallbackBody.parse_mode;
      const fbRes = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fallbackBody),
      });
      const fbData = await fbRes.json().catch(() => ({}));
      if (fbRes.ok && fbData.ok) {
        return { ok: true, messageId: fbData.result?.message_id };
      }
    }

    return {
      ok: false,
      errorCode: data.error_code || res.status,
      description: data.description || `HTTP ${res.status}`,
    };
  } catch (err: any) {
    return { ok: false, description: err.message };
  }
}

/**
 * Sends a photo via Telegram Bot API with automatic fallback to text message
 */
export async function sendTelegramPhoto(
  chatId: number | string,
  photoUrl: string,
  options?: {
    caption?: string;
    parse_mode?: 'HTML' | 'Markdown';
    reply_markup?: any;
    reply_to_message_id?: number;
  }
): Promise<{ ok: boolean; messageId?: number; errorCode?: number; description?: string }> {
  const auth = await assertTelegramDispatchAuthorized();
  if (!auth.ok) {
    console.error('[tg-dispatch] sendTelegramPhoto blocked by environment guard:', auth.error);
    return { ok: false, errorCode: 403, description: auth.error };
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return { ok: false, description: 'TELEGRAM_BOT_TOKEN not configured' };

  const parseMode = options?.parse_mode ?? 'HTML';

  try {
    const body: any = {
      chat_id: chatId,
      photo: photoUrl,
    };
    if (options?.caption) body.caption = options.caption;
    if (parseMode) body.parse_mode = parseMode;
    if (options?.reply_markup) body.reply_markup = options.reply_markup;
    if (options?.reply_to_message_id) body.reply_to_message_id = options.reply_to_message_id;

    const res = await fetch(`https://api.telegram.org/bot${token}/sendPhoto`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok && data.ok) {
      return { ok: true, messageId: data.result?.message_id };
    }

    // Fallback: If sendPhoto fails (e.g. invalid URL or Telegram image fetch error), send as text message
    if (options?.caption) {
      const msgRes = await sendTelegramMessage(chatId, options.caption, {
        parse_mode: parseMode,
        reply_markup: options?.reply_markup,
        reply_to_message_id: options?.reply_to_message_id,
      });
      return msgRes;
    }

    return {
      ok: false,
      errorCode: data.error_code || res.status,
      description: data.description || `HTTP ${res.status}`,
    };
  } catch (err: any) {
    // If exception occurs, attempt text fallback
    if (options?.caption) {
      return sendTelegramMessage(chatId, options.caption, {
        parse_mode: parseMode,
        reply_markup: options?.reply_markup,
        reply_to_message_id: options?.reply_to_message_id,
      });
    }
    return { ok: false, description: err.message };
  }
}

/**
 * Answers a Telegram callback query from inline buttons
 */
export async function answerTelegramCallbackQuery(
  callbackQueryId: string,
  text?: string,
  showAlert = false
): Promise<{ ok: boolean; description?: string }> {
  const auth = await assertTelegramDispatchAuthorized();
  if (!auth.ok) {
    console.error('[tg-dispatch] answerTelegramCallbackQuery blocked by environment guard:', auth.error);
    return { ok: false, description: auth.error };
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return { ok: false, description: 'TELEGRAM_BOT_TOKEN not configured' };

  try {
    const body: any = {
      callback_query_id: callbackQueryId,
      show_alert: showAlert,
    };
    if (text) body.text = text;

    const res = await fetch(`https://api.telegram.org/bot${token}/answerCallbackQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({}));
    return { ok: Boolean(res.ok && data.ok), description: data.description };
  } catch (err: any) {
    return { ok: false, description: err.message };
  }
}

/**
 * Copies a message (including attachments) from one chat to another
 */
export async function copyTelegramMessage(
  chatId: number | string,
  fromChatId: number | string,
  messageId: number,
  options?: { caption?: string; reply_to_message_id?: number }
): Promise<{ ok: boolean; messageId?: number; description?: string }> {
  const auth = await assertTelegramDispatchAuthorized();
  if (!auth.ok) {
    console.error('[tg-dispatch] copyTelegramMessage blocked by environment guard:', auth.error);
    return { ok: false, description: auth.error };
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return { ok: false, description: 'TELEGRAM_BOT_TOKEN not configured' };

  try {
    const body: any = {
      chat_id: chatId,
      from_chat_id: fromChatId,
      message_id: messageId,
    };
    if (options?.caption) body.caption = options.caption;
    if (options?.reply_to_message_id) body.reply_to_message_id = options.reply_to_message_id;

    const res = await fetch(`https://api.telegram.org/bot${token}/copyMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok && data.ok) {
      return { ok: true, messageId: data.result?.message_id };
    }
    return { ok: false, description: data.description || `HTTP ${res.status}` };
  } catch (err: any) {
    return { ok: false, description: err.message };
  }
}

/**
 * Edits an existing Telegram message via Bot API (used to promote direct-reply card only after mapping is verified)
 */
export async function editTelegramMessageText(
  chatId: number | string,
  messageId: number | string,
  text: string,
  options?: {
    parse_mode?: 'HTML' | 'Markdown';
    reply_markup?: any;
    disable_web_page_preview?: boolean;
  }
): Promise<{ ok: boolean; errorCode?: number; description?: string }> {
  const auth = await assertTelegramDispatchAuthorized();
  if (!auth.ok) {
    console.error('[tg-dispatch] editTelegramMessageText blocked by environment guard:', auth.error);
    return { ok: false, errorCode: 403, description: auth.error };
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return { ok: false, description: 'TELEGRAM_BOT_TOKEN not configured' };

  try {
    const body: any = {
      chat_id: chatId,
      message_id: Number(messageId),
      text,
      disable_web_page_preview: options?.disable_web_page_preview ?? true,
    };
    if (options?.parse_mode ?? 'HTML') body.parse_mode = options?.parse_mode ?? 'HTML';
    if (options?.reply_markup) body.reply_markup = options.reply_markup;

    const res = await fetch(`https://api.telegram.org/bot${token}/editMessageText`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({}));
    if (res.ok && data.ok) {
      return { ok: true };
    }
    return {
      ok: false,
      errorCode: data.error_code || res.status,
      description: data.description || `HTTP ${res.status}`,
    };
  } catch (err: any) {
    return { ok: false, description: err.message };
  }
}

/**
 * Fetches owner-reply mapping directly from Supabase (bypassing localMappingCache).
 */
async function fetchTelegramMappingFromDb(
  ownerMessageId: number | string
): Promise<TelegramMappingData | null> {
  const key = String(ownerMessageId);
  let admin: ReturnType<typeof createAdminSupabaseClient> | null = null;
  try {
    admin = createAdminSupabaseClient();
  } catch {
    return null;
  }

  // 1. Try dedicated telegram_support_mappings table
  try {
    const { data, error } = await admin
      .from('telegram_support_mappings')
      .select('*')
      .eq('owner_message_id', key)
      .limit(1);

    const dataRecord = Array.isArray(data) ? data[0] : data;
    if (!error && dataRecord && dataRecord.customer_chat_id && dataRecord.ticket_ref) {
      return {
        customer_chat_id: dataRecord.customer_chat_id,
        customer_message_id: dataRecord.customer_message_id ? Number(dataRecord.customer_message_id) : undefined,
        customer_name: dataRecord.customer_name || undefined,
        customer_user_id: dataRecord.customer_user_id || undefined,
        ticket_ref: dataRecord.ticket_ref,
      };
    }
  } catch {}

  // 2. Fallback lookup: telegram_support_tickets table (keyed by persisted owner_message_id)
  try {
    const { data: ticketData, error: ticketErr } = await admin
      .from('telegram_support_tickets')
      .select('*')
      .eq('owner_message_id', key)
      .limit(1);

    const t = Array.isArray(ticketData) ? ticketData[0] : ticketData;
    if (!ticketErr && t && t.customer_chat_id && t.ticket_ref) {
      return {
        customer_chat_id: t.customer_chat_id,
        customer_message_id: t.customer_message_id ? Number(t.customer_message_id) : undefined,
        customer_name: t.customer_name || undefined,
        customer_user_id: t.customer_user_id || undefined,
        ticket_ref: t.ticket_ref,
      };
    }
  } catch {}

  return null;
}

/**
 * Saves a persistent mapping from owner's received message ID to customer chat.
 * Never caches before Supabase confirms persistence and never treats an audit log alert as a recoverable mapping.
 */
export async function saveTelegramMapping(
  ownerMessageId: number | string,
  data: TelegramMappingData
): Promise<{ success: boolean; error?: string }> {
  const key = String(ownerMessageId || '').trim();
  if (!key || !data?.customer_chat_id || !data?.ticket_ref) {
    return {
      success: false,
      error: 'Missing required mapping fields (owner_message_id, customer_chat_id, or ticket_ref).',
    };
  }

  const nowIso = new Date().toISOString();
  let admin: ReturnType<typeof createAdminSupabaseClient> | null = null;
  try {
    admin = createAdminSupabaseClient();
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Database client unavailable for Telegram mapping persistence.',
    };
  }

  let primaryErrorMsg = '';

  // 1. Primary: dedicated telegram_support_mappings table
  try {
    const { error } = await admin
      .from('telegram_support_mappings')
      .upsert(
        {
          owner_message_id: key,
          customer_chat_id: String(data.customer_chat_id),
          customer_message_id: data.customer_message_id ? String(data.customer_message_id) : null,
          customer_user_id: data.customer_user_id ? String(data.customer_user_id) : null,
          customer_name: data.customer_name || null,
          ticket_ref: data.ticket_ref,
          created_at: nowIso,
        },
        { onConflict: 'owner_message_id' }
      );
    if (!error) {
      localMappingCache.set(key, data);
      return { success: true };
    }
    primaryErrorMsg = error.message || 'Primary telegram_support_mappings upsert failed.';
  } catch (err: any) {
    primaryErrorMsg = err?.message || 'Primary telegram_support_mappings exception.';
  }

  // 2. Recoverable fallback: attach owner_message_id ONLY to the verified matching customer ticket
  try {
    const { data: ticketRows, error: ticketMapErr } = await admin
      .from('telegram_support_tickets')
      .update({
        owner_message_id: key,
        updated_at: nowIso,
      })
      .eq('ticket_ref', data.ticket_ref)
      .eq('customer_chat_id', String(data.customer_chat_id))
      .select('ticket_ref, customer_chat_id');

    const updatedTicket = Array.isArray(ticketRows) ? ticketRows[0] : ticketRows;
    if (
      !ticketMapErr &&
      updatedTicket &&
      updatedTicket.ticket_ref === data.ticket_ref &&
      String(updatedTicket.customer_chat_id) === String(data.customer_chat_id)
    ) {
      localMappingCache.set(key, data);
      return { success: true };
    }
    if (ticketMapErr?.message) {
      primaryErrorMsg = ticketMapErr.message;
    }
  } catch {}

  // 3. Diagnostic audit alert only (NEVER counts as a recoverable mapping and NEVER populates localMappingCache)
  try {
    await admin.from('admin_audit_logs').insert({
      admin_user_id: null,
      action: 'telegram_mapping_persistence_failed',
      metadata: {
        owner_message_id: key,
        customer_chat_id: String(data.customer_chat_id),
        ticket_ref: data.ticket_ref,
        error: primaryErrorMsg,
        recordedAt: nowIso,
      },
      reason: `Failed to persist recoverable owner reply mapping for ${data.ticket_ref} (owner msg ${key})`,
    });
  } catch {}

  return {
    success: false,
    error: primaryErrorMsg || 'Failed to durably persist recoverable Telegram chat mapping.',
  };
}

/**
 * Retrieves the customer mapping for an owner's reply
 */
export async function getTelegramMapping(
  ownerMessageId: number | string
): Promise<TelegramMappingData | null> {
  const key = String(ownerMessageId);
  if (localMappingCache.has(key)) {
    return localMappingCache.get(key)!;
  }

  const dbResult = await fetchTelegramMappingFromDb(key);
  if (dbResult) {
    localMappingCache.set(key, dbResult);
    return dbResult;
  }

  return null;
}

/**
 * Synchronizes an incoming Telegram support ticket to the canonical support system:
 * - public.support_tickets (channel = 'telegram', ticket_ref = ticket.ticketRef)
 * - public.support_conversations (channel = 'telegram', telegram_chat_id = ticket.customerChatId)
 * - public.support_chat_messages (sender_role = 'customer', sender_channel = 'telegram')
 *
 * Fully idempotent: deduplicates by ticket_ref in support_tickets, ticket_id in support_conversations,
 * and source_identifier in support_chat_messages.
 */
export async function syncTelegramTicketToCanonicalSupport(
  ticket: TelegramTicketRecord
): Promise<{ success: boolean; canonicalTicketId?: string; error?: string; deduplicated?: boolean }> {
  try {
    const admin = createAdminSupabaseClient();
    const nowIso = new Date().toISOString();

    // 1. Check if canonical ticket already exists by ticket_ref
    const { data: existingRows } = await admin
      .from('support_tickets')
      .select('id, ticket_ref, channel')
      .eq('ticket_ref', ticket.ticketRef)
      .limit(1);

    let canonicalTicketId: string | null = null;
    let isDeduplicated = false;

    if (existingRows && existingRows.length > 0) {
      canonicalTicketId = existingRows[0].id;
      isDeduplicated = true;
    } else {
      // Map category to allowed canonical enum: 'Account' | 'Payments' | 'PDF Tools' | 'Coupon' | 'Bug Report' | 'Other'
      let stCat: 'Account' | 'Payments' | 'PDF Tools' | 'Coupon' | 'Bug Report' | 'Other' = 'Other';
      const cLower = (ticket.category || '').toLowerCase();
      if (cLower.includes('account') || cLower.includes('login')) stCat = 'Account';
      else if (cLower.includes('payment') || cLower.includes('subscription')) stCat = 'Payments';
      else if (cLower.includes('tool') || cLower.includes('unitcutter') || cLower.includes('cutter')) stCat = 'PDF Tools';
      else if (cLower.includes('coupon') || cLower.includes('discount')) stCat = 'Coupon';
      else if (cLower.includes('bug')) stCat = 'Bug Report';

      const emailHandle = ticket.customerUsername
        ? `${ticket.customerUsername.replace('@', '')}@telegram.docunexa.internal`
        : `chat_${ticket.customerChatId}@telegram.docunexa.internal`;

      const adminNotes = JSON.stringify({
        source: 'telegram',
        ticket_ref: ticket.ticketRef,
        telegram_chat_id: String(ticket.customerChatId),
        customer_message_id: ticket.customerMessageId ? String(ticket.customerMessageId) : null,
        customer_user_id: ticket.customerUserId ? String(ticket.customerUserId) : null,
        customer_username: ticket.customerUsername || null,
        category: ticket.category || 'Other',
        update_id: ticket.updateId ? String(ticket.updateId) : null,
      });

      const messageContent = ticket.messageText || (ticket.hasMedia ? `[Telegram ${ticket.mediaType || 'Media'} Attachment]` : '[Empty message]');

      const { data: insertedTicket, error: insertErr } = await admin
        .from('support_tickets')
        .insert({
          ticket_ref: ticket.ticketRef,
          name: ticket.customerName || 'Telegram Customer',
          email: emailHandle,
          category: stCat,
          subject: `[Telegram Support] #${ticket.ticketRef} [${ticket.category || 'General'}]`,
          message: messageContent,
          status: 'open',
          priority: 'normal',
          channel: 'telegram',
          admin_notes: adminNotes,
          created_at: ticket.createdAt || nowIso,
          updated_at: nowIso,
        })
        .select('id')
        .single();

      if (insertErr) {
        if (insertErr.code === '23505') {
          const { data: winner } = await admin
            .from('support_tickets')
            .select('id')
            .eq('ticket_ref', ticket.ticketRef)
            .maybeSingle();
          canonicalTicketId = winner?.id || null;
          isDeduplicated = true;
        } else {
          return { success: false, error: insertErr.message };
        }
      } else if (insertedTicket?.id) {
        canonicalTicketId = insertedTicket.id;
      }
    }

    if (!canonicalTicketId) {
      return { success: false, error: 'Failed to create or resolve canonical support ticket.' };
    }

    // 2. Ensure canonical conversation container exists
    let convId: string | null = null;
    const { data: convRows } = await admin
      .from('support_conversations')
      .select('id, telegram_chat_id')
      .eq('ticket_id', canonicalTicketId)
      .limit(1);

    const numericChatId = Number(ticket.customerChatId) || null;

    if (convRows && convRows.length > 0) {
      convId = convRows[0].id;
      if (!convRows[0].telegram_chat_id && numericChatId) {
        await admin
          .from('support_conversations')
          .update({ telegram_chat_id: numericChatId, updated_at: nowIso })
          .eq('id', convId);
      }
    } else {
      const { data: newConv, error: convErr } = await admin
        .from('support_conversations')
        .insert({
          ticket_id: canonicalTicketId,
          channel: 'telegram',
          session_id: `tg-${ticket.customerChatId}`,
          telegram_chat_id: numericChatId,
          created_at: ticket.createdAt || nowIso,
          updated_at: nowIso,
        })
        .select('id')
        .single();

      if (!convErr && newConv?.id) {
        convId = newConv.id;
      }
    }

    // 3. Ensure initial customer message is recorded in chronological thread
    if (convId) {
      const sourceIdentifier = ticket.updateId
        ? `tg_update_${ticket.updateId}`
        : `tg_msg_${ticket.ticketRef}_${ticket.customerMessageId || 'init'}`;

      const { data: existingMsg } = await admin
        .from('support_chat_messages')
        .select('id')
        .eq('source_identifier', sourceIdentifier)
        .limit(1);

      if (!existingMsg || existingMsg.length === 0) {
        const messageContent = ticket.messageText || (ticket.hasMedia ? `[Telegram ${ticket.mediaType || 'Media'} Attachment]` : '[Empty message]');
        await admin
          .from('support_chat_messages')
          .insert({
            conversation_id: convId,
            sender_role: 'customer',
            sender_channel: 'telegram',
            message_text: messageContent,
            source_identifier: sourceIdentifier,
            metadata: {
              telegram_chat_id: String(ticket.customerChatId),
              customer_message_id: ticket.customerMessageId ? String(ticket.customerMessageId) : null,
              update_id: ticket.updateId ? String(ticket.updateId) : null,
            },
            created_at: ticket.createdAt || nowIso,
          });
      }
    }

    return {
      success: true,
      canonicalTicketId,
      deduplicated: isDeduplicated,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Error synchronizing Telegram ticket to canonical support.',
    };
  }
}

/**
 * Persists an incoming Telegram support ticket to Supabase with strict database-first Tier 1 authority,
 * update_id idempotency recovery, and strictly scoped schema fallback.
 */
export async function saveTelegramSupportTicket(
  ticket: TelegramTicketRecord
): Promise<SaveTelegramTicketResult> {
  const nowIso = new Date().toISOString();
  const normalizedUpdateId = ticket.updateId !== undefined && ticket.updateId !== null && String(ticket.updateId).trim().length > 0
    ? String(ticket.updateId).trim()
    : null;

  let admin: ReturnType<typeof createAdminSupabaseClient> | null = null;
  try {
    admin = createAdminSupabaseClient();
  } catch {}

  // Tier 1: Dedicated telegram_support_tickets table
  if (admin) {
    try {
      // Step 1: Idempotency check by update_id before inserting a new ticket row
      let preLookupFailed = false;
      let preLookupErrorMsg = '';
      if (normalizedUpdateId) {
        const { data: existingRows, error: lookupErr } = await admin
          .from('telegram_support_tickets')
          .select('*')
          .eq('update_id', normalizedUpdateId)
          .limit(1);

        if (lookupErr) {
          preLookupFailed = true;
          preLookupErrorMsg = lookupErr.message || 'Database error during update_id idempotency check.';
        } else {
          const existingRow = Array.isArray(existingRows) ? existingRows[0] : existingRows;
          if (existingRow && existingRow.id && existingRow.ticket_ref) {
            const recovered = mapDbRowToTelegramTicketRecord(existingRow, {
              enhancementColumnsPersisted:
                'category' in existingRow || 'ticket_status' in existingRow || 'resolved_at' in existingRow,
            });
            localTicketsCache.set(recovered.ticketRef, recovered);
            let canonicalTicketId: string | undefined = undefined;
            let syncError: string | undefined = undefined;
            try {
              const syncRes = await syncTelegramTicketToCanonicalSupport(recovered);
              if (syncRes.success) {
                canonicalTicketId = syncRes.canonicalTicketId;
              } else {
                syncError = syncRes.error || 'Failed to synchronize to canonical support';
              }
            } catch (syncErr: any) {
              syncError = syncErr?.message || 'Exception during canonical support sync';
            }

            if (syncError) {
              return {
                success: false,
                id: existingRow.id,
                ticketRef: recovered.ticketRef,
                ticket: recovered,
                deduplicated: true,
                error: `Canonical support synchronization failed: ${syncError}`,
              };
            }

            return {
              success: true,
              id: existingRow.id,
              ticketRef: recovered.ticketRef,
              ticket: recovered,
              deduplicated: true,
              canonicalTicketId,
            };
          }
        }
      }

      if (!preLookupFailed) {
        const payload: Database['public']['Tables']['telegram_support_tickets']['Insert'] = {
          ticket_ref: ticket.ticketRef,
          update_id: normalizedUpdateId,
          customer_chat_id:
            ticket.customerChatId !== undefined && ticket.customerChatId !== null
              ? String(ticket.customerChatId)
              : (null as unknown as string),
          customer_message_id: ticket.customerMessageId ? String(ticket.customerMessageId) : null,
          customer_user_id: ticket.customerUserId ? String(ticket.customerUserId) : null,
          customer_name: ticket.customerName,
          customer_username: ticket.customerUsername || null,
          message_text: ticket.messageText,
          category: ticket.category || 'Other complaint',
          ticket_status: ticket.ticketStatus || 'open',
          has_media: Boolean(ticket.hasMedia),
          media_type: ticket.mediaType || null,
          delivery_status: ticket.deliveryStatus,
          owner_chat_id: ticket.ownerChatId || null,
          owner_message_id: ticket.ownerMessageId ? String(ticket.ownerMessageId) : null,
          delivery_attempts: ticket.deliveryAttempts || 0,
          last_error: ticket.lastError || null,
          customer_acknowledged: Boolean(ticket.customerAcknowledged),
          created_at: ticket.createdAt || nowIso,
          updated_at: nowIso,
          delivered_at: ticket.deliveredAt || null,
          resolved_at: ticket.resolvedAt || null,
        };
        if (ticket.metadata !== undefined) {
          payload.metadata = ticket.metadata as Database['public']['Tables']['telegram_support_tickets']['Insert']['metadata'];
        }

        let enhancementPersisted = true;
        let { data, error } = await admin
          .from('telegram_support_tickets')
          .insert(payload)
          .select('*')
          .single();

        // Strictly guarded single retry ONLY for confirmed PGRST204 / 42703 missing optional column errors
        if (error && isConfirmedOptionalColumnSchemaError(error)) {
          enhancementPersisted = false;
          const basePayload = stripOptionalEnhancementColumns(payload);
          const retryRes = await admin
            .from('telegram_support_tickets')
            .insert(basePayload)
            .select('*')
            .single();
          data = retryRes.data;
          error = retryRes.error;
        }

        // Concurrent/duplicate update_id unique constraint recovery (never triggers schema fallback)
        if (error && String(error.code) === '23505' && normalizedUpdateId) {
          const { data: winnerRows, error: winnerErr } = await admin
            .from('telegram_support_tickets')
            .select('*')
            .eq('update_id', normalizedUpdateId)
            .limit(1);

          const winner = Array.isArray(winnerRows) ? winnerRows[0] : winnerRows;
          if (!winnerErr && winner && winner.id && winner.ticket_ref) {
            const recovered = mapDbRowToTelegramTicketRecord(winner, {
              enhancementColumnsPersisted:
                'category' in winner || 'ticket_status' in winner || 'resolved_at' in winner,
            });
            localTicketsCache.set(recovered.ticketRef, recovered);
            let canonicalTicketId: string | undefined = undefined;
            let syncError: string | undefined = undefined;
            try {
              const syncRes = await syncTelegramTicketToCanonicalSupport(recovered);
              if (syncRes.success) {
                canonicalTicketId = syncRes.canonicalTicketId;
              } else {
                syncError = syncRes.error || 'Failed to synchronize to canonical support';
              }
            } catch (syncErr: any) {
              syncError = syncErr?.message || 'Exception during canonical support sync';
            }

            if (syncError) {
              return {
                success: false,
                id: winner.id,
                ticketRef: recovered.ticketRef,
                ticket: recovered,
                deduplicated: true,
                error: `Canonical support synchronization failed: ${syncError}`,
              };
            }

            return {
              success: true,
              id: winner.id,
              ticketRef: recovered.ticketRef,
              ticket: recovered,
              deduplicated: true,
              canonicalTicketId,
            };
          }
        }

        const insertedRow = Array.isArray(data) ? data[0] : data;
        if (!error && insertedRow && insertedRow.id) {
          const confirmedRecord = mapDbRowToTelegramTicketRecord(insertedRow, {
            enhancementColumnsPersisted: enhancementPersisted,
          });
          ticket.id = insertedRow.id;
          localTicketsCache.set(confirmedRecord.ticketRef, confirmedRecord);
          let canonicalTicketId: string | undefined = undefined;
          let syncError: string | undefined = undefined;
          try {
            const syncRes = await syncTelegramTicketToCanonicalSupport(confirmedRecord);
            if (syncRes.success) {
              canonicalTicketId = syncRes.canonicalTicketId;
            } else {
              syncError = syncRes.error || 'Failed to synchronize to canonical support';
            }
          } catch (syncErr: any) {
            syncError = syncErr?.message || 'Exception during canonical support sync';
          }

          if (syncError) {
            return {
              success: false,
              id: insertedRow.id,
              ticketRef: confirmedRecord.ticketRef,
              ticket: confirmedRecord,
              deduplicated: false,
              enhancementColumnsPersisted: enhancementPersisted,
              error: `Canonical support synchronization failed: ${syncError}`,
            };
          }

          return {
            success: true,
            id: insertedRow.id,
            ticketRef: confirmedRecord.ticketRef,
            ticket: confirmedRecord,
            deduplicated: false,
            enhancementColumnsPersisted: enhancementPersisted,
            canonicalTicketId,
          };
        }

        if (error?.message) {
          preLookupErrorMsg = error.message;
        }
      } else if (preLookupErrorMsg) {
        // Proceed to emergency staff alert fallback while keeping success: false
      }
    } catch {
      // Continue to Tier 2 emergency alert
    }
  }

  // Tier 2: public.support_tickets table (emergency staff alert fallback)
  let staffAlertRecorded = false;
  if (admin) {
    try {
      const emailHandle = ticket.customerUsername
        ? `${ticket.customerUsername.replace('@', '')}@telegram.docunexa.internal`
        : `chat_${ticket.customerChatId}@telegram.docunexa.internal`;

      let stCat: 'Account' | 'Payments' | 'PDF Tools' | 'Coupon' | 'Bug Report' | 'Other' = 'Other';
      const cLower = (ticket.category || '').toLowerCase();
      if (cLower.includes('account') || cLower.includes('login')) stCat = 'Account';
      else if (cLower.includes('payment') || cLower.includes('subscription')) stCat = 'Payments';
      else if (cLower.includes('tool') || cLower.includes('unitcutter') || cLower.includes('cutter')) stCat = 'PDF Tools';
      else if (cLower.includes('bug')) stCat = 'Bug Report';

      const adminNotesJson = JSON.stringify({
        ticket_ref: ticket.ticketRef,
        customer_chat_id: String(ticket.customerChatId),
        customer_message_id: ticket.customerMessageId,
        customer_user_id: ticket.customerUserId,
        category: ticket.category,
        delivery_status: ticket.deliveryStatus,
        owner_message_id: ticket.ownerMessageId,
      });

      const { data: stData, error: stErr } = await admin
        .from('support_tickets')
        .insert({
          ticket_ref: ticket.ticketRef,
          name: ticket.customerName,
          email: emailHandle,
          category: stCat,
          channel: 'telegram',
          priority: 'normal',
          subject: `[Telegram Fallback Alert] #${ticket.ticketRef} [${ticket.category || 'General'}]`,
          message: ticket.messageText || '[Attachment / Media Message]',
          status: 'open',
          admin_notes: adminNotesJson,
          created_at: ticket.createdAt || nowIso,
          updated_at: nowIso,
        })
        .select('id')
        .single();

      if (!stErr && stData?.id) {
        staffAlertRecorded = true;
      }
    } catch {
      // Continue to Tier 3
    }
  }

  // Tier 3: admin_audit_logs fallback (emergency audit trail)
  if (admin && !staffAlertRecorded) {
    try {
      const { error: auditErr } = await admin.from('admin_audit_logs').insert({
        admin_user_id: null,
        action: 'telegram_support_ticket_emergency_fallback',
        metadata: {
          ticketRef: ticket.ticketRef,
          category: ticket.category,
          customerChatId: String(ticket.customerChatId),
          customerName: ticket.customerName,
          deliveryStatus: ticket.deliveryStatus,
          messageText: ticket.messageText,
        },
        reason: `Telegram Ticket #${ticket.ticketRef} emergency fallback [${ticket.category}]`,
      });
      if (!auditErr) {
        staffAlertRecorded = true;
      }
    } catch {}
  }

  // Tier 1 is authoritative: NEVER cache failed writes and NEVER claim a functional ticket was created.
  return {
    success: false,
    error: staffAlertRecorded
      ? 'Authoritative Telegram ticket persistence failed. Emergency staff alert was recorded.'
      : 'Failed to durably persist Telegram support ticket across all database tiers.',
  };
}

/**
 * Updates status and diagnostic metadata for an existing Telegram support ticket.
 * Reads existing DB state first (for authoritative resolved_at preservation), never updates
 * local cache before Supabase confirms the write, and never fakes enhancement persistence.
 */
export async function updateTelegramSupportTicket(
  ticketRef: string,
  updates: Partial<TelegramTicketRecord>
): Promise<UpdateTelegramTicketResult> {
  const cleanRef = ticketRef.replace(/^#/, '').trim();
  if (!cleanRef) {
    return { success: false, error: 'Missing ticket reference.' };
  }

  let admin: ReturnType<typeof createAdminSupabaseClient> | null = null;
  try {
    admin = createAdminSupabaseClient();
  } catch (err: any) {
    return { success: false, error: err?.message || 'Database client unavailable.' };
  }

  try {
    // 1. Read authoritative persisted row before updating (preserving original resolved_at across cold starts)
    const { data: existingRows, error: readErr } = await admin
      .from('telegram_support_tickets')
      .select('*')
      .eq('ticket_ref', cleanRef)
      .limit(1);

    if (readErr) {
      return { success: false, error: readErr.message || 'Failed to read existing ticket from database.' };
    }

    const existingDbRow = Array.isArray(existingRows) ? existingRows[0] : existingRows;
    if (!existingDbRow) {
      return { success: false, error: `Ticket #${cleanRef} was not found in database.` };
    }

    const nowIso = new Date().toISOString();
    const patch: Database['public']['Tables']['telegram_support_tickets']['Update'] = {
      updated_at: nowIso,
    };

    if (updates.ticketStatus === 'resolved') {
      if (!existingDbRow.resolved_at) {
        patch.resolved_at = updates.resolvedAt || nowIso;
      }
      // If existingDbRow.resolved_at is already set, omit resolved_at so original timestamp is preserved verbatim
    } else if (updates.resolvedAt !== undefined && !existingDbRow.resolved_at && updates.resolvedAt) {
      patch.resolved_at = updates.resolvedAt;
    }

    if (updates.deliveryStatus !== undefined) patch.delivery_status = updates.deliveryStatus;
    if (updates.ticketStatus !== undefined) patch.ticket_status = updates.ticketStatus;
    if (updates.category !== undefined) patch.category = updates.category;
    if (updates.metadata !== undefined) {
      patch.metadata = updates.metadata as Database['public']['Tables']['telegram_support_tickets']['Update']['metadata'];
    }
    if (updates.ownerMessageId !== undefined) patch.owner_message_id = String(updates.ownerMessageId);
    if (updates.ownerChatId !== undefined) patch.owner_chat_id = updates.ownerChatId;
    if (updates.deliveryAttempts !== undefined) patch.delivery_attempts = updates.deliveryAttempts;
    if (updates.lastError !== undefined) patch.last_error = updates.lastError;
    if (updates.customerAcknowledged !== undefined) patch.customer_acknowledged = updates.customerAcknowledged;
    if (updates.deliveredAt !== undefined) patch.delivered_at = updates.deliveredAt;

    let enhancementPersisted = true;
    let { data: updatedData, error: updateErr } = await admin
      .from('telegram_support_tickets')
      .update(patch)
      .eq('ticket_ref', cleanRef)
      .select('*');

    // Strictly guarded fallback ONLY on confirmed PGRST204 / 42703 missing optional column errors
    if (updateErr && isConfirmedOptionalColumnSchemaError(updateErr)) {
      const requestedEnhancement =
        updates.ticketStatus !== undefined ||
        updates.resolvedAt !== undefined ||
        updates.category !== undefined ||
        updates.metadata !== undefined;

      const requestedBaseFields =
        updates.deliveryStatus !== undefined ||
        updates.ownerMessageId !== undefined ||
        updates.ownerChatId !== undefined ||
        updates.deliveryAttempts !== undefined ||
        updates.lastError !== undefined ||
        updates.customerAcknowledged !== undefined ||
        updates.deliveredAt !== undefined;

      // Never falsely claim resolution or enhancement metadata succeeded if those columns are absent
      if (updates.ticketStatus === 'resolved' || updates.resolvedAt !== undefined || (requestedEnhancement && !requestedBaseFields)) {
        return {
          success: false,
          enhancementColumnsPersisted: false,
          error: 'Ticket enhancement columns (ticket_status, resolved_at) are unavailable in database schema.',
        };
      }

      enhancementPersisted = false;
      const basePatch = stripOptionalEnhancementColumns(patch);
      const retryRes = await admin
        .from('telegram_support_tickets')
        .update(basePatch)
        .eq('ticket_ref', cleanRef)
        .select('*');
      updatedData = retryRes.data;
      updateErr = retryRes.error;
    }

    if (updateErr) {
      return {
        success: false,
        enhancementColumnsPersisted: enhancementPersisted,
        error: updateErr.message || 'Database update failed.',
      };
    }

    const updatedRow = Array.isArray(updatedData) ? updatedData[0] : updatedData;
    if (!updatedRow) {
      return {
        success: false,
        enhancementColumnsPersisted: enhancementPersisted,
        error: `Database did not confirm update for ticket #${cleanRef}.`,
      };
    }

    const rowHasEnhancedCols =
      enhancementPersisted &&
      ('resolved_at' in updatedRow || 'ticket_status' in updatedRow || 'category' in updatedRow);

    const confirmedRecord = mapDbRowToTelegramTicketRecord(updatedRow, {
      enhancementColumnsPersisted: rowHasEnhancedCols,
    });
    localTicketsCache.set(cleanRef, confirmedRecord);

    return {
      success: true,
      ticket: confirmedRecord,
      enhancementColumnsPersisted: enhancementPersisted,
      resolvedAt: confirmedRecord.resolvedAt ?? null,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Unexpected database error while updating ticket.',
    };
  }
}

/**
 * Retrieves a Telegram ticket by ticket reference
 */
export async function getTelegramSupportTicket(
  ticketRef: string
): Promise<TelegramTicketRecord | null> {
  const cleanRef = ticketRef.replace(/^#/, '').trim();
  if (!cleanRef) return null;

  if (localTicketsCache.has(cleanRef)) {
    return localTicketsCache.get(cleanRef)!;
  }

  try {
    const admin = createAdminSupabaseClient();
    const { data, error } = await admin
      .from('telegram_support_tickets')
      .select('*')
      .eq('ticket_ref', cleanRef)
      .limit(1);

    const row = Array.isArray(data) ? data[0] : data;
    if (!error && row) {
      const hasEnhanced = 'category' in row || 'ticket_status' in row || 'resolved_at' in row;
      const record = mapDbRowToTelegramTicketRecord(row, {
        enhancementColumnsPersisted: hasEnhanced,
      });
      if (!record.category) record.category = 'Support Inquiry';
      if (!record.ticketStatus) record.ticketStatus = 'open';
      localTicketsCache.set(cleanRef, record);
      return record;
    }
  } catch {}

  return null;
}

/**
 * Lists recent Telegram tickets for inbox review
 */
export async function listRecentTelegramTickets(limit = 20): Promise<TelegramTicketRecord[]> {
  try {
    const admin = createAdminSupabaseClient();
    const { data, error } = await admin
      .from('telegram_support_tickets')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (!error && data && data.length > 0) {
      return data.map((d) => {
        const hasEnhanced = 'category' in d || 'ticket_status' in d || 'resolved_at' in d;
        const record = mapDbRowToTelegramTicketRecord(d, {
          enhancementColumnsPersisted: hasEnhanced,
        });
        if (!record.category) record.category = 'General';
        if (!record.ticketStatus) record.ticketStatus = 'open';
        return record;
      });
    }
  } catch {}

  return Array.from(localTicketsCache.values())
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, limit);
}

/**
 * Checks whether an incoming Telegram update has already been processed (Idempotency)
 */
export async function isTelegramUpdateProcessed(updateId: number | string): Promise<boolean> {
  const key = String(updateId);
  if (processedUpdatesCache.has(key)) return true;

  try {
    const admin = createAdminSupabaseClient();
    const { data, error } = await admin
      .from('telegram_processed_updates')
      .select('update_id')
      .eq('update_id', key)
      .limit(1);

    if (!error && data && data.length > 0) {
      processedUpdatesCache.add(key);
      return true;
    }
  } catch {}

  return false;
}

/**
 * Marks a Telegram update as processed only after database confirmation
 */
export async function markTelegramUpdateProcessed(
  updateId: number | string
): Promise<{ success: boolean; error?: string }> {
  const key = String(updateId);
  const nowIso = new Date().toISOString();

  try {
    const admin = createAdminSupabaseClient();
    const { error } = await admin
      .from('telegram_processed_updates')
      .upsert(
        { update_id: key, processed_at: nowIso },
        { onConflict: 'update_id', ignoreDuplicates: true }
      );

    if (!error || String(error.code) === '23505') {
      processedUpdatesCache.add(key);
      return { success: true };
    }
    return { success: false, error: error.message || 'Failed to persist processed update ID.' };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Database error marking update processed.' };
  }
}

/**
 * Delivers an inquiry ticket to the owner chat with diagnostics.
 * Persists and verifies the reply mapping before promising direct-reply capability on the card.
 */
export async function deliverTicketToOwner(
  ticket: TelegramTicketRecord,
  messageObj?: any
): Promise<{
  ok: boolean;
  messageId?: number;
  directRepliesEnabled?: boolean;
  mappingSaved?: boolean;
  ticketUpdated?: boolean;
  error?: string;
}> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    const err = 'TELEGRAM_BOT_TOKEN is not configured on the server.';
    const updRes = await updateTelegramSupportTicket(ticket.ticketRef, {
      deliveryStatus: 'failed',
      lastError: err,
      deliveryAttempts: ticket.deliveryAttempts + 1,
    });
    return {
      ok: false,
      directRepliesEnabled: false,
      mappingSaved: false,
      ticketUpdated: updRes.success,
      error: err,
    };
  }

  const activeAdmins = await getActiveEnrolledAdmins();
  const legacyOwnerChatId = process.env.TELEGRAM_OWNER_CHAT_ID?.trim();
  const isFallback = activeAdmins.length === 0;

  if (activeAdmins.length === 0 && !legacyOwnerChatId) {
    const err = 'No active enrolled admins or TELEGRAM_OWNER_CHAT_ID configured on the server.';
    const updRes = await updateTelegramSupportTicket(ticket.ticketRef, {
      deliveryStatus: 'failed',
      lastError: err,
      deliveryAttempts: ticket.deliveryAttempts + 1,
    });
    return {
      ok: false,
      directRepliesEnabled: false,
      mappingSaved: false,
      ticketUpdated: updRes.success,
      error: err,
    };
  }

  const ownerChatId = isFallback ? legacyOwnerChatId! : String(activeAdmins[0].telegram_user_id);
  ticket.ownerChatId = ownerChatId;

  const safeName = escapeHtml(ticket.customerName);
  const safeUsername = ticket.customerUsername
    ? ` (@${escapeHtml(ticket.customerUsername.replace('@', ''))})`
    : '';
  const safeUserId = escapeHtml(String(ticket.customerUserId || 'N/A'));
  const safeTicketRef = escapeHtml(ticket.ticketRef);
  const safeCategory = escapeHtml(ticket.category || 'Support Inquiry');
  const safeText = escapeHtml(ticket.messageText || '[Attachment / Media Message]');

  const fallbackNotice = isFallback
    ? '\n\n⚠️ <i>[Transitional Notice: Delivered to legacy TELEGRAM_OWNER_CHAT_ID. Enroll admins via /enroll.]</i>'
    : '';

  const cardBodyBase = `📩 <b>New Support Ticket (#${safeTicketRef})</b>
📁 <b>Category:</b> <b>${safeCategory}</b>
👤 <b>Customer:</b> ${safeName}${safeUsername}
🆔 <b>User ID:</b> <code>${safeUserId}</code>
💬 <b>Issue Description:</b>
${safeText}`;

  const siteUrl = getActiveSiteUrl();
  const botHandle = getActiveTelegramBotHandle();

  // Step 1: Send truthful staff alert WITHOUT promising direct replies until mapping is DB-verified
  const initialStaffCardHtml = `${cardBodyBase}${fallbackNotice}

🌐 <a href="${siteUrl}/admin/support">Review in Admin Support Inbox</a>`;

  const ownerCardRes = await sendTelegramMessage(ownerChatId, initialStaffCardHtml, {
    parse_mode: 'HTML',
  });

  if (!ownerCardRes.ok || !ownerCardRes.messageId) {
    let diagnostic = ownerCardRes.description || 'Unknown Telegram delivery failure';
    if (/chat not found/i.test(diagnostic)) {
      diagnostic = `Owner chat not found. The owner must start a private chat with ${botHandle}.`;
    } else if (/blocked/i.test(diagnostic)) {
      diagnostic = 'Bot was blocked by the owner user in Telegram.';
    }

    const updRes = await updateTelegramSupportTicket(ticket.ticketRef, {
      deliveryStatus: 'failed',
      lastError: diagnostic,
      deliveryAttempts: ticket.deliveryAttempts + 1,
    });
    return {
      ok: false,
      directRepliesEnabled: false,
      mappingSaved: false,
      ticketUpdated: updRes.success,
      error: diagnostic,
    };
  }

  const ownerMsgId = ownerCardRes.messageId;

  // Step 2: Forward media if customer attached photo/doc
  if (messageObj && (messageObj.photo || messageObj.document || messageObj.voice || messageObj.video || messageObj.audio)) {
    await copyTelegramMessage(ownerChatId, ticket.customerChatId, messageObj.message_id, {
      reply_to_message_id: ownerMsgId,
    });
  }

  // Step 3: Persist mapping & update ticket status, then verify DB readback before promising direct replies
  const mappingRes = await saveTelegramMapping(ownerMsgId, {
    customer_chat_id: ticket.customerChatId,
    customer_message_id: ticket.customerMessageId,
    customer_name: ticket.customerName,
    customer_user_id: ticket.customerUserId,
    ticket_ref: ticket.ticketRef,
  });

  const ticketUpdateRes = await updateTelegramSupportTicket(ticket.ticketRef, {
    deliveryStatus: 'delivered',
    ownerChatId,
    ownerMessageId: String(ownerMsgId),
    deliveredAt: new Date().toISOString(),
    lastError: mappingRes.success ? null : `Direct reply mapping failed: ${mappingRes.error || 'unknown error'}`,
    deliveryAttempts: ticket.deliveryAttempts + 1,
  });

  const verifiedMapping = mappingRes.success ? await fetchTelegramMappingFromDb(ownerMsgId) : null;
  const mappingVerified = Boolean(
    mappingRes.success &&
      verifiedMapping &&
      verifiedMapping.ticket_ref === ticket.ticketRef &&
      String(verifiedMapping.customer_chat_id) === String(ticket.customerChatId)
  );

  if (mappingVerified) {
    // Now that persistence is verified in DB, update card to enable direct-reply instructions
    const directReplyCardHtml = `${cardBodyBase}${fallbackNotice}

👉 <i>Reply directly to this card to deliver your response to the customer.</i>`;
    await editTelegramMessageText(ownerChatId, ownerMsgId, directReplyCardHtml, {
      parse_mode: 'HTML',
    });

    // Broadcast notification card to additional active enrolled admins
    if (!isFallback && activeAdmins.length > 1) {
      for (let i = 1; i < activeAdmins.length; i++) {
        await sendTelegramMessage(String(activeAdmins[i].telegram_user_id), initialStaffCardHtml, {
          parse_mode: 'HTML',
        }).catch(() => {});
      }
    }

    return {
      ok: true,
      messageId: ownerMsgId,
      directRepliesEnabled: true,
      mappingSaved: true,
      ticketUpdated: ticketUpdateRes.success,
      error: ticketUpdateRes.success ? undefined : ticketUpdateRes.error,
    };
  }

  // Mapping persistence failed or could not be verified: keep card free of direct-reply promises & inform staff truthfully
  const noReplyCardHtml = `${cardBodyBase}${fallbackNotice}

⚠️ <b>Direct Replies Unavailable:</b> Reply mapping could not be verified in database. Please reply via <a href="${siteUrl}/admin/support">Admin Support Inbox</a>.`;
  await editTelegramMessageText(ownerChatId, ownerMsgId, noReplyCardHtml, {
    parse_mode: 'HTML',
  });

  return {
    ok: true,
    messageId: ownerMsgId,
    directRepliesEnabled: false,
    mappingSaved: false,
    ticketUpdated: ticketUpdateRes.success,
    error: mappingRes.error || 'Owner reply mapping could not be verified in database.',
  };
}

/**
 * Acknowledges the customer with verified ticket reference and support links
 */
export async function sendCustomerAcknowledgment(
  customerChatId: number | string,
  ticketRef: string,
  deliverySuccess: boolean,
  categoryOrReplyTo?: string | number,
  replyToMessageId?: number
): Promise<{ ok: boolean; messageId?: number }> {
  let category = 'General Support';
  let resolvedReplyTo = replyToMessageId;

  if (typeof categoryOrReplyTo === 'number') {
    resolvedReplyTo = categoryOrReplyTo;
  } else if (typeof categoryOrReplyTo === 'string') {
    category = categoryOrReplyTo;
  }

  let messageText = '';
  const safeRef = escapeHtml(ticketRef);
  const safeCat = escapeHtml(category);
  const siteUrl = getActiveSiteUrl();

  if (deliverySuccess) {
    messageText = `Thank you for contacting DocuNexa Support! Your message has been received and forwarded to our support team. Our human support team will review and reply as soon as possible.

Ticket: #${safeRef}
Category: ${safeCat}
🌐 Support: ${siteUrl}/support`;
  } else {
    messageText = `Your support ticket has been recorded in our system. Notification delivery is currently being retried.

Ticket: #${safeRef}
Category: ${safeCat}
🌐 Support Center: ${siteUrl}/support`;
  }

  const res = await sendTelegramMessage(customerChatId, messageText, {
    parse_mode: 'HTML',
    reply_to_message_id: resolvedReplyTo,
    reply_markup: {
      inline_keyboard: [
        [{ text: '🔍 Check Ticket Status', callback_data: `check_ticket_${safeRef}` }],
        [{ text: '🎟️ Web Support Center', url: `${siteUrl}/support` }],
      ],
    },
  });

  return { ok: res.ok, messageId: res.messageId };
}

/**
 * Delivers website support ticket alerts to owner
 */
export async function notifyOwnerOfWebsiteTicket(ticket: {
  ticketId: string;
  name: string;
  email: string;
  category: string;
  subject: string;
  message: string;
}): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return false;

  const activeAdmins = await getActiveEnrolledAdmins();
  const legacyOwnerChatId = process.env.TELEGRAM_OWNER_CHAT_ID?.trim();
  const isFallback = activeAdmins.length === 0;

  const targetChatIds: string[] = isFallback
    ? (legacyOwnerChatId ? [legacyOwnerChatId] : [])
    : activeAdmins.map((a) => String(a.telegram_user_id));

  if (targetChatIds.length === 0) return false;

  const siteUrl = getActiveSiteUrl();
  const safeTicketId = escapeHtml(ticket.ticketId);
  const safeCategory = escapeHtml(ticket.category);
  const safeName = escapeHtml(ticket.name);
  const safeEmail = escapeHtml(ticket.email);
  const safeSubject = escapeHtml(ticket.subject);
  const safeMessage = escapeHtml(ticket.message);

  const fallbackNotice = isFallback
    ? '\n\n⚠️ <i>[Transitional Notice: Delivered to legacy TELEGRAM_OWNER_CHAT_ID. Enroll staff via /enroll.]</i>'
    : '';

  const notificationHtml = `🌐 <b>New Website Support Ticket</b>
🔖 <b>Ticket ID</b>: <code>${safeTicketId}</code>
📁 <b>Category</b>: <b>${safeCategory}</b>
👤 <b>User</b>: ${safeName} (${safeEmail})
📌 <b>Subject</b>: ${safeSubject}

📝 <b>Message</b>:
${safeMessage}${fallbackNotice}

🔗 <a href="${siteUrl}/admin/support">Review &amp; Respond in Admin Inbox</a>`;

  let anySuccess = false;
  for (const chatId of targetChatIds) {
    const result = await sendTelegramMessage(chatId, notificationHtml, {
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: '📂 Open Admin Support Inbox', url: `${siteUrl}/admin/support` }],
        ],
      },
    });
    if (result.ok) anySuccess = true;
  }

  return anySuccess;
}

/**
 * Retries undelivered tickets from the outbox
 */
export async function retryFailedTelegramNotifications(): Promise<{
  attempted: number;
  succeeded: number;
  failed: number;
  results: Array<{ ticketRef: string; ok: boolean; error?: string }>;
}> {
  const tickets = await listRecentTelegramTickets(50);
  const pendingOrFailed = tickets.filter(
    (t) => t.deliveryStatus === 'pending' || t.deliveryStatus === 'failed'
  );

  let succeeded = 0;
  let failed = 0;
  const results: Array<{ ticketRef: string; ok: boolean; error?: string }> = [];

  for (const t of pendingOrFailed) {
    const res = await deliverTicketToOwner(t);
    if (res.ok) {
      succeeded++;
      results.push({ ticketRef: t.ticketRef, ok: true });
    } else {
      failed++;
      results.push({ ticketRef: t.ticketRef, ok: false, error: res.error });
    }
  }

  return { attempted: pendingOrFailed.length, succeeded, failed, results };
}

/**
 * Constant-time comparison for incoming webhook secret tokens.
 * Mitigates timing side-channel attacks on secret verification.
 */
export function timingSafeSecretEquals(
  provided?: string | null,
  expected?: string | null
): boolean {
  if (!provided || !expected) return false;
  const providedBuf = Buffer.from(provided, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (providedBuf.length !== expectedBuf.length) {
    // Perform dummy timing-safe comparison against itself to equalize timing profile across lengths
    try {
      crypto.timingSafeEqual(expectedBuf, expectedBuf);
    } catch {}
    return false;
  }
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

/**
 * Main Webhook Dispatcher
 * Implements: Secret verification, idempotency, rate limiting, interactive complaint wizard,
 * NVIDIA AI PDF specialist responses, callback queries, and owner bidirectional routing.
 */
export async function handleTelegramWebhookUpdate(
  update: any,
  secretTokenHeader?: string | null
): Promise<{ ok: boolean; handled: string; ticketRef?: string; error?: string }> {
  // 1. Verify Secret Token (Fail-Closed, Timing-Safe)
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!expectedSecret || expectedSecret.length === 0) {
    return {
      ok: false,
      handled: 'rejected',
      error: 'TELEGRAM_WEBHOOK_SECRET is not configured on the server. Incoming updates rejected.',
    };
  }

  if (!timingSafeSecretEquals(secretTokenHeader, expectedSecret)) {
    return {
      ok: false,
      handled: 'rejected',
      error: 'Invalid or missing X-Telegram-Bot-Api-Secret-Token',
    };
  }

  // 1b. Verify Environment & Bot Identity pairing before processing webhook update
  const auth = await assertTelegramDispatchAuthorized();
  if (!auth.ok) {
    console.error('[tg-webhook] Rejected incoming update due to environment guard failure:', auth.error);
    return {
      ok: false,
      handled: 'rejected',
      error: auth.error,
    };
  }

  // 2. Validate update structure
  if (!update || typeof update !== 'object') {
    return { ok: true, handled: 'ignored_invalid_payload' };
  }

  const updateId = update.update_id;
  if (!updateId) {
    return { ok: true, handled: 'ignored_no_update_id' };
  }

  // 3. Idempotency Check
  const alreadyProcessed = await isTelegramUpdateProcessed(updateId);
  if (alreadyProcessed) {
    return { ok: true, handled: 'duplicate_ignored' };
  }

  // ---------------------------------------------------------------------------
  // A. CALLBACK QUERY HANDLING (Inline Button Clicks)
  // ---------------------------------------------------------------------------
  if (update.callback_query) {
    const cb = update.callback_query;
    const cbId = cb.id;

    // Reject or safely ignore customer interactions unless originating chat is private
    if (!cb.message?.chat || cb.message.chat.type !== 'private') {
      await answerTelegramCallbackQuery(cbId, 'DocuNexa support is only available in private chat.');
      await markTelegramUpdateProcessed(updateId);
      return { ok: true, handled: 'ignored_non_private_chat' };
    }

    const cbData = (cb.data || '').trim();
    const cbChatId = cb.message.chat.id;
    const cbUser = cb.from;

    await answerTelegramCallbackQuery(cbId);

    if (cbData === 'action_ask_ai') {
      await sendTelegramMessage(
        cbChatId,
        `🤖 <b>DocuNexa AI Assistant Ready!</b>\n\nI can help you choose the right PDF tool, explain how to split textbooks with PDF Unit Cutter, diagnose file errors, or answer questions.\n\n👉 <i>Simply type your question here in English!</i>`,
        { parse_mode: 'HTML' }
      );
      await markTelegramUpdateProcessed(updateId);
      return { ok: true, handled: 'callback_ask_ai' };
    }

    if (cbData === 'action_tools') {
      const siteUrl = getActiveSiteUrl();
      const topics = getTelegramFaqTopics(siteUrl);
      await sendTelegramMessage(cbChatId, topics.tools, {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🛠️ Open All PDF Tools', url: `${siteUrl}/tools` }],
            [{ text: '✂️ PDF Unit Cutter', url: `${siteUrl}/tools/pdf-unit-cutter` }],
          ],
        },
      });
      await markTelegramUpdateProcessed(updateId);
      return { ok: true, handled: 'callback_tools' };
    }

    if (cbData === 'action_unitcutter') {
      const siteUrl = getActiveSiteUrl();
      const topics = getTelegramFaqTopics(siteUrl);
      await sendTelegramMessage(cbChatId, topics.unitcutter, {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '✂️ Launch PDF Unit Cutter', url: `${siteUrl}/tools/pdf-unit-cutter` }],
            [{ text: '⚠️ Report a Cutter Issue', callback_data: 'complaint_cat_unitcutter' }],
          ],
        },
      });
      await markTelegramUpdateProcessed(updateId);
      return { ok: true, handled: 'callback_unitcutter' };
    }

    if (cbData === 'action_complaint') {
      startComplaintFlow(cbChatId);
      await sendTelegramMessage(
        cbChatId,
        `📝 <b>Submit a Complaint or Bug Report</b>\n\nPlease select the category that best describes your issue:`,
        { parse_mode: 'HTML', reply_markup: getComplaintCategoryKeyboard() }
      );
      await markTelegramUpdateProcessed(updateId);
      return { ok: true, handled: 'callback_complaint_start' };
    }

    if (cbData === 'action_support') {
      const siteUrl = getActiveSiteUrl();
      const topics = getTelegramFaqTopics(siteUrl);
      await sendTelegramMessage(cbChatId, topics.support, {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '📝 Submit Support Ticket', callback_data: 'action_complaint' }],
            [{ text: '🎟️ Web Support Center', url: `${siteUrl}/support` }],
          ],
        },
      });
      await markTelegramUpdateProcessed(updateId);
      return { ok: true, handled: 'callback_support' };
    }

    if (cbData === 'action_privacy') {
      const siteUrl = getActiveSiteUrl();
      await sendTelegramMessage(cbChatId, getPrivacyDisclosure(siteUrl, getActiveTelegramBotHandle()), {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🛡️ Security Architecture', url: `${siteUrl}/security` }],
          ],
        },
      });
      await markTelegramUpdateProcessed(updateId);
      return { ok: true, handled: 'callback_privacy' };
    }

    if (cbData === 'action_cancel') {
      clearActiveFlow(cbChatId);
      clearUserMemory(cbChatId);
      await sendTelegramMessage(
        cbChatId,
        `❌ Operation cancelled. Conversation context and active flows have been reset.`,
        { parse_mode: 'HTML', reply_markup: getMainNavigationKeyboard() }
      );
      await markTelegramUpdateProcessed(updateId);
      return { ok: true, handled: 'callback_cancel' };
    }

    // Category button in complaint wizard
    if (cbData.startsWith('complaint_cat_')) {
      const catMap: Record<string, string> = {
        complaint_cat_unitcutter: 'PDF Unit Cutter problem',
        complaint_cat_pdftool: 'PDF tool problem',
        complaint_cat_account: 'Account or login problem',
        complaint_cat_payment: 'Payment or subscription issue',
        complaint_cat_bug: 'Bug report',
        complaint_cat_feature: 'Feature request',
        complaint_cat_other: 'Other complaint',
      };
      const catName = catMap[cbData] || 'Other complaint';

      updateActiveFlow(cbChatId, {
        step: 'awaiting_description',
        category: catName,
      });

      await sendTelegramMessage(
        cbChatId,
        `Selected Category: <b>${escapeHtml(catName)}</b>\n\n📝 Please describe what happened, any error messages you received, or the tool you were using. You can also attach a screenshot!`,
        {
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [[{ text: '❌ Cancel', callback_data: 'action_cancel' }]],
          },
        }
      );
      await markTelegramUpdateProcessed(updateId);
      return { ok: true, handled: 'callback_category_selected' };
    }

    // Check ticket callback
    if (cbData.startsWith('check_ticket_')) {
      const ticketRef = cbData.replace('check_ticket_', '').trim();
      const ticket = await getTelegramSupportTicket(ticketRef);
      if (ticket) {
        const adminAuth = await getAuthorizedAdmin(cbChatId);
        const isOwner = adminAuth.isAuthorized;
        const isCreator = String(ticket.customerChatId) === String(cbChatId) ||
          (ticket.customerUserId && String(ticket.customerUserId) === String(update.callback_query?.from?.id));

        if (!isOwner && !isCreator) {
          await answerTelegramCallbackQuery(cbId, '🔒 You are not authorized to view this ticket.');
          await sendTelegramMessage(
            cbChatId,
            `🔒 <b>Access Denied:</b> Support ticket <code>#${escapeHtml(ticketRef)}</code> belongs to another customer account. You may only view tickets you created.`,
            { parse_mode: 'HTML' }
          );
          await markTelegramUpdateProcessed(updateId);
          return { ok: true, handled: 'callback_check_ticket_unauthorized' };
        }

        const statusIcon = ticket.deliveryStatus === 'delivered' ? '✅' : '⏳';
        await sendTelegramMessage(
          cbChatId,
          `🔖 <b>Ticket Status for #${escapeHtml(ticket.ticketRef)}</b>\n• Category: <b>${escapeHtml(ticket.category || 'General')}</b>\n• Delivery Status: ${statusIcon} <b>${ticket.deliveryStatus}</b>\n• Created: ${new Date(ticket.createdAt).toLocaleString()}\n\nOur human support team reviews tickets continuously.`,
          { parse_mode: 'HTML' }
        );
      } else {
        await sendTelegramMessage(
          cbChatId,
          `Ticket <code>#${escapeHtml(ticketRef)}</code> was not found. Please verify the code or check ${getActiveSiteUrl()}/support`,
          { parse_mode: 'HTML' }
        );
      }
      await markTelegramUpdateProcessed(updateId);
      return { ok: true, handled: 'callback_check_ticket' };
    }

    await markTelegramUpdateProcessed(updateId);
    return { ok: true, handled: 'callback_ignored' };
  }

  // ---------------------------------------------------------------------------
  // B. MESSAGE HANDLING
  // ---------------------------------------------------------------------------
  const message = update.message || update.edited_message;
  if (!message || !message.chat) {
    return { ok: true, handled: 'ignored_no_message' };
  }

  // Reject or safely ignore customer interactions unless originating chat is private
  if (message.chat.type !== 'private') {
    await markTelegramUpdateProcessed(updateId);
    return { ok: true, handled: 'ignored_non_private_chat' };
  }

  const chatId = message.chat.id;
  const senderId = String(chatId);
  const rawText = (message.text || '').trim();
  const firstWord = rawText.split(/\s+/)[0] || '';
  const command = stripTelegramCommandSuffix(firstWord);

  // Check for /enroll command first (accessible prior to administrator binding)
  if (command === 'enroll') {
    const token = rawText.slice(firstWord.length).trim();
    const enrollmentRes = await processAdminTelegramEnrollment(
      token,
      message.from?.id || chatId,
      message.from?.username
    );
    await sendTelegramMessage(chatId, enrollmentRes.message, { parse_mode: 'HTML' });
    await markTelegramUpdateProcessed(updateId);
    return { ok: enrollmentRes.success, handled: 'admin_enrollment_attempt' };
  }

  const adminAuth = await getAuthorizedAdmin(chatId);
  const isOwner = adminAuth.isAuthorized;

  // ---------------------------------------------------------------------------
  // C. OWNER ACTIONS (Admin commands & bidirectional replies)
  // ---------------------------------------------------------------------------
  if (isOwner) {
    const replyToMessage = message.reply_to_message;

    // C1. Owner replies directly to a customer message card
    if (replyToMessage) {
      const targetMessageId = replyToMessage.message_id;
      const mapping = await getTelegramMapping(targetMessageId);

      if (mapping) {
        let sent = false;
        let deliveryErr: string | undefined;

        const outboxKey = `tg_reply_${updateId}_${mapping.ticket_ref}`;
        let supportReplyHtml = '';

        if (message.text) {
          supportReplyHtml = `💬 <b>DocuNexa Support Reply:</b>\n\n${escapeHtml(message.text)}\n\n<i>Ticket Ref: #${escapeHtml(mapping.ticket_ref)}</i>`;
        }

        // 1. Enqueue into durable telegram_outbox
        const enqueueRes = await enqueueTelegramOutboxMessage({
          idempotencyKey: outboxKey,
          chatId: mapping.customer_chat_id,
          actionType: message.text ? 'send_message' : 'copy_message',
          payload: message.text
            ? {
                text: supportReplyHtml,
                parse_mode: 'HTML',
                reply_to_message_id: mapping.customer_message_id,
              }
            : {
                from_chat_id: message.chat.id,
                message_id: message.message_id,
                reply_to_message_id: mapping.customer_message_id,
              },
          updateId: String(updateId),
        });

        // 2. Immediate flush via outbox leaser (or direct fallback if outbox table is bypassed)
        if (enqueueRes.success) {
          const flushSummary = await processTelegramOutboxBatch({ batchSize: 5 });
          const item = flushSummary.details.find((d) => d.id === enqueueRes.outboxId);
          if (item?.status === 'sent') {
            sent = true;
          } else if (item?.status === 'failed' || item?.status === 'dead_letter') {
            sent = false;
            deliveryErr = item.error;
          } else if (flushSummary.leased === 0) {
            // Outbox leaser did not lease the item (e.g. environment without outbox RPC)
            // Dispatch directly to ensure delivery
            if (message.text) {
              const res = await sendTelegramMessage(mapping.customer_chat_id, supportReplyHtml, {
                parse_mode: 'HTML',
                reply_to_message_id: mapping.customer_message_id,
              });
              sent = res.ok;
              deliveryErr = res.description;
            } else {
              const res = await copyTelegramMessage(
                mapping.customer_chat_id,
                message.chat.id,
                message.message_id,
                { reply_to_message_id: mapping.customer_message_id }
              );
              sent = res.ok;
              deliveryErr = res.description;
            }
          } else {
            // Still pending in queue or claimed by concurrent worker
            sent = true;
          }
        } else {
          // Direct delivery fallback
          if (message.text) {
            const res = await sendTelegramMessage(mapping.customer_chat_id, supportReplyHtml, {
              parse_mode: 'HTML',
              reply_to_message_id: mapping.customer_message_id,
            });
            sent = res.ok;
            deliveryErr = res.description;
          } else {
            const res = await copyTelegramMessage(
              mapping.customer_chat_id,
              message.chat.id,
              message.message_id,
              { reply_to_message_id: mapping.customer_message_id }
            );
            sent = res.ok;
            deliveryErr = res.description;
          }
        }

        if (sent) {
          await sendTelegramMessage(
            chatId,
            `✅ <b>Reply delivered to customer</b> (Ticket #${escapeHtml(mapping.ticket_ref)}).`,
            { reply_to_message_id: message.message_id, parse_mode: 'HTML' }
          );
          await markTelegramUpdateProcessed(updateId);
          return { ok: true, handled: 'owner_reply_delivered' };
        } else {
          let userNotice = deliveryErr || 'User may have blocked the bot';
          if (/blocked/i.test(userNotice)) userNotice = 'Customer has blocked the bot.';
          await sendTelegramMessage(
            chatId,
            `❌ <b>Failed to deliver reply to customer.</b>\nReason: ${escapeHtml(userNotice)}`,
            { reply_to_message_id: message.message_id, parse_mode: 'HTML' }
          );
          await markTelegramUpdateProcessed(updateId);
          return { ok: false, handled: 'owner_delivery_failed' };
        }
      } else {
        await sendTelegramMessage(
          chatId,
          `⚠️ <b>Could not locate customer ticket for this message.</b>\nReplies must be sent directly to forwarded customer support cards.`,
          { reply_to_message_id: message.message_id, parse_mode: 'HTML' }
        );
        await markTelegramUpdateProcessed(updateId);
        return { ok: true, handled: 'owner_mapping_not_found' };
      }
    }

    // C2. Owner Commands
    if (command === 'owner_status') {
      const webhookInfo = await getTelegramWebhookInfo();
      const recentTickets = await listRecentTelegramTickets(20);
      const pendingCount = recentTickets.filter(
        (t) => t.deliveryStatus === 'pending' || t.deliveryStatus === 'failed'
      ).length;
      const siteUrl = getActiveSiteUrl();
      const activeHandle = getActiveTelegramBotHandle();

      let authStatusLine = '• Staff Status: <b>Enrolled Active Admin</b>';
      if (adminAuth.isLegacyOwnerFallback) {
        authStatusLine = '• Staff Status: <b>⚠️ Transitional Legacy Fallback</b> (TELEGRAM_OWNER_CHAT_ID)\n  <i>Note: Enroll with /enroll &lt;token&gt; to bind cryptographic identity.</i>';
      } else if (adminAuth.adminUserId) {
        authStatusLine = `• Staff Status: <b>Verified Admin</b> (ID: <code>${escapeHtml(adminAuth.adminUserId)}</code>)`;
      }

      const statusCardHtml = `📊 <b>DocuNexa Staff Console Status</b>
• Bot Handle: <b>${escapeHtml(activeHandle)}</b>
• Token Active: <b>Yes</b>
${authStatusLine}
• Webhook Configured: <b>${webhookInfo.configured ? 'Active' : 'Not Set'}</b>
• Pending Updates: <b>${webhookInfo.info?.pendingUpdateCount || 0}</b>
• Pending Outbox: <b>${pendingCount}</b>
• AI Engine: <b>NVIDIA (${escapeHtml(process.env.NVIDIA_MODEL || 'nemotron')})</b>
• Live Domain: ${escapeHtml(siteUrl)}

🔗 <a href="${siteUrl}/admin/support">Open Admin Support Inbox</a>`;

      await sendTelegramMessage(chatId, statusCardHtml, { parse_mode: 'HTML' });
      await markTelegramUpdateProcessed(updateId);
      return { ok: true, handled: 'owner_status_command' };
    }

    if (command === 'testnotify') {
      const testPingHtml = `🔔 <b>DocuNexa Owner Notification Test</b>\n✅ Owner chat routing is operational!\nTimestamp: <code>${new Date().toISOString()}</code>`;
      const res = await sendTelegramMessage(chatId, testPingHtml, { parse_mode: 'HTML' });
      await markTelegramUpdateProcessed(updateId);
      return { ok: res.ok, handled: 'owner_test_notification' };
    }

    if (command === 'inbox') {
      const recentTickets = await listRecentTelegramTickets(10);
      if (recentTickets.length === 0) {
        await sendTelegramMessage(chatId, `📥 <b>Support Inbox:</b>\nNo recent customer tickets recorded.`, { parse_mode: 'HTML' });
      } else {
        const lines = recentTickets.map((t) => {
          const statusIcon = t.deliveryStatus === 'delivered' ? '✅' : t.deliveryStatus === 'failed' ? '❌' : '⏳';
          return `${statusIcon} <code>#${escapeHtml(t.ticketRef)}</code> [${escapeHtml(t.category || 'General')}]: <i>${escapeHtml((t.messageText || '').slice(0, 35))}</i> (${t.deliveryStatus})`;
        });
        const inboxHtml = `📥 <b>Recent Support Inbox (Last ${recentTickets.length}):</b>\n\n${lines.join('\n')}\n\n👉 <i>Retry: /resend TICKET_REF</i>`;
        await sendTelegramMessage(chatId, inboxHtml, { parse_mode: 'HTML' });
      }
      await markTelegramUpdateProcessed(updateId);
      return { ok: true, handled: 'owner_inbox_command' };
    }

    if (command === 'resend') {
      const targetRef = rawText.split(/\s+/)[1]?.replace(/^#/, '').trim();
      if (!targetRef) {
        await sendTelegramMessage(chatId, `⚠️ Usage: <code>/resend TICKET_REF</code>`, { parse_mode: 'HTML' });
      } else {
        const ticket = await getTelegramSupportTicket(targetRef);
        if (!ticket) {
          await sendTelegramMessage(chatId, `❌ Ticket <code>#${escapeHtml(targetRef)}</code> not found.`, { parse_mode: 'HTML' });
        } else {
          const res = await deliverTicketToOwner(ticket);
          if (res.ok) {
            await sendTelegramMessage(chatId, `✅ Resent ticket <code>#${escapeHtml(targetRef)}</code> to owner.`, { parse_mode: 'HTML' });
          } else {
            await sendTelegramMessage(chatId, `❌ Failed to resend: ${escapeHtml(res.error || 'Unknown error')}`, { parse_mode: 'HTML' });
          }
        }
      }
      await markTelegramUpdateProcessed(updateId);
      return { ok: true, handled: 'owner_resend_command' };
    }

    if (command === 'help') {
      const ownerHelpHtml = `🛠️ <b>DocuNexa Staff Support Guide:</b>
• <b>Reply:</b> Tap <i>Reply</i> directly on any support card.
• <b>/owner_status:</b> Live bot health &amp; staff identity status.
• <b>/testnotify:</b> Notification ping test.
• <b>/inbox:</b> View recent support tickets.
• <b>/resend &lt;REF&gt;:</b> Retry failed ticket delivery.
• <b>/enroll &lt;token&gt;:</b> Complete administrator verification.`;
      await sendTelegramMessage(chatId, ownerHelpHtml, { parse_mode: 'HTML' });
      await markTelegramUpdateProcessed(updateId);
      return { ok: true, handled: 'owner_help_command' };
    }

    await sendTelegramMessage(
      chatId,
      `💡 <b>DocuNexa Staff Console:</b>\nTo reply to a customer, tap <b>Reply</b> directly on their message card.\nType <b>/help</b> for staff commands.`,
      { parse_mode: 'HTML' }
    );
    await markTelegramUpdateProcessed(updateId);
    return { ok: true, handled: 'owner_guidance' };
  }

  // ---------------------------------------------------------------------------
  // D. CUSTOMER RATE LIMIT CHECK
  // ---------------------------------------------------------------------------
  const rateLimit = checkUserRateLimit(chatId);
  if (!rateLimit.allowed) {
    await sendTelegramMessage(
      chatId,
      `⚠️ <b>Rate limit reached.</b> Please wait ${rateLimit.retryAfterSeconds || 10} seconds before sending another message.`,
      { parse_mode: 'HTML' }
    );
    await markTelegramUpdateProcessed(updateId);
    return { ok: true, handled: 'rate_limited' };
  }

  // ---------------------------------------------------------------------------
  // E. CUSTOMER ACTIONS (Slash Commands & Interactive Wizard)
  // ---------------------------------------------------------------------------
  const customerName = [message.from?.first_name, message.from?.last_name].filter(Boolean).join(' ') || 'Customer';
  const customerUsername = message.from?.username ? `@${message.from.username}` : '';
  const customerUserId = message.from?.id ? String(message.from.id) : senderId;

  // E1. Check if user is currently inside an active Complaint Wizard flow
  const activeFlow = getActiveFlow(chatId);
  if (activeFlow && activeFlow.step === 'awaiting_description') {
    const hasMedia = Boolean(message.photo || message.document || message.voice || message.video || message.audio);
    let mediaType: string | undefined;
    if (message.photo) mediaType = 'photo';
    else if (message.document) mediaType = 'document';
    else if (message.voice) mediaType = 'voice';
    else if (message.video) mediaType = 'video';
    else if (message.audio) mediaType = 'audio';

    const ticketRef = generateTicketRefForUpdate(updateId);
    const category = activeFlow.category || 'Other complaint';

    const ticketRecord: TelegramTicketRecord = {
      ticketRef,
      updateId: String(updateId),
      customerChatId: chatId,
      customerMessageId: message.message_id,
      customerUserId,
      customerName,
      customerUsername,
      messageText: rawText || (hasMedia ? `[Customer attached ${mediaType}]` : '[Complaint Message]'),
      category,
      ticketStatus: 'open',
      hasMedia,
      mediaType,
      deliveryStatus: 'pending',
      deliveryAttempts: 0,
      customerAcknowledged: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await saveTelegramSupportTicket(ticketRecord);
    if (!saveRes.success) {
      const siteUrl = getActiveSiteUrl();
      await sendTelegramMessage(
        chatId,
        `⚠️ <b>Service Alert:</b> We encountered a temporary database connectivity issue saving your support ticket.

Your request was not durably recorded. Please retry sending your message in a few moments, or reach our human team directly at support@docunexa.pro.et or <a href="${siteUrl}/support">${siteUrl}/support</a>.`,
        {
          parse_mode: 'HTML',
          reply_to_message_id: message.message_id,
          reply_markup: {
            inline_keyboard: [
              [{ text: '🔄 Retry Ticket Submission', callback_data: 'action_complaint' }],
              [{ text: '🎟️ Web Support Center', url: `${siteUrl}/support` }],
            ],
          },
        }
      );
      // Do NOT mark update as processed on failure so Telegram's webhook retries can reliably reconcile the ticket.
      return { ok: false, handled: 'complaint_ticket_db_save_failed', error: saveRes.error };
    }

    const effectiveTicket = saveRes.ticket || ticketRecord;
    const effectiveRef = saveRes.ticketRef || effectiveTicket.ticketRef;

    let deliveryOk = effectiveTicket.deliveryStatus === 'delivered';
    if (!(saveRes.deduplicated && deliveryOk)) {
      const deliveryResult = await deliverTicketToOwner(effectiveTicket, message);
      deliveryOk = deliveryResult.ok;
    }

    if (!(saveRes.deduplicated && effectiveTicket.customerAcknowledged)) {
      const ackRes = await sendCustomerAcknowledgment(
        chatId,
        effectiveRef,
        deliveryOk,
        effectiveTicket.category || category,
        message.message_id
      );
      if (ackRes.ok) {
        const ackUpd = await updateTelegramSupportTicket(effectiveRef, { customerAcknowledged: true });
        if (!ackUpd.success) {
          console.warn('[tg-webhook] Failed to persist customerAcknowledged flag:', ackUpd.error);
        }
      }
    }

    clearActiveFlow(chatId);
    await markTelegramUpdateProcessed(updateId);

    return {
      ok: true,
      handled: saveRes.deduplicated
        ? 'complaint_ticket_deduplicated'
        : deliveryOk
          ? 'complaint_ticket_forwarded'
          : 'complaint_ticket_saved_pending',
      ticketRef: effectiveRef,
    };
  }

  // E2. Check automated slash commands
  const commandReply = getTelegramReplyForText(rawText);
  if (commandReply && commandReply.isCommand) {
    if (commandReply.commandName === 'start') {
      // Send branded photo with welcome caption and inline keyboard
      const photoRes = await sendTelegramPhoto(chatId, getActiveWelcomeImageUrl(), {
        caption: TELEGRAM_WELCOME_MESSAGE,
        parse_mode: 'HTML',
        reply_markup: getMainNavigationKeyboard(),
      });

      if (!photoRes.ok) {
        // Fallback to text message if photo fails
        await sendTelegramMessage(chatId, TELEGRAM_WELCOME_MESSAGE, {
          parse_mode: 'HTML',
          reply_markup: getMainNavigationKeyboard(),
        });
      }

      await markTelegramUpdateProcessed(updateId);
      return { ok: true, handled: 'customer_welcome_experience' };
    }

    if (commandReply.commandName === 'cancel') {
      clearActiveFlow(chatId);
      clearUserMemory(chatId);
      await sendTelegramMessage(chatId, commandReply.text, {
        parse_mode: 'HTML',
        reply_markup: getMainNavigationKeyboard(),
      });
      await markTelegramUpdateProcessed(updateId);
      return { ok: true, handled: 'customer_cancel_command' };
    }

    if (commandReply.commandName === 'ticket' && commandReply.commandArg) {
      const ticketRef = commandReply.commandArg.replace(/^#/, '').trim();
      const ticket = await getTelegramSupportTicket(ticketRef);
      if (ticket) {
        const isCreator = String(ticket.customerChatId) === String(chatId) ||
          (ticket.customerUserId && String(ticket.customerUserId) === String(message.from?.id));

        if (!isOwner && !isCreator) {
          await sendTelegramMessage(
            chatId,
            `🔒 <b>Access Denied:</b> Support ticket <code>#${escapeHtml(ticketRef)}</code> belongs to another customer account. You may only view tickets you created.`,
            { parse_mode: 'HTML' }
          );
          await markTelegramUpdateProcessed(updateId);
          return { ok: true, handled: 'customer_ticket_unauthorized' };
        }

        const statusIcon = ticket.deliveryStatus === 'delivered' ? '✅' : '⏳';
        await sendTelegramMessage(
          chatId,
          `🔖 <b>Ticket Status for #${escapeHtml(ticket.ticketRef)}</b>
• <b>Category:</b> ${escapeHtml(ticket.category || 'General')}
• <b>Delivery Status:</b> ${statusIcon} <b>${ticket.deliveryStatus}</b>
• <b>Created:</b> ${new Date(ticket.createdAt).toLocaleString()}

Our support team reviews customer tickets continuously.`,
          {
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [[{ text: '🎟️ Support Center', url: `${getActiveSiteUrl()}/support` }]],
            },
          }
        );
      } else {
        await sendTelegramMessage(
          chatId,
          `❌ Support ticket <code>#${escapeHtml(ticketRef)}</code> was not found in our database. Please double-check your code or contact support.`,
          { parse_mode: 'HTML' }
        );
      }
      await markTelegramUpdateProcessed(updateId);
      return { ok: true, handled: 'customer_ticket_lookup' };
    }

    await sendTelegramMessage(chatId, commandReply.text, {
      parse_mode: 'HTML',
      reply_markup: commandReply.replyMarkup,
    });
    await markTelegramUpdateProcessed(updateId);
    return { ok: true, handled: 'customer_command_reply' };
  }

  // ---------------------------------------------------------------------------
  // F. ORDINARY TEXT: NVIDIA AI PDF SPECIALIST & SUPPORT INQUIRIES
  // ---------------------------------------------------------------------------
  if (!rawText && (message.photo || message.document || message.voice)) {
    const ticketRef = generateTicketRefForUpdate(updateId);
    const mediaType = message.photo ? 'photo' : message.document ? 'document' : 'media';

    const ticketRecord: TelegramTicketRecord = {
      ticketRef,
      updateId: String(updateId),
      customerChatId: chatId,
      customerMessageId: message.message_id,
      customerUserId,
      customerName,
      customerUsername,
      messageText: `[Customer attached ${mediaType}]`,
      category: 'Other complaint',
      ticketStatus: 'open',
      hasMedia: true,
      mediaType,
      deliveryStatus: 'pending',
      deliveryAttempts: 0,
      customerAcknowledged: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await saveTelegramSupportTicket(ticketRecord);
    if (!saveRes.success) {
      await sendTelegramMessage(
        chatId,
        `⚠️ <b>Service Alert:</b> We encountered a temporary database connectivity issue saving your file attachment ticket. Please retry sending the file or contact support directly at support@docunexa.pro.et.`,
        {
          parse_mode: 'HTML',
          reply_to_message_id: message.message_id,
          reply_markup: {
            inline_keyboard: [
              [{ text: '🎟️ Web Support Center', url: `${getActiveSiteUrl()}/support` }],
            ],
          },
        }
      );
      // Do NOT mark update as processed on failure so Telegram's webhook retries can reliably reconcile the ticket.
      return { ok: false, handled: 'media_ticket_db_save_failed', error: saveRes.error };
    }

    const effectiveTicket = saveRes.ticket || ticketRecord;
    const effectiveRef = saveRes.ticketRef || effectiveTicket.ticketRef;

    let deliveryOk = effectiveTicket.deliveryStatus === 'delivered';
    if (!(saveRes.deduplicated && deliveryOk)) {
      const deliveryRes = await deliverTicketToOwner(effectiveTicket, message);
      deliveryOk = deliveryRes.ok;
    }

    if (!(saveRes.deduplicated && effectiveTicket.customerAcknowledged)) {
      const ackRes = await sendCustomerAcknowledgment(chatId, effectiveRef, deliveryOk, 'File Attachment', message.message_id);
      if (ackRes.ok) {
        await updateTelegramSupportTicket(effectiveRef, { customerAcknowledged: true });
      }
    }

    await markTelegramUpdateProcessed(updateId);
    return { ok: true, handled: 'customer_media_ticket', ticketRef: effectiveRef };
  }

  // Query NVIDIA AI Assistant
  const aiResult = await askDocuNexaAiSpecialist(chatId, rawText);

  // If AI triggered ticket creation
  if (aiResult.ticketData) {
    const ticketRef = generateTicketRefForUpdate(updateId);
    const ticketRecord: TelegramTicketRecord = {
      ticketRef,
      updateId: String(updateId),
      customerChatId: chatId,
      customerMessageId: message.message_id,
      customerUserId,
      customerName,
      customerUsername,
      messageText: rawText,
      category: aiResult.ticketData.category,
      ticketStatus: 'open',
      hasMedia: false,
      deliveryStatus: 'pending',
      deliveryAttempts: 0,
      customerAcknowledged: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const saveRes = await saveTelegramSupportTicket(ticketRecord);
    if (!saveRes.success) {
      await sendTelegramMessage(
        chatId,
        `⚠️ <b>Service Alert:</b> We encountered a temporary database connectivity issue saving your support ticket. Please retry using /complaint or contact support directly at support@docunexa.pro.et.`,
        {
          parse_mode: 'HTML',
          reply_to_message_id: message.message_id,
          reply_markup: {
            inline_keyboard: [
              [{ text: '🔄 Retry Ticket Submission', callback_data: 'action_complaint' }],
              [{ text: '🎟️ Web Support Center', url: `${DOCUNEXA_SITE_URL}/support` }],
            ],
          },
        }
      );
      // Do NOT mark update as processed on failure so Telegram's webhook retries can reliably reconcile the ticket.
      return { ok: false, handled: 'ai_ticket_db_save_failed', error: saveRes.error };
    }

    const effectiveTicket = saveRes.ticket || ticketRecord;
    const effectiveRef = saveRes.ticketRef || effectiveTicket.ticketRef;

    if (!(saveRes.deduplicated && effectiveTicket.deliveryStatus === 'delivered')) {
      await deliverTicketToOwner(effectiveTicket, message);
    }

    if (!(saveRes.deduplicated && effectiveTicket.customerAcknowledged)) {
      const msgRes = await sendTelegramMessage(
        chatId,
        `🤖 ${escapeHtml(aiResult.text)}\n\n🔖 <b>Support Reference:</b> <code>#${escapeHtml(effectiveRef)}</code>`,
        {
          parse_mode: 'HTML',
          reply_to_message_id: message.message_id,
          reply_markup: aiResult.suggestedButtons ? { inline_keyboard: aiResult.suggestedButtons } : undefined,
        }
      );
      if (msgRes.ok) {
        await updateTelegramSupportTicket(effectiveRef, { customerAcknowledged: true });
      }
    }

    await markTelegramUpdateProcessed(updateId);
    return { ok: true, handled: 'ai_ticket_created', ticketRef: effectiveRef };
  }

  // Deliver AI conversational response
  const replyMarkup = aiResult.suggestedButtons && aiResult.suggestedButtons.length > 0
    ? { inline_keyboard: aiResult.suggestedButtons }
    : undefined;

  await sendTelegramMessage(chatId, aiResult.text, {
    parse_mode: 'Markdown',
    reply_to_message_id: message.message_id,
    reply_markup: replyMarkup,
  });

  await markTelegramUpdateProcessed(updateId);
  return { ok: true, handled: 'ai_specialist_reply' };
}
