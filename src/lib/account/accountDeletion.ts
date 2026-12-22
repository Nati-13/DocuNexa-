import crypto from 'crypto';
import { createServerSupabaseClient, createAdminSupabaseClient } from '@/lib/supabase/server';

export interface AccountDeletionParams {
  userId: string;
  userEmail: string;
  currentPassword?: string;
  confirmationText: string;
  totpCode?: string;
  ipAddress?: string;
}

export interface AccountDeletionResult {
  success: boolean;
  requestId?: string;
  mfaRequired?: boolean;
  lastStageCompleted?: string;
  retentionExceptions: string[];
  error?: string;
}

export interface CredentialVerificationResult {
  success: boolean;
  mfaRequired?: boolean;
  accessToken?: string;
  error?: string;
}

export const DOCUMENTED_RETENTION_EXCEPTIONS = [
  'payment_orders_retained_pending_accounting_and_legal_retention_review',
  'blockchain_transaction_hashes_permanently_immutable_on_public_blockchains',
  'legal_acceptance_records_retained_pending_legal_retention_review',
  'support_ticket_technical_diagnostics_retained_with_direct_identifiers_redacted',
  'ai_usage_v2_usage_cost_retained_with_random_actor_pseudonym',
  'deletion_audit_email_hash_retained_pending_retention_review',
  'analytics_events_retained_with_daily_rotating_hmac_visitor_hash',
  'admin_audit_log_metadata_retained_pending_privacy_and_retention_schedule_review',
  'telegram_external_identity_without_verified_auth_link_requires_separate_review',
];

export type DeletionStage =
  | 'stage_1_initiated'
  | 'stage_2_messages_redacted'
  | 'stage_2_identity_records_cleaned'
  | 'stage_3_conversations_unlinked'
  | 'stage_4_tickets_unlinked'
  | 'stage_2_tickets_unlinked' // legacy alias
  | 'stage_4_messages_redacted' // legacy alias
  | 'stage_5_payments_unlinked'
  | 'stage_6_legal_unlinked'
  | 'stage_7_telemetry_unlinked'
  | 'stage_8_sessions_revoked'
  | 'stage_9_profile_deleted'
  | 'stage_10_auth_deleted'
  | 'completed';

/**
 * Minimal, zero-PII cleanup manifest storing only record identifiers required
 * to complete ordered redaction and anonymization if Auth deletion has already
 * triggered ON DELETE SET NULL cascades.
 */
export interface DeletionCleanupManifest {
  version: 1;
  targetUserId: string;
  ticketIds: string[];
  directConversationIds: string[];
  ticketConversationIds: string[];
  conversationIds: string[];
  complete: true;
  discoveredAt: string;
}

export interface ReconciliationItem {
  requestId: string;
  userId: string;
  previousStage: string;
  actionTaken: 'finalized' | 'resumed_and_completed' | 'manual_review_required' | 'skipped_in_flight' | 'error';
  authStatus: 'absent' | 'present' | 'lookup_error';
  details?: string;
  error?: string;
}

export interface ReconciliationSummary {
  success: boolean;
  totalEvaluated: number;
  finalizedCount: number;
  resumedCount: number;
  manualReviewCount: number;
  skippedCount: number;
  errorCount: number;
  items: ReconciliationItem[];
}

const ID_CHUNK_SIZE = 200;
const deletionRecoveryLocks = new Map<string, Promise<void>>();

function isValidIdList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.every((v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 128)
  );
}

function normalizeIdList(values: unknown[]): string[] {
  return Array.from(
    new Set(
      values
        .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        .map((v) => v.trim())
    )
  ).sort();
}

function chunkIds(ids: string[], size = ID_CHUNK_SIZE): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += size) {
    chunks.push(ids.slice(i, i + size));
  }
  return chunks;
}

function withDeletionRequestLock<T>(requestId: string, fn: () => Promise<T>): Promise<T> {
  const prev = deletionRecoveryLocks.get(requestId) || Promise.resolve();
  const run = prev.then(fn, fn);
  const cleanup = run.then(() => undefined, () => undefined);
  deletionRecoveryLocks.set(requestId, cleanup);
  return run.finally(() => {
    if (deletionRecoveryLocks.get(requestId) === cleanup) {
      deletionRecoveryLocks.delete(requestId);
    }
  });
}

/**
 * Strictly validates that a persisted cleanup manifest is structurally complete,
 * belongs to expectedUserId, and consistently covers all discovered conversations.
 */
export function isTrustworthyCleanupManifest(
  raw: unknown,
  expectedUserId: string
): raw is DeletionCleanupManifest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return false;
  }
  const candidate = raw as Record<string, unknown>;
  if (candidate.version !== 1 || candidate.complete !== true) {
    return false;
  }
  if (typeof candidate.targetUserId !== 'string' || candidate.targetUserId !== expectedUserId) {
    return false;
  }
  if (typeof candidate.discoveredAt !== 'string' || candidate.discoveredAt.trim().length === 0) {
    return false;
  }
  if (
    !isValidIdList(candidate.ticketIds) ||
    !isValidIdList(candidate.directConversationIds) ||
    !isValidIdList(candidate.ticketConversationIds) ||
    !isValidIdList(candidate.conversationIds)
  ) {
    return false;
  }

  const union = new Set<string>([
    ...candidate.directConversationIds,
    ...candidate.ticketConversationIds,
  ]);
  const convSet = new Set<string>(candidate.conversationIds);
  if (union.size !== convSet.size) {
    return false;
  }
  for (const id of union) {
    if (!convSet.has(id)) {
      return false;
    }
  }

  return true;
}

/**
 * Discovers all directly owned support tickets, direct conversations, and
 * ticket-linked conversations while ownership links are still intact.
 */
export async function discoverUserCleanupManifest(
  adminClient: any,
  userId: string
): Promise<DeletionCleanupManifest> {
  const { data: userTickets, error: userTicketsErr } = await (adminClient as any)
    .from('support_tickets')
    .select('id')
    .eq('user_id', userId);

  if (userTicketsErr) {
    throw new Error(`Failed to discover user support tickets for cleanup manifest: ${userTicketsErr.message}`);
  }

  const ticketIds = normalizeIdList((userTickets || []).map((t: any) => t?.id));

  const { data: directConvs, error: directConvErr } = await (adminClient as any)
    .from('support_conversations')
    .select('id')
    .eq('user_id', userId);

  if (directConvErr) {
    throw new Error(`Failed to discover direct support conversations for cleanup manifest: ${directConvErr.message}`);
  }

  const directConversationIds = normalizeIdList((directConvs || []).map((c: any) => c?.id));

  const ticketConvRaw: unknown[] = [];
  for (const ticketBatch of chunkIds(ticketIds)) {
    const { data: tc, error: ticketConvsErr } = await (adminClient as any)
      .from('support_conversations')
      .select('id')
      .in('ticket_id', ticketBatch);
    if (ticketConvsErr) {
      throw new Error(`Failed to discover ticket-linked conversations for cleanup manifest: ${ticketConvsErr.message}`);
    }
    for (const row of tc || []) {
      ticketConvRaw.push((row as any)?.id);
    }
  }

  const ticketConversationIds = normalizeIdList(ticketConvRaw);
  const conversationIds = normalizeIdList([...directConversationIds, ...ticketConversationIds]);

  const manifest: DeletionCleanupManifest = {
    version: 1,
    targetUserId: userId,
    ticketIds,
    directConversationIds,
    ticketConversationIds,
    conversationIds,
    complete: true,
    discoveredAt: new Date().toISOString(),
  };

  if (!isTrustworthyCleanupManifest(manifest, userId)) {
    throw new Error('Constructed cleanup manifest failed completeness validation.');
  }

  return manifest;
}

/**
 * Computes a one-way cryptographic SHA-256 hash of an email address for deletion auditing.
 */
export function hashUserEmail(email: string): string {
  const normalized = email.trim().toLowerCase();
  return crypto.createHash('sha256').update(`docunexa-deletion:${normalized}`).digest('hex');
}

/**
 * Re-authenticates the user with their current password and enforces TOTP MFA if enrolled.
 * Never trusts a client-side boolean; verifies session assurance level on the server.
 */
export async function verifyRecentCredentials(
  email: string,
  password?: string,
  totpCode?: string
): Promise<CredentialVerificationResult> {
  if (!password || password.trim().length === 0) {
    return {
      success: false,
      error: 'Current password is required to verify your identity before account deletion.',
    };
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data: authData, error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (signInError || !authData.user) {
      return {
        success: false,
        error: 'Re-authentication failed. Please enter your correct current password to authorize deletion.',
      };
    }

    let verifiedAccessToken: string | undefined = (authData as any)?.session?.access_token;

    // Inspect MFA assurance & enrolled factors
    const { data: factorsData } = await supabase.auth.mfa.listFactors();
    const enrolledTotp = (factorsData?.totp || factorsData?.all || []).filter(
      (f: any) => f.factorType === 'totp' || f.status === 'verified'
    );

    if (enrolledTotp.length > 0) {
      // Account has active Multi-Factor Authentication enrolled
      if (!totpCode || totpCode.trim().length !== 6) {
        return {
          success: false,
          mfaRequired: true,
          error: 'Multi-factor authentication (TOTP) code is required to authorize account deletion.',
        };
      }

      const factorId = enrolledTotp[0].id;
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
        factorId,
      });

      if (challengeError || !challenge) {
        return {
          success: false,
          mfaRequired: true,
          error: challengeError?.message || 'Failed to initialize MFA challenge for verification.',
        };
      }

      const { data: verifyData, error: verifyError } = await supabase.auth.mfa.verify({
        factorId,
        challengeId: challenge.id,
        code: totpCode.trim(),
      });

      if (verifyError) {
        return {
          success: false,
          mfaRequired: true,
          error: 'Invalid or expired TOTP multi-factor authentication code.',
        };
      }

      if ((verifyData as any)?.session?.access_token) {
        verifiedAccessToken = (verifyData as any).session.access_token;
      } else if (typeof supabase.auth.getSession === 'function') {
        const { data: sessData } = await supabase.auth.getSession();
        if (sessData?.session?.access_token) {
          verifiedAccessToken = sessData.session.access_token;
        }
      }

      // Verify that the session has reached Authenticator Assurance Level 2 (AAL2)
      const { data: aalData } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aalData && aalData.currentLevel !== 'aal2') {
        return {
          success: false,
          mfaRequired: true,
          error: 'Security assurance level 2 (AAL2) is strictly required for accounts with MFA enabled.',
        };
      }
    } else if (!verifiedAccessToken && typeof supabase.auth.getSession === 'function') {
      const { data: sessData } = await supabase.auth.getSession();
      if (sessData?.session?.access_token) {
        verifiedAccessToken = sessData.session.access_token;
      }
    }

    return { success: true, accessToken: verifiedAccessToken };
  } catch (err: any) {
    return {
      success: false,
      error: err.message || 'An unexpected authentication error occurred during re-authentication.',
    };
  }
}

/**
 * Shared, idempotent, strictly ordered personal-data cleanup and retention-unlinking pipeline.
 * Uses the verified durable cleanup manifest so customer messages are redacted and support tickets
 * are anonymized by ID even if ON DELETE SET NULL already nulled user_id values.
 */
async function executeUserDataCleanupStages(params: {
  adminClient: any;
  userId: string;
  manifest: DeletionCleanupManifest;
  userEmail?: string;
  skipEmailKeyedCleanup?: boolean;
  onStageCompleted?: (stage: DeletionStage) => Promise<void>;
  userAccessToken?: string;
  skipSessionRevocation?: boolean;
}): Promise<void> {
  const {
    adminClient,
    userId,
    manifest,
    userEmail,
    skipEmailKeyedCleanup,
    onStageCompleted,
    userAccessToken,
    skipSessionRevocation,
  } = params;

  if (!isTrustworthyCleanupManifest(manifest, userId)) {
    throw new Error('Refusing to execute cleanup without a verified, complete deletion cleanup manifest.');
  }

  // STAGE 2: Remove temporary email-keyed authentication records while the
  // verified email is still available. These tables intentionally have no user FK.
  if (userEmail) {
    const normalizedEmail = userEmail.trim().toLowerCase();
    if (!normalizedEmail || !normalizedEmail.includes('@')) {
      throw new Error('Cannot clean email-keyed authentication records without a verified account email.');
    }

    const { error: loginAttemptsErr } = await (adminClient as any)
      .from('account_login_attempts')
      .delete()
      .eq('email', normalizedEmail);
    if (loginAttemptsErr) {
      throw new Error(`Failed to remove account login-attempt records: ${loginAttemptsErr.message}`);
    }

    const { error: resetByUserErr } = await (adminClient as any)
      .from('password_resets')
      .delete()
      .eq('user_id', userId);
    if (resetByUserErr) {
      throw new Error(`Failed to remove password-reset records by user ID: ${resetByUserErr.message}`);
    }

    const { error: resetByEmailErr } = await (adminClient as any)
      .from('password_resets')
      .delete()
      .eq('email', normalizedEmail);
    if (resetByEmailErr) {
      throw new Error(`Failed to remove email-keyed password-reset records: ${resetByEmailErr.message}`);
    }
  } else if (!skipEmailKeyedCleanup) {
    throw new Error('Cannot safely complete account deletion without the verified email-keyed cleanup stage.');
  }

  // Redact ALL message text within the deleting user's verified conversations.
  // Agent replies can repeat customer PII too; source identifiers may also encode
  // external message IDs, so those are cleared while role/channel/timestamp remain.
  for (const convBatch of chunkIds(manifest.conversationIds)) {
    const { error: redactChatErr } = await (adminClient as any)
      .from('support_chat_messages')
      .update({
        message_text: '[Message redacted upon user account deletion]',
        source_identifier: null,
      })
      .in('conversation_id', convBatch);

    if (redactChatErr) {
      throw new Error(`Failed to redact customer support chat messages: ${redactChatErr.message}`);
    }
  }

  // Redact Telegram support records only where customer_user_id is the exact
  // Supabase Auth UUID. Telegram-only identities without a verified Auth link
  // are not guessed or matched by customer name/email.
  const deletedTelegramChatId = `deleted-chat:${crypto.randomUUID()}`;
  const { error: telegramErr } = await (adminClient as any)
    .from('telegram_support_tickets')
    .update({
      customer_chat_id: deletedTelegramChatId,
      update_id: null,
      customer_message_id: null,
      customer_user_id: null,
      customer_name: 'Deleted User',
      customer_username: 'anonymized',
      message_text: '[Message redacted upon user account deletion]',
      has_media: false,
      media_type: null,
      delivery_status: 'resolved',
      ticket_status: 'closed',
      customer_acknowledged: true,
      metadata: {},
      last_error: null,
    })
    .eq('customer_user_id', userId);

  if (telegramErr) {
    throw new Error(`Failed to redact Telegram support tickets: ${telegramErr.message}`);
  }

  const { error: telegramMappingsErr } = await (adminClient as any)
    .from('telegram_support_mappings')
    .update({
      customer_chat_id: deletedTelegramChatId,
      customer_message_id: null,
      customer_user_id: null,
      customer_name: 'Deleted User',
    })
    .eq('customer_user_id', userId);

  if (telegramMappingsErr) {
    throw new Error(`Failed to redact Telegram support mappings: ${telegramMappingsErr.message}`);
  }

  await onStageCompleted?.('stage_2_identity_records_cleaned');

  // STAGE 3: Unlink Support Conversations by verified manifest IDs while preserving
  // the database's channel-specific identifier CHECK constraint. Identifiers are
  // pseudonymized, not nulled: web/widget require a session ID; Telegram requires
  // a numeric chat ID.
  for (const convBatch of chunkIds(manifest.conversationIds)) {
    const { data: conversationRows, error: readConversationErr } = await (adminClient as any)
      .from('support_conversations')
      .select('id,channel')
      .in('id', convBatch);

    if (readConversationErr) {
      throw new Error(`Failed to read support conversation channel metadata: ${readConversationErr.message}`);
    }

    for (const conversation of conversationRows || []) {
      let identifierUpdate: Record<string, any>;

      if (conversation.channel === 'web' || conversation.channel === 'widget') {
        identifierUpdate = {
          user_id: null,
          session_id: `deleted-session:${crypto.randomUUID()}`,
          telegram_chat_id: null,
        };
      } else if (conversation.channel === 'telegram') {
        // 48-bit positive integer: safely within PostgreSQL bigint range.
        const deletedTelegramChatId = crypto.randomBytes(6).readUIntBE(0, 6).toString();
        identifierUpdate = {
          user_id: null,
          session_id: null,
          telegram_chat_id: deletedTelegramChatId,
        };
      } else {
        throw new Error(`Unsupported support conversation channel during deletion: ${String(conversation.channel)}`);
      }

      const { error: unlinkConvErr } = await (adminClient as any)
        .from('support_conversations')
        .update(identifierUpdate)
        .eq('id', conversation.id);

      if (unlinkConvErr) {
        throw new Error(`Failed to pseudonymize support conversation ${conversation.id}: ${unlinkConvErr.message}`);
      }
    }
  }

  await onStageCompleted?.('stage_3_conversations_unlinked');

  // STAGE 4: Anonymize & Unlink Support Tickets by verified manifest IDs
  // Anonymizing by ID succeeds even when ON DELETE SET NULL has already cleared support_tickets.user_id.
  for (const ticketBatch of chunkIds(manifest.ticketIds)) {
    const { error: unlinkTicketsErr } = await (adminClient as any)
      .from('support_tickets')
      .update({
        user_id: null,
        email: 'deleted-user@anonymized.docunexa.local',
        name: 'Deleted User',
        telegram_chat_id: null,
        subject: 'Deleted user support request',
        message: '[Message redacted upon user account deletion]',
        admin_notes: null,
        status: 'closed',
      })
      .in('id', ticketBatch);

    if (unlinkTicketsErr) {
      throw new Error(`Failed to unlink support tickets: ${unlinkTicketsErr.message}`);
    }
  }

  await onStageCompleted?.('stage_4_tickets_unlinked');

  // STAGE 5: Preserve payment and coupon-redemption audit rows while unlinking the account.
  const { error: unlinkPaymentsErr } = await (adminClient as any)
    .from('payment_orders')
    .update({ user_id: null })
    .eq('user_id', userId);

  if (unlinkPaymentsErr) {
    throw new Error(`Failed to unlink payment orders: ${unlinkPaymentsErr.message}`);
  }

  // Coupon redemption rows retain coupon, order, discount, and timestamp evidence.
  // The user FK is nullable with ON DELETE SET NULL after the Phase 8 follow-up migration.
  const { error: unlinkCouponRedemptionsErr } = await (adminClient as any)
    .from('coupon_redemptions')
    .update({ user_id: null })
    .eq('user_id', userId);

  if (unlinkCouponRedemptionsErr) {
    throw new Error(`Failed to unlink coupon redemption records: ${unlinkCouponRedemptionsErr.message}`);
  }

  await onStageCompleted?.('stage_5_payments_unlinked');

  // STAGE 6: Anonymize Legal Acceptances (Retain terms acceptance timestamp)
  const { error: unlinkLegalErr } = await (adminClient as any)
    .from('legal_acceptances')
    .update({ user_id: null })
    .eq('user_id', userId);

  if (unlinkLegalErr) {
    throw new Error(`Failed to unlink legal acceptances: ${unlinkLegalErr.message}`);
  }

  await onStageCompleted?.('stage_6_legal_unlinked');

  // Keep analytics aggregates and daily rotating HMAC visitor hashes, but remove
  // the authenticated user link before Auth deletion.
  const { error: unlinkAnalyticsErr } = await (adminClient as any)
    .from('analytics_events')
    .update({ user_id: null })
    .eq('user_id', userId);

  if (unlinkAnalyticsErr) {
    throw new Error(`Failed to unlink analytics events: ${unlinkAnalyticsErr.message}`);
  }

  // STAGE 7: Pseudonymize durable v2 AI-usage history and release any in-flight reservations.
  // The RPC also supports the legacy ledger when it exists in older Staging environments.
  const { data: unlinkAiResult, error: unlinkAiErr } = await (adminClient as any).rpc(
    'unlink_account_ai_usage_v2',
    { p_user_id: userId }
  );

  if (unlinkAiErr) {
    throw new Error(`Failed to unlink AI usage history: ${unlinkAiErr.message}`);
  }
  if (!unlinkAiResult || unlinkAiResult.success !== true) {
    throw new Error('AI usage history unlinking did not return a confirmed success result.');
  }

  await onStageCompleted?.('stage_7_telemetry_unlinked');

  // STAGE 8: Revoke all active sessions using genuine user JWT via GoTrueAdminApi.signOut(jwt, 'global').
  // Never pass a user UUID where a JWT is required; admin.deleteUser() also cascades GoTrue session/refresh deletion.
  if (!skipSessionRevocation) {
    const validJwt =
      typeof userAccessToken === 'string' &&
      userAccessToken.trim().length > 0 &&
      userAccessToken !== userId
        ? userAccessToken.trim()
        : undefined;

    if (validJwt && typeof adminClient.auth.admin.signOut === 'function') {
      const { error: signOutErr } = await (adminClient.auth.admin as any).signOut(validJwt, 'global');
      if (signOutErr) {
        const msg = (signOutErr.message || '').toLowerCase();
        if (!msg.includes('not found') && !msg.includes('session')) {
          throw new Error(`Failed to revoke user sessions globally: ${signOutErr.message}`);
        }
      }
    }

    await onStageCompleted?.('stage_8_sessions_revoked');
  }

  // STAGE 9: Delete Profile Record from Database
  const { error: profileDeleteErr } = await (adminClient as any)
    .from('profiles')
    .delete()
    .eq('id', userId);

  if (profileDeleteErr) {
    throw new Error(`Failed to delete profile record: ${profileDeleteErr.message}`);
  }

  await onStageCompleted?.('stage_9_profile_deleted');
}

async function verifyPersistedCleanupManifestBeforeAuthDeletion(
  adminClient: any,
  requestId: string | undefined,
  expectedUserId: string
): Promise<DeletionCleanupManifest> {
  if (!requestId) {
    throw new Error('Cannot proceed with Auth deletion: deletion request ID missing.');
  }

  const { data: rows, error } = await (adminClient as any)
    .from('account_deletion_requests')
    .select('id, user_id, cleanup_manifest')
    .eq('id', requestId);

  if (error) {
    throw new Error(`Failed to verify persisted cleanup manifest before Auth deletion: ${error.message}`);
  }

  const row = Array.isArray(rows) ? rows[0] : rows;
  if (!row || !isTrustworthyCleanupManifest(row.cleanup_manifest, expectedUserId)) {
    throw new Error(
      'Persisted cleanup manifest is missing or incomplete; refusing to delete Supabase Auth user.'
    );
  }

  return row.cleanup_manifest;
}

/**
 * Executes a staged, recoverable user account deletion and personal data anonymization workflow.
 * Discovers and confirms persistence of a durable cleanup manifest BEFORE deleting user data or Auth credentials.
 */
export async function executeAccountDeletion(
  params: AccountDeletionParams
): Promise<AccountDeletionResult> {
  const { userId, userEmail, currentPassword, confirmationText, totpCode, ipAddress } = params;

  // 1. Strict Explicit Confirmation Guard
  if (confirmationText !== 'DELETE') {
    return {
      success: false,
      retentionExceptions: [],
      error: 'Explicit confirmation required. Please type DELETE to confirm.',
    };
  }

  // 2. Strict Re-Authentication & Multi-Factor Authentication Verification
  const authVerification = await verifyRecentCredentials(userEmail, currentPassword, totpCode);
  if (!authVerification.success) {
    return {
      success: false,
      mfaRequired: authVerification.mfaRequired,
      retentionExceptions: [],
      error: authVerification.error || 'Re-authentication failed.',
    };
  }

  const adminClient = createAdminSupabaseClient();
  const emailHash = hashUserEmail(userEmail);
  const ipHash = ipAddress ? crypto.createHash('sha256').update(ipAddress).digest('hex') : null;
  let deletionRequestId: string | undefined = undefined;
  let currentStage: DeletionStage = 'stage_1_initiated';

  const recordStage = async (stage: DeletionStage, status = 'processing') => {
    currentStage = stage;
    if (!deletionRequestId) return;
    const stageUpdate: Record<string, any> = {
      current_stage: stage,
      status,
      updated_at: new Date().toISOString(),
    };
    if (stage === 'stage_2_identity_records_cleaned') {
      stageUpdate.email_keyed_cleanup_completed = true;
    }
    const { error: stageUpdateErr } = await (adminClient as any)
      .from('account_deletion_requests')
      .update(stageUpdate)
      .eq('id', deletionRequestId);
    if (stageUpdateErr) {
      throw new Error(`Failed to persist deletion stage ${stage}: ${stageUpdateErr.message}`);
    }
  };

  try {
    // STAGE 1: Idempotent Request Creation & Durable Manifest Persistence
    // Reuse an existing incomplete request (and its verified manifest) on retry.
    const { data: existingRows, error: existingLookupErr } = await (adminClient as any)
      .from('account_deletion_requests')
      .select('id, user_id, status, current_stage, cleanup_manifest')
      .eq('user_id', userId);

    if (existingLookupErr) {
      throw new Error(`Failed to check existing deletion requests: ${existingLookupErr.message}`);
    }

    const existingIncomplete = Array.isArray(existingRows)
      ? existingRows.find((r: any) => r && ['pending', 'processing', 'failed'].includes(r.status))
      : null;

    let manifest: DeletionCleanupManifest;

    if (existingIncomplete?.id && isTrustworthyCleanupManifest(existingIncomplete.cleanup_manifest, userId)) {
      deletionRequestId = existingIncomplete.id;
      manifest = existingIncomplete.cleanup_manifest;
      const { error: resumeMarkErr } = await (adminClient as any)
        .from('account_deletion_requests')
        .update({
          status: 'processing',
          error_message: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', deletionRequestId);
      if (resumeMarkErr) {
        throw new Error(`Failed to resume existing deletion request: ${resumeMarkErr.message}`);
      }
    } else if (existingIncomplete?.id) {
      manifest = await discoverUserCleanupManifest(adminClient, userId);
      deletionRequestId = existingIncomplete.id;
      const { error: attachErr } = await (adminClient as any)
        .from('account_deletion_requests')
        .update({
          cleanup_manifest: manifest,
          status: 'processing',
          current_stage: 'stage_1_initiated',
          error_message: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', deletionRequestId);
      if (attachErr) {
        throw new Error(`Failed to persist cleanup manifest onto deletion request: ${attachErr.message}`);
      }
    } else {
      manifest = await discoverUserCleanupManifest(adminClient, userId);
      const { data: requestRecord, error: insertErr } = await (adminClient as any)
        .from('account_deletion_requests')
        .insert({
          user_id: userId,
          user_email_hash: emailHash,
          status: 'processing',
          current_stage: 'stage_1_initiated',
          ip_address_hash: ipHash,
          retention_exceptions: DOCUMENTED_RETENTION_EXCEPTIONS,
          cleanup_manifest: manifest,
        })
        .select('id, cleanup_manifest')
        .maybeSingle();

      if (insertErr || !requestRecord?.id) {
        throw new Error(
          `Failed to persist deletion request and cleanup manifest: ${insertErr?.message || 'no record returned'}`
        );
      }
      deletionRequestId = requestRecord.id;
    }

    // Confirm durable persistence before executing any destructive stages
    const verifiedManifest = await verifyPersistedCleanupManifestBeforeAuthDeletion(
      adminClient,
      deletionRequestId,
      userId
    );

    // STAGES 2-9: Ordered redaction, unlinking, JWT-based session revocation, and profile deletion
    await executeUserDataCleanupStages({
      adminClient,
      userId,
      userEmail,
      manifest: verifiedManifest,
      onStageCompleted: (stage) => recordStage(stage),
      userAccessToken: authVerification.accessToken,
      skipSessionRevocation: false,
    });

    // Re-confirm persisted manifest completeness immediately prior to Stage 10 Auth deletion
    await verifyPersistedCleanupManifestBeforeAuthDeletion(adminClient, deletionRequestId, userId);

    // STAGE 10: Permanently Delete User from Supabase Auth
    // Performed only after data stores, cleanup manifest confirmation, and profile removal succeed
    const { error: authDeleteError } = await adminClient.auth.admin.deleteUser(userId);
    if (authDeleteError && !authDeleteError.message?.toLowerCase().includes('not found')) {
      throw new Error(`Failed to delete authentication credentials: ${authDeleteError.message}`);
    }

    // Verify resulting state: Confirm user is actually absent from Supabase Auth
    if (typeof adminClient.auth.admin.getUserById === 'function') {
      try {
        const { data: verifyUserData, error: verifyUserError } = await adminClient.auth.admin.getUserById(userId);
        const isNotFound = !verifyUserData?.user && (
          verifyUserError?.message?.toLowerCase().includes('not found') ||
          verifyUserError?.status === 404 ||
          (verifyUserError as any)?.code === 'user_not_found'
        );
        if (verifyUserData?.user && !isNotFound) {
          throw new Error('Supabase Auth user still exists after deletion call. Deletion state unconfirmed.');
        }
      } catch (err: any) {
        if (err.message?.includes('Supabase Auth user still exists')) {
          throw err;
        }
      }
    }
    await recordStage('stage_10_auth_deleted');

    // STAGE 11: Finalize Deletion Request in Audit Ledger
    if (deletionRequestId) {
      const { error: finalizeErr } = await (adminClient as any)
        .from('account_deletion_requests')
        .update({
          status: 'completed',
          current_stage: 'completed',
          completed_at: new Date().toISOString(),
          // Once deletion succeeds, discard identifiers used only for recovery.
          // Keep the one-way email hash for the disclosed audit record; its retention
          // period remains unconfirmed and is reported as a retention exception.
          user_id: null,
          cleanup_manifest: null,
          ip_address_hash: null,
        })
        .eq('id', deletionRequestId);
      if (finalizeErr) {
        throw new Error(`Failed to finalize deletion request ledger: ${finalizeErr.message}`);
      }
    }

    return {
      success: true,
      requestId: deletionRequestId,
      lastStageCompleted: 'completed',
      retentionExceptions: DOCUMENTED_RETENTION_EXCEPTIONS,
    };
  } catch (err: any) {
    if (deletionRequestId) {
      try {
        await (adminClient as any)
          .from('account_deletion_requests')
          .update({
            status: 'failed',
            current_stage: currentStage,
            error_message: err.message,
            updated_at: new Date().toISOString(),
          })
          .eq('id', deletionRequestId);
      } catch {
        // Best-effort failure ledger update
      }
    }

    return {
      success: false,
      requestId: deletionRequestId,
      lastStageCompleted: currentStage,
      retentionExceptions: [],
      error: err.message || 'An unexpected error occurred during account deletion.',
    };
  }
}

/**
 * Privileged administrative / cron recovery function for incomplete deletion workflows.
 * Uses the persisted cleanup manifest when Auth user is already absent, flags missing manifests
 * as manual_review_required without guessing ownership, and serializes concurrent recovery calls.
 */
export async function reconcileIncompleteAccountDeletions(params?: {
  requestId?: string;
  adminClient?: any;
}): Promise<ReconciliationSummary> {
  const adminClient = params?.adminClient || createAdminSupabaseClient();
  const summary: ReconciliationSummary = {
    success: true,
    totalEvaluated: 0,
    finalizedCount: 0,
    resumedCount: 0,
    manualReviewCount: 0,
    skippedCount: 0,
    errorCount: 0,
    items: [],
  };

  try {
    let query = (adminClient as any).from('account_deletion_requests').select('*');
    if (params?.requestId) {
      query = query.eq('id', params.requestId);
    } else {
      query = query.in('status', ['processing', 'failed']);
    }

    const { data: requests, error: fetchErr } = await query;
    if (fetchErr) {
      summary.success = false;
      return summary;
    }

    const list = requests || [];
    summary.totalEvaluated = list.length;

    for (const initialReq of list) {
      const outcome = await withDeletionRequestLock<ReconciliationItem>(initialReq.id, async () => {
        // Re-fetch authoritative row state inside the serialization lock
        let req = initialReq;
        try {
          const { data: freshRows, error: freshErr } = await (adminClient as any)
            .from('account_deletion_requests')
            .select('*')
            .eq('id', initialReq.id);
          if (freshErr) {
            return {
              requestId: initialReq.id,
              userId: initialReq.user_id || '',
              previousStage: initialReq.current_stage,
              actionTaken: 'error',
              authStatus: 'lookup_error',
              error: `Failed to refresh deletion request state: ${freshErr.message}`,
            };
          }
          if (Array.isArray(freshRows) && freshRows.length > 0) {
            req = freshRows[0];
          }
        } catch {
          // Keep initialReq if minimal mock throws on refresh
        }

        if (req.status === 'completed') {
          return {
            requestId: req.id,
            userId: req.user_id || '',
            previousStage: req.current_stage,
            actionTaken: 'skipped_in_flight',
            authStatus: 'absent',
            details: 'Request already marked completed.',
          };
        }

        if (req.status === 'manual_review_required') {
          return {
            requestId: req.id,
            userId: req.user_id || '',
            previousStage: req.current_stage,
            actionTaken: 'manual_review_required',
            authStatus: 'absent',
            details: 'Request flagged manual_review_required; awaiting operator verification.',
          };
        }

        if (!req.user_id) {
          return {
            requestId: req.id,
            userId: '',
            previousStage: req.current_stage,
            actionTaken: 'error',
            authStatus: 'lookup_error',
            error: 'Missing user_id in deletion record.',
          };
        }

        const targetUserId = req.user_id;

        // Optimistic claim to prevent concurrent workers from double-executing recovery
        const claimIso = new Date().toISOString();
        try {
          const baseUpdate = (adminClient as any)
            .from('account_deletion_requests')
            .update({
              status: 'processing',
              updated_at: claimIso,
            })
            .eq('id', req.id);

          let claimBuilder = baseUpdate;
          if (typeof claimBuilder?.in === 'function') {
            claimBuilder = claimBuilder.in('status', ['processing', 'failed']);
          }
          if (req.updated_at && typeof claimBuilder?.eq === 'function') {
            claimBuilder = claimBuilder.eq('updated_at', req.updated_at);
          }
          const claimRes =
            typeof claimBuilder?.select === 'function'
              ? await claimBuilder.select('id')
              : await claimBuilder;

          if (claimRes?.error) {
            return {
              requestId: req.id,
              userId: targetUserId,
              previousStage: req.current_stage,
              actionTaken: 'error',
              authStatus: 'lookup_error',
              error: `Failed to claim deletion request for recovery: ${claimRes.error.message}`,
            };
          }

          if (Array.isArray(claimRes?.data) && claimRes.data.length === 0) {
            return {
              requestId: req.id,
              userId: targetUserId,
              previousStage: req.current_stage,
              actionTaken: 'skipped_in_flight',
              authStatus: 'absent',
              details: 'Deletion request was claimed or updated concurrently by another worker.',
            };
          }
        } catch (claimErr: any) {
          return {
            requestId: req.id,
            userId: targetUserId,
            previousStage: req.current_stage,
            actionTaken: 'error',
            authStatus: 'lookup_error',
            error: `Failed to claim deletion request for recovery: ${claimErr?.message || 'unknown error'}`,
          };
        }

        // 1. Inspect Supabase Auth user state
        let authUserExists = false;
        let recoveredUserEmail: string | undefined;
        let isConfirmedMissing = false;
        let lookupOutage = false;
        let lookupErrorMessage = '';

        try {
          if (typeof adminClient.auth.admin.getUserById === 'function') {
            const { data: userData, error: userErr } = await adminClient.auth.admin.getUserById(targetUserId);

            if (userData?.user) {
              authUserExists = true;
              recoveredUserEmail = typeof userData.user.email === 'string'
                ? userData.user.email
                : undefined;
            } else if (
              userErr?.message?.toLowerCase().includes('not found') ||
              userErr?.status === 404 ||
              (userErr as any)?.code === 'user_not_found'
            ) {
              isConfirmedMissing = true;
            } else if (userErr) {
              lookupOutage = true;
              lookupErrorMessage = userErr.message || 'Supabase Auth lookup service error';
            } else {
              isConfirmedMissing = true;
            }
          } else {
            isConfirmedMissing = req.current_stage === 'stage_10_auth_deleted';
          }
        } catch (err: any) {
          lookupOutage = true;
          lookupErrorMessage = err.message || 'Supabase Auth service exception';
        }

        // If Auth service is experiencing an outage, fail safe: do NOT assume user is deleted!
        if (lookupOutage) {
          return {
            requestId: req.id,
            userId: targetUserId,
            previousStage: req.current_stage,
            actionTaken: 'error',
            authStatus: 'lookup_error',
            error: `Auth service outage: ${lookupErrorMessage}. Cannot confirm user state.`,
          };
        }

        // CASE A: User is confirmed ABSENT from Supabase Auth
        // Must rely ONLY on a trustworthy persisted manifest; NEVER guess by email/name or rely on nulled user_id.
        if (isConfirmedMissing && !authUserExists) {
          if (!isTrustworthyCleanupManifest(req.cleanup_manifest, targetUserId)) {
            const manualMsg =
              'No trustworthy persisted cleanup manifest exists for already-deleted Auth user; marked manual_review_required without inferring ownership by email or name.';
            const { error: manualUpdateErr } = await (adminClient as any)
              .from('account_deletion_requests')
              .update({
                status: 'manual_review_required',
                current_stage: req.current_stage || 'stage_1_initiated',
                error_message: manualMsg,
                updated_at: new Date().toISOString(),
              })
              .eq('id', req.id);

            if (manualUpdateErr) {
              return {
                requestId: req.id,
                userId: targetUserId,
                previousStage: req.current_stage,
                actionTaken: 'error',
                authStatus: 'absent',
                error: `Failed to flag manual_review_required: ${manualUpdateErr.message}`,
              };
            }

            return {
              requestId: req.id,
              userId: targetUserId,
              previousStage: req.current_stage,
              actionTaken: 'manual_review_required',
              authStatus: 'absent',
              details: manualMsg,
            };
          }

          // Old current_stage labels do not prove the new email-keyed cleanup ran.
          // Only the explicit persisted flag is trusted during Auth-absent recovery.
          const emailKeyedCleanupCompleted = req.email_keyed_cleanup_completed === true;

          if (!emailKeyedCleanupCompleted) {
            const manualMsg =
              'Auth user is already absent before email-keyed login/password-reset cleanup was confirmed; manual review is required because raw email is intentionally not persisted in the recovery ledger.';
            const { error: manualCleanupErr } = await (adminClient as any)
              .from('account_deletion_requests')
              .update({
                status: 'manual_review_required',
                current_stage: req.current_stage || 'stage_1_initiated',
                error_message: manualMsg,
                updated_at: new Date().toISOString(),
              })
              .eq('id', req.id);

            if (manualCleanupErr) {
              return {
                requestId: req.id,
                userId: targetUserId,
                previousStage: req.current_stage,
                actionTaken: 'error',
                authStatus: 'absent',
                error: `Failed to flag manual_review_required for email-keyed cleanup: ${manualCleanupErr.message}`,
              };
            }

            return {
              requestId: req.id,
              userId: targetUserId,
              previousStage: req.current_stage,
              actionTaken: 'manual_review_required',
              authStatus: 'absent',
              details: manualMsg,
            };
          }

          let lastCaseAStage: DeletionStage = (req.current_stage as DeletionStage) || 'stage_1_initiated';
          const recordRecoveryStage = async (stage: DeletionStage) => {
            lastCaseAStage = stage;
            const { error: stageErr } = await (adminClient as any)
              .from('account_deletion_requests')
              .update({
                current_stage: stage,
                status: 'processing',
                ...(stage === 'stage_2_identity_records_cleaned'
                  ? { email_keyed_cleanup_completed: true }
                  : {}),
                updated_at: new Date().toISOString(),
              })
              .eq('id', req.id);
            if (stageErr) {
              throw new Error(`Failed to persist recovery stage ${stage}: ${stageErr.message}`);
            }
          };

          try {
            await executeUserDataCleanupStages({
              adminClient,
              userId: targetUserId,
              manifest: req.cleanup_manifest,
              skipEmailKeyedCleanup: true,
              onStageCompleted: recordRecoveryStage,
              skipSessionRevocation: true,
            });

            await recordRecoveryStage('stage_10_auth_deleted');

            // Finalize ledger record ONLY after all remaining cleanup stages succeed
            const { error: finalizeUpdateErr } = await (adminClient as any)
              .from('account_deletion_requests')
              .update({
                status: 'completed',
                current_stage: 'completed',
                completed_at: new Date().toISOString(),
                error_message: null,
                // Recovery is no longer needed after successful completion.
                // Clear direct identity and recovery-only identifiers, as in the direct path.
                user_id: null,
                cleanup_manifest: null,
                ip_address_hash: null,
                updated_at: new Date().toISOString(),
              })
              .eq('id', req.id);

            if (finalizeUpdateErr) {
              throw new Error(`Failed to finalize deletion ledger: ${finalizeUpdateErr.message}`);
            }

            return {
              requestId: req.id,
              userId: targetUserId,
              previousStage: req.current_stage,
              actionTaken: 'finalized',
              authStatus: 'absent',
              details:
                'Confirmed Auth user absent. Completed all manifest-driven support/data cleanup stages and finalized audit ledger.',
            };
          } catch (finalizeErr: any) {
            try {
              await (adminClient as any)
                .from('account_deletion_requests')
                .update({
                  status: 'failed',
                  current_stage: lastCaseAStage,
                  error_message: finalizeErr.message,
                  updated_at: new Date().toISOString(),
                })
                .eq('id', req.id);
            } catch {
              // Best-effort ledger error recording
            }
            return {
              requestId: req.id,
              userId: targetUserId,
              previousStage: req.current_stage,
              actionTaken: 'error',
              authStatus: 'absent',
              error: finalizeErr.message,
            };
          }
        }

        // CASE B: User still exists in Supabase Auth
        let lastCaseBStage: DeletionStage = (req.current_stage as DeletionStage) || 'stage_1_initiated';
        const recordResumeStage = async (stage: DeletionStage) => {
          lastCaseBStage = stage;
          const { error: stageErr } = await (adminClient as any)
            .from('account_deletion_requests')
            .update({
              current_stage: stage,
              status: 'processing',
              ...(stage === 'stage_2_identity_records_cleaned'
                ? { email_keyed_cleanup_completed: true }
                : {}),
              updated_at: new Date().toISOString(),
            })
            .eq('id', req.id);
          if (stageErr) {
            throw new Error(`Failed to persist recovery stage ${stage}: ${stageErr.message}`);
          }
        };

        try {
          // Reuse verified manifest if present; otherwise discover & persist while Auth user still exists
          let manifest: DeletionCleanupManifest;
          if (isTrustworthyCleanupManifest(req.cleanup_manifest, targetUserId)) {
            manifest = req.cleanup_manifest;
          } else {
            manifest = await discoverUserCleanupManifest(adminClient, targetUserId);
            const { error: manifestSaveErr } = await (adminClient as any)
              .from('account_deletion_requests')
              .update({
                cleanup_manifest: manifest,
                updated_at: new Date().toISOString(),
              })
              .eq('id', req.id);
            if (manifestSaveErr) {
              throw new Error(`Failed to persist cleanup manifest during resume: ${manifestSaveErr.message}`);
            }
          }

          const verifiedManifest = await verifyPersistedCleanupManifestBeforeAuthDeletion(
            adminClient,
            req.id,
            targetUserId
          );

          // Resume remaining pipeline using privileged admin client; never pass userId UUID to admin.signOut(jwt).
          // admin.deleteUser() permanently removes auth.users and cascades auth.sessions & refresh token invalidation.
          await executeUserDataCleanupStages({
            adminClient,
            userId: targetUserId,
            userEmail: recoveredUserEmail,
            manifest: verifiedManifest,
            onStageCompleted: recordResumeStage,
            skipSessionRevocation: true,
          });

          // Re-verify persisted manifest right before Auth deletion
          await verifyPersistedCleanupManifestBeforeAuthDeletion(adminClient, req.id, targetUserId);

          // Delete Supabase Auth user (hard delete cascades GoTrue sessions & refresh tokens)
          const { error: delErr } = await adminClient.auth.admin.deleteUser(targetUserId);
          if (delErr && !delErr.message?.toLowerCase().includes('not found')) {
            throw new Error(`Failed to delete user credentials: ${delErr.message}`);
          }

          // Verify resulting state
          if (typeof adminClient.auth.admin.getUserById === 'function') {
            const { data: postDelData, error: postDelErr } = await adminClient.auth.admin.getUserById(targetUserId);
            const verifiedGone =
              !postDelData?.user &&
              (postDelErr?.message?.toLowerCase().includes('not found') || postDelErr?.status === 404);
            if (postDelData?.user && !verifiedGone) {
              throw new Error('Supabase Auth user still exists after deletion; state unconfirmed.');
            }
          }

          await recordResumeStage('stage_10_auth_deleted');

          // Finalize ledger
          const { error: finalizeErr } = await (adminClient as any)
            .from('account_deletion_requests')
            .update({
              status: 'completed',
              current_stage: 'completed',
              completed_at: new Date().toISOString(),
              error_message: null,
              // Recovery is no longer needed after successful completion.
              // Clear direct identity and recovery-only identifiers, as in the direct path.
              user_id: null,
              cleanup_manifest: null,
              ip_address_hash: null,
              updated_at: new Date().toISOString(),
            })
            .eq('id', req.id);

          if (finalizeErr) {
            throw new Error(`Failed to finalize deletion ledger: ${finalizeErr.message}`);
          }

          return {
            requestId: req.id,
            userId: targetUserId,
            previousStage: req.current_stage,
            actionTaken: 'resumed_and_completed',
            authStatus: 'present',
            details:
              'Successfully resumed ordered manifest-driven cleanup, deleted Auth credentials (cascading sessions), verified absence, and finalized ledger.',
          };
        } catch (resumeErr: any) {
          try {
            await (adminClient as any)
              .from('account_deletion_requests')
              .update({
                status: 'failed',
                current_stage: lastCaseBStage,
                error_message: resumeErr.message,
                updated_at: new Date().toISOString(),
              })
              .eq('id', req.id);
          } catch {
            // Best-effort ledger error recording
          }
          return {
            requestId: req.id,
            userId: targetUserId,
            previousStage: req.current_stage,
            actionTaken: 'error',
            authStatus: 'present',
            error: resumeErr.message,
          };
        }
      });

      if (outcome.actionTaken === 'finalized') summary.finalizedCount++;
      else if (outcome.actionTaken === 'resumed_and_completed') summary.resumedCount++;
      else if (outcome.actionTaken === 'manual_review_required') summary.manualReviewCount++;
      else if (outcome.actionTaken === 'skipped_in_flight') summary.skippedCount++;
      else summary.errorCount++;

      summary.items.push(outcome);
    }
  } catch (err: any) {
    summary.success = false;
  }

  return summary;
}
