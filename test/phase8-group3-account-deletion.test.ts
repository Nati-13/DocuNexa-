import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  executeAccountDeletion,
  verifyRecentCredentials,
  reconcileIncompleteAccountDeletions,
  discoverUserCleanupManifest,
  isTrustworthyCleanupManifest,
  DOCUMENTED_RETENTION_EXCEPTIONS,
  hashUserEmail,
  DeletionCleanupManifest,
} from '../src/lib/account/accountDeletion';
import {
  setMockServerSupabaseClient,
  setMockAdminSupabaseClient,
} from '../src/lib/supabase/server';

const ROOT = path.resolve(__dirname, '..');

console.log('--- RUNNING PHASE 8 GROUP 3: ACCOUNT DELETION & PRIVACY RIGHTS TESTS ---');

// Mock state tracker for verifying database operations
let updatedTables: Record<string, any[]> = {};
let deletedTables: Record<string, any[]> = {};
let insertedTables: Record<string, any[]> = {};
let operationLog: string[] = [];
let authDeletedUsers: string[] = [];
let authSignedOutUsers: string[] = [];
let aiUsageRpcCalls: Array<{ name: string; args: Record<string, any> }> = [];

function resetMocks() {
  updatedTables = {};
  deletedTables = {};
  insertedTables = {};
  operationLog = [];
  authDeletedUsers = [];
  authSignedOutUsers = [];
  aiUsageRpcCalls = [];
}

function buildTestManifest(params: {
  targetUserId: string;
  ticketIds?: string[];
  directConversationIds?: string[];
  ticketConversationIds?: string[];
}): DeletionCleanupManifest {
  const directConversationIds = params.directConversationIds ?? [];
  const ticketConversationIds = params.ticketConversationIds ?? [];
  const conversationIds = Array.from(new Set([...directConversationIds, ...ticketConversationIds])).sort();
  return {
    version: 1,
    targetUserId: params.targetUserId,
    ticketIds: params.ticketIds ?? [],
    directConversationIds,
    ticketConversationIds,
    conversationIds,
    complete: true,
    discoveredAt: new Date().toISOString(),
  };
}

function createTestMockAdminClient(options: {
  conversations?: any[];
  tickets?: any[];
  chatMessages?: any[];
  chatMessagesFail?: boolean | (() => boolean);
  manifestPersistFail?: boolean;
  manifestReadFail?: boolean;
  getUserByIdHandler?: (id: string) => Promise<any>;
  deletionRequests?: any[];
  simulateCasConflictForRequestId?: string;
  aiUsageRpcFail?: boolean;
} = {}) {
  const conversations = options.conversations ?? [{ id: 'conv_123', channel: 'web', session_id: 'synthetic-web-session', telegram_chat_id: null }];
  const tickets = options.tickets ?? [{ id: 'ticket_123' }];
  const chatMessages = options.chatMessages ?? null;
  const deletionRequests = options.deletionRequests ?? [];
  let seqId = 1;
  const shouldFailChat = () =>
    typeof options.chatMessagesFail === 'function' ? options.chatMessagesFail() : Boolean(options.chatMessagesFail);

  type FilterOp = { type: 'eq' | 'in'; col: string; val: any };

  const matchRow = (row: any, filters: FilterOp[], tableName: string): boolean => {
    for (const f of filters) {
      if (f.type === 'eq') {
        if ((tableName === 'support_conversations' || tableName === 'support_tickets') && row[f.col] === undefined) {
          continue;
        }
        if (row[f.col] !== f.val) return false;
      } else {
        if ((tableName === 'support_conversations' || tableName === 'support_tickets') && row[f.col] === undefined) {
          if (f.col === 'ticket_id') return false;
          if (f.col === 'id') return Array.isArray(f.val) && f.val.includes(row.id);
        }
        if (!Array.isArray(f.val) || !f.val.includes(row[f.col])) return false;
      }
    }
    return true;
  };

  const getStoreRows = (tableName: string): any[] | null => {
    if (tableName === 'support_conversations') return conversations;
    if (tableName === 'support_tickets') return tickets;
    if (tableName === 'support_chat_messages') return chatMessages;
    if (tableName === 'account_deletion_requests') return deletionRequests;
    return null;
  };

  const toFilterObject = (filters: FilterOp[]) => {
    const out: Record<string, any> = {};
    for (const f of filters) out[f.col] = f.val;
    return out;
  };

  const chain = (tableName: string) => {
    const obj: any = {
      select: (_cols?: string) => {
        const filters: FilterOp[] = [];
        let singleMode: 'none' | 'maybeSingle' | 'single' = 'none';

        const runSelect = async () => {
          if (tableName === 'account_deletion_requests' && options.manifestReadFail && filters.some((f) => f.col === 'id')) {
            return { data: null, error: { message: 'Simulated manifest read verification error' } };
          }
          const rows = getStoreRows(tableName);
          if (rows) {
            const matched = rows.filter((r) => matchRow(r, filters, tableName));
            if (singleMode === 'maybeSingle' || singleMode === 'single') {
              return { data: matched[0] ?? null, error: null };
            }
            return { data: matched.map((r) => ({ ...r })), error: null };
          }
          if (singleMode === 'maybeSingle' || singleMode === 'single') {
            return { data: { id: 'mock_row_123' }, error: null };
          }
          return { data: [{ id: 'mock_row_123' }], error: null };
        };

        const builder: any = {
          eq: (col: string, val: any) => {
            filters.push({ type: 'eq', col, val });
            return builder;
          },
          in: (col: string, vals: any[]) => {
            filters.push({ type: 'in', col, val: vals });
            return builder;
          },
          maybeSingle: () => {
            singleMode = 'maybeSingle';
            return runSelect();
          },
          single: () => {
            singleMode = 'single';
            return runSelect();
          },
          then: (onFulfilled: any, onRejected?: any) => runSelect().then(onFulfilled, onRejected),
        };
        return builder;
      },
      insert: (payload: any) => {
        if (tableName === 'account_deletion_requests' && options.manifestPersistFail) {
          return {
            select: () => ({
              maybeSingle: () => Promise.resolve({ data: null, error: { message: 'Simulated ledger manifest persistence outage' } }),
              single: () => Promise.resolve({ data: null, error: { message: 'Simulated ledger manifest persistence outage' } }),
            }),
          };
        }
        operationLog.push('insert:' + tableName);
        insertedTables[tableName] = insertedTables[tableName] || [];
        insertedTables[tableName].push(payload);
        const insertedRow = {
          id: payload.id || (seqId === 1 ? 'req_mock_123' : `req_mock_${seqId}`),
          updated_at: new Date().toISOString(),
          ...payload,
        };
        seqId++;
        const rows = getStoreRows(tableName);
        if (rows) {
          rows.push(insertedRow);
        }
        return {
          select: () => ({
            maybeSingle: () => Promise.resolve({ data: { ...insertedRow }, error: null }),
            single: () => Promise.resolve({ data: { ...insertedRow }, error: null }),
          }),
        };
      },
      update: (payload: any) => {
        const queryData = { ...payload };
        const filters: FilterOp[] = [];
        let returnSelected = false;

        const runUpdate = async () => {
          if (shouldFailChat() && tableName === 'support_chat_messages') {
            operationLog.push('update_fail:' + tableName);
            return { data: null, error: { message: 'Database constraint violation during redaction' } };
          }
          if (tableName === 'account_deletion_requests' && options.manifestPersistFail && queryData.cleanup_manifest) {
            operationLog.push('update_fail:' + tableName);
            return { data: null, error: { message: 'Simulated ledger manifest update outage' } };
          }
          if (
            tableName === 'account_deletion_requests' &&
            options.simulateCasConflictForRequestId &&
            returnSelected &&
            filters.some((f) => f.col === 'id' && f.val === options.simulateCasConflictForRequestId)
          ) {
            return { data: [], error: null };
          }

          operationLog.push('update:' + tableName);
          updatedTables[tableName] = updatedTables[tableName] || [];
          updatedTables[tableName].push({ filter: toFilterObject(filters), update: queryData });

          const rows = getStoreRows(tableName);
          const updatedMatched: any[] = [];
          if (rows) {
            for (const r of rows) {
              if (matchRow(r, filters, tableName)) {
                Object.assign(r, queryData);
                updatedMatched.push({ ...r });
              }
            }
          }
          return { data: returnSelected ? updatedMatched : null, error: null };
        };

        const builder: any = {
          eq: (col: string, val: any) => {
            filters.push({ type: 'eq', col, val });
            return builder;
          },
          in: (col: string, vals: any[]) => {
            filters.push({ type: 'in', col, val: vals });
            return builder;
          },
          select: (_cols?: string) => {
            returnSelected = true;
            return builder;
          },
          then: (onFulfilled: any, onRejected?: any) => runUpdate().then(onFulfilled, onRejected),
        };
        return builder;
      },
      delete: () => {
        return {
          eq: (col: string, val: any) => {
            operationLog.push('delete:' + tableName);
            deletedTables[tableName] = deletedTables[tableName] || [];
            deletedTables[tableName].push({ [col]: val });
            return Promise.resolve({ data: null, error: null });
          },
        };
      },
    };
    return obj;
  };

  return {
    from: (table: string) => chain(table),
    rpc: async (name: string, args: Record<string, any>) => {
      aiUsageRpcCalls.push({ name, args });
      if (options.aiUsageRpcFail) {
        return { data: null, error: { message: 'Simulated durable AI usage unlink failure' } };
      }
      return {
        data: {
          success: true,
          legacy_rows_unlinked: 0,
          reservations_pseudonymized: 0,
          daily_counters_pseudonymized: 0,
          pending_reservations_cancelled: 0,
        },
        error: null,
      };
    },
    auth: {
      admin: {
        signOut: async (id: string, scope: string) => {
          authSignedOutUsers.push(`${id}:${scope}`);
          return { error: null };
        },
        deleteUser: async (id: string) => {
          operationLog.push('auth_deleteUser:' + id);
          authDeletedUsers.push(id);
          return { data: { user: { id, email: 'resume@example.com' } }, error: null };
        },
        getUserById: options.getUserByIdHandler || (async (id: string) => {
          if (authDeletedUsers.includes(id)) {
            return { data: { user: null }, error: { message: 'User not found', status: 404 } };
          }
          return { data: { user: { id, email: 'resume@example.com' } }, error: null };
        }),
      },
    },
  };
}

function createTestMockServerClient(options: {
  passwordValid?: boolean;
  hasMfaEnrolled?: boolean;
  validTotpCode?: string;
} = {}) {
  const { passwordValid = true, hasMfaEnrolled = false, validTotpCode = '123456' } = options;
  let currentAssuranceLevel = 'aal1';

  let activeAccessToken = 'mock.user.jwt.usr_123';

  return {
    auth: {
      signInWithPassword: async ({ email, password }: any) => {
        if (passwordValid && password === 'ValidPassword123!') {
          return {
            data: { user: { id: 'usr_mock_123', email }, session: { access_token: activeAccessToken } },
            error: null,
          };
        }
        return { data: { user: null, session: null }, error: { message: 'Invalid login credentials' } };
      },
      getSession: async () => ({
        data: { session: { access_token: activeAccessToken } },
        error: null,
      }),
      getUser: async () => ({
        data: { user: { id: 'usr_mock_123', email: 'testuser@example.com' } },
        error: null,
      }),
      signOut: async () => ({ error: null }),
      mfa: {
        listFactors: async () => {
          if (hasMfaEnrolled) {
            return {
              data: {
                all: [{ id: 'factor_totp_123', factorType: 'totp', status: 'verified' }],
                totp: [{ id: 'factor_totp_123', factorType: 'totp', status: 'verified' }],
              },
              error: null,
            };
          }
          return { data: { all: [], totp: [] }, error: null };
        },
        challenge: async ({ factorId }: any) => {
          return { data: { id: 'challenge_123', factorId }, error: null };
        },
        verify: async ({ factorId, challengeId, code }: any) => {
          if (code === validTotpCode) {
            currentAssuranceLevel = 'aal2';
            activeAccessToken = 'mock.mfa.aal2.jwt.usr_123';
            return { data: { user: { id: 'usr_mock_123' }, session: { access_token: activeAccessToken } }, error: null };
          }
          return { data: null, error: { message: 'Invalid or expired TOTP code' } };
        },
        getAuthenticatorAssuranceLevel: async () => ({
          data: { currentLevel: currentAssuranceLevel, nextLevel: 'aal2' },
          error: null,
        }),
      },
    },
  };
}

(async () => {
  // Test 1: Explicit confirmation guard (fails if confirmation !== 'DELETE')
  console.log('Test 1: Explicit confirmationText === "DELETE" enforcement');
  {
    resetMocks();
    setMockServerSupabaseClient(createTestMockServerClient({ passwordValid: true }));
    setMockAdminSupabaseClient(createTestMockAdminClient());

    const result = await executeAccountDeletion({
      userId: 'usr_mock_123',
      userEmail: 'testuser@example.com',
      currentPassword: 'ValidPassword123!',
      confirmationText: 'delete', // lowercase must fail
    });

    assert.equal(result.success, false);
    assert.match(result.error || '', /Explicit confirmation required/i);
    assert.equal(authDeletedUsers.length, 0, 'Must not delete user on invalid confirmation');
    console.log('✓ Test 1 Passed: Strict "DELETE" confirmation requirement enforced.');
  }

  // Test 2: Re-Authentication enforcement (wrong password fails)
  console.log('Test 2: Re-authentication enforcement with invalid password');
  {
    resetMocks();
    setMockServerSupabaseClient(createTestMockServerClient({ passwordValid: false }));
    setMockAdminSupabaseClient(createTestMockAdminClient());

    const result = await executeAccountDeletion({
      userId: 'usr_mock_123',
      userEmail: 'testuser@example.com',
      currentPassword: 'WrongPassword!',
      confirmationText: 'DELETE',
    });

    assert.equal(result.success, false);
    assert.match(result.error || '', /Re-authentication failed/i);
    assert.equal(authDeletedUsers.length, 0, 'Must not delete user on failed password');
    console.log('✓ Test 2 Passed: Re-authentication password verification enforced.');
  }

  // Test 3: Multi-Factor Authentication (TOTP / AAL2) Enforcement
  console.log('Test 3: MFA enforcement for accounts with enrolled TOTP factors');
  {
    resetMocks();
    // 3a: Account has MFA enrolled, but request does not supply totpCode
    setMockServerSupabaseClient(createTestMockServerClient({ passwordValid: true, hasMfaEnrolled: true }));
    setMockAdminSupabaseClient(createTestMockAdminClient());

    const mfaMissingResult = await executeAccountDeletion({
      userId: 'usr_mock_123',
      userEmail: 'testuser@example.com',
      currentPassword: 'ValidPassword123!',
      confirmationText: 'DELETE',
    });

    assert.equal(mfaMissingResult.success, false);
    assert.equal(mfaMissingResult.mfaRequired, true, 'Must indicate mfaRequired = true');
    assert.match(mfaMissingResult.error || '', /Multi-factor authentication.*TOTP.*required/i);
    assert.equal(authDeletedUsers.length, 0, 'Must not delete user when TOTP code is missing');

    // 3b: Account has MFA enrolled, supplies invalid totpCode
    const mfaInvalidResult = await executeAccountDeletion({
      userId: 'usr_mock_123',
      userEmail: 'testuser@example.com',
      currentPassword: 'ValidPassword123!',
      confirmationText: 'DELETE',
      totpCode: '000000', // wrong code
    });

    assert.equal(mfaInvalidResult.success, false);
    assert.match(mfaInvalidResult.error || '', /Invalid or expired TOTP/i);
    assert.equal(authDeletedUsers.length, 0, 'Must not delete user with invalid TOTP');

    // 3c: Account has MFA enrolled, supplies valid totpCode (elevates to AAL2)
    const mfaValidResult = await executeAccountDeletion({
      userId: 'usr_mock_123',
      userEmail: 'testuser@example.com',
      currentPassword: 'ValidPassword123!',
      confirmationText: 'DELETE',
      totpCode: '123456', // correct code
    });

    assert.equal(mfaValidResult.success, true);
    assert.equal(mfaValidResult.lastStageCompleted, 'completed');
    assert.ok(authDeletedUsers.includes('usr_mock_123'), 'Must delete user after valid MFA verification');
    console.log('✓ Test 3 Passed: Multi-Factor Authentication (TOTP & AAL2) strictly enforced.');
  }

  // Test 4: Complete Staged Deletion Lifecycle & Data Cleanup
  console.log('Test 4: Full staged deletion lifecycle and statutory data anonymization');
  {
    resetMocks();
    setMockServerSupabaseClient(createTestMockServerClient({ passwordValid: true }));
    setMockAdminSupabaseClient(createTestMockAdminClient());

    const result = await executeAccountDeletion({
      userId: 'usr_mock_123',
      userEmail: 'testuser@example.com',
      currentPassword: 'ValidPassword123!',
      confirmationText: 'DELETE',
      ipAddress: '198.51.100.45',
    });

    assert.equal(result.success, true);
    assert.equal(result.lastStageCompleted, 'completed');
    assert.ok(result.retentionExceptions.length >= 3, 'Must return documented retention exceptions');

    // Verify payment orders were anonymized (user_id = null)
    const paymentUpdates = updatedTables['payment_orders'] || [];
    assert.ok(paymentUpdates.length > 0, 'Must update payment_orders to unlink user_id');
    assert.equal(paymentUpdates[0].update.user_id, null);

    // Coupon redemption audit rows must be retained while only their user link is removed.
    const couponRedemptionUpdates = updatedTables['coupon_redemptions'] || [];
    assert.ok(couponRedemptionUpdates.length > 0, 'Must retain and unlink coupon_redemptions');
    assert.equal(couponRedemptionUpdates[0].update.user_id, null);

    // Durable AI usage records must be pseudonymized by the database RPC, not the legacy table API.
    assert.ok(
      aiUsageRpcCalls.some((call) => call.name === 'unlink_account_ai_usage_v2' && call.args.p_user_id === 'usr_mock_123'),
      'Must invoke the service-role AI usage unlink RPC for the deleting user'
    );

    // Verify support tickets were unlinked and redacted
    const ticketUpdates = updatedTables['support_tickets'] || [];
    assert.ok(ticketUpdates.length > 0, 'Must anonymize support_tickets');
    assert.equal(ticketUpdates[0].update.user_id, null);
    assert.equal(ticketUpdates[0].update.email, 'deleted-user@anonymized.docunexa.local');
    assert.equal(ticketUpdates[0].update.name, 'Deleted User');
    assert.equal(ticketUpdates[0].update.subject, 'Deleted user support request');
    assert.equal(ticketUpdates[0].update.message, '[Message redacted upon user account deletion]');
    assert.equal(ticketUpdates[0].update.admin_notes, null);
    assert.equal(ticketUpdates[0].update.telegram_chat_id, null);

    // Verify support conversations were unlinked (F-03)
    const convUpdates = updatedTables['support_conversations'] || [];
    assert.ok(convUpdates.length > 0, 'Must unlink support_conversations');
    assert.equal(convUpdates[0].update.user_id, null);
    assert.ok(convUpdates[0].update.session_id.startsWith('deleted-session:'));
    assert.equal(convUpdates[0].update.telegram_chat_id, null);

    // Verify support chat messages were redacted (F-03)
    const msgUpdates = updatedTables['support_chat_messages'] || [];
    assert.ok(msgUpdates.length > 0, 'Must redact support_chat_messages');
    assert.equal(msgUpdates[0].update.message_text, '[Message redacted upon user account deletion]');
    const telegramUpdates = updatedTables['telegram_support_tickets'] || [];
    assert.ok(telegramUpdates.length > 0);
    assert.equal(telegramUpdates[0].update.customer_user_id, null);
    assert.equal(telegramUpdates[0].update.customer_message_id, null);
    assert.equal(telegramUpdates[0].update.update_id, null);
    assert.equal(telegramUpdates[0].update.has_media, false);
    assert.equal(telegramUpdates[0].update.media_type, null);
    assert.equal(telegramUpdates[0].update.delivery_status, 'resolved');
    assert.equal(telegramUpdates[0].update.ticket_status, 'closed');
    assert.equal(telegramUpdates[0].update.customer_acknowledged, true);
    assert.equal(telegramUpdates[0].update.message_text, '[Message redacted upon user account deletion]');
    assert.ok(telegramUpdates[0].update.customer_chat_id.startsWith('deleted-chat:'));
    assert.ok((updatedTables['telegram_support_mappings'] || []).length > 0);

    // Verify legal acceptances unlinked
    const legalUpdates = updatedTables['legal_acceptances'] || [];
    assert.ok(legalUpdates.length > 0, 'Must unlink legal_acceptances');
    assert.equal(legalUpdates[0].update.user_id, null);

    // Verify active sessions revoked with genuine JWT (never a user UUID)
    assert.ok(
      authSignedOutUsers.includes('mock.user.jwt.usr_123:global'),
      'Must revoke active sessions using verified user JWT with global scope'
    );
    assert.ok(
      !authSignedOutUsers.some((entry) => entry.startsWith('usr_mock_123:')),
      'Must NEVER pass a user UUID where GoTrue expects a JWT'
    );

    // Verify profile deleted
    const profileDeletes = deletedTables['profiles'] || [];
    assert.ok(profileDeletes.some((p) => p.id === 'usr_mock_123'), 'Must delete profile record');

    assert.ok((deletedTables['account_login_attempts'] || []).some((row) => row.email === 'testuser@example.com'));
    assert.ok((deletedTables['password_resets'] || []).some((row) => row.user_id === 'usr_mock_123'));
    assert.ok((deletedTables['password_resets'] || []).some((row) => row.email === 'testuser@example.com'));
    assert.ok((updatedTables['analytics_events'] || []).some((row) => row.update.user_id === null));

    // Verify Supabase Auth user deleted
    assert.ok(authDeletedUsers.includes('usr_mock_123'), 'Must delete Supabase Auth user credentials');

    // Verify audit ledger insert with staged tracking
    const deletionInserts = insertedTables['account_deletion_requests'] || [];
    assert.ok(deletionInserts.length > 0, 'Must record deletion request in audit ledger');
    assert.equal(deletionInserts[0].user_id, 'usr_mock_123');
    assert.equal(deletionInserts[0].current_stage, 'stage_1_initiated');
    assert.ok(
      (updatedTables['account_deletion_requests'] || []).some((entry) => entry.update.email_keyed_cleanup_completed === true),
      'Must persist email-keyed cleanup completion before deleting Auth credentials'
    );

    const completedDeletionUpdate = (updatedTables['account_deletion_requests'] || [])
      .find((entry) => entry.update.status === 'completed');
    assert.ok(completedDeletionUpdate, 'Must finalize the deletion audit row');
    assert.equal(completedDeletionUpdate.update.user_id, null,
      'Completed audit rows must not retain the raw Auth user ID');
    assert.equal(completedDeletionUpdate.update.cleanup_manifest, null,
      'Completed audit rows must discard the recovery manifest');
    assert.equal(completedDeletionUpdate.update.ip_address_hash, null,
      'Completed audit rows must discard the IP hash after recovery is no longer needed');

    console.log('✓ Test 4 Passed: Complete staged deletion lifecycle, coupon retention, and v2 AI usage unlink verified.');
  }

  // Test 4b: AI-usage unlink failure must stop account deletion before session/profile/Auth removal.
  console.log('Test 4b: Fail-closed behavior when durable AI usage unlinking fails');
  {
    resetMocks();
    setMockServerSupabaseClient(createTestMockServerClient({ passwordValid: true }));
    setMockAdminSupabaseClient(createTestMockAdminClient({ aiUsageRpcFail: true }));

    const result = await executeAccountDeletion({
      userId: 'usr_mock_123',
      userEmail: 'testuser@example.com',
      currentPassword: 'ValidPassword123!',
      confirmationText: 'DELETE',
    });

    assert.equal(result.success, false);
    assert.match(result.error || '', /Failed to unlink AI usage history/);
    assert.equal(authDeletedUsers.length, 0, 'Must not delete Auth user when AI usage unlink fails');
    assert.equal((deletedTables['profiles'] || []).length, 0, 'Must not delete profile when AI usage unlink fails');
  }

  // Test 5: Idempotent Execution when auth user is already absent
  console.log('Test 5: Idempotent execution when auth user is already absent');
  {
    resetMocks();
    setMockServerSupabaseClient(createTestMockServerClient({ passwordValid: true }));
    const mockAdmin = createTestMockAdminClient();
    (mockAdmin.auth.admin as any).deleteUser = async () => ({
      data: null,
      error: { message: 'User not found' },
    });
    (mockAdmin.auth.admin as any).getUserById = async () => ({
      data: { user: null },
      error: { message: 'User not found', status: 404 },
    });
    setMockAdminSupabaseClient(mockAdmin);

    const result = await executeAccountDeletion({
      userId: 'usr_mock_123',
      userEmail: 'testuser@example.com',
      currentPassword: 'ValidPassword123!',
      confirmationText: 'DELETE',
    });

    assert.equal(result.success, true, 'Should succeed gracefully if user is already deleted');
    console.log('✓ Test 5 Passed: Idempotent deletion safety verified.');
  }

  // Test 6: Route Handler Security Guards & Origin Validation (F-09)
  console.log('Test 6: POST /api/account/delete security guard and origin validation inspection');
  {
    const routeContent = fs.readFileSync(
      path.join(ROOT, 'src/app/api/account/delete/route.ts'),
      'utf8'
    );

    assert.match(routeContent, /guardApiRequest/, 'Must invoke guardApiRequest');
    assert.match(routeContent, /rateLimitAction:\s*['"]account_deletion['"]/, 'Must enforce rate limiting');
    assert.match(routeContent, /createServerSupabaseClient/, 'Must create authenticated client');
    assert.match(routeContent, /supabase\.auth\.getUser\(\)/, 'Must verify session server-side');
    assert.match(routeContent, /confirmationText\s*!==\s*['"]DELETE['"]/, 'Must validate confirmation text');
    assert.match(routeContent, /originUrl/, 'Must parse and validate Origin header');
    assert.match(routeContent, /Untrusted origin/, 'Must reject untrusted cross-origin requests');
    assert.match(routeContent, /mfaRequired/, 'Must propagate mfaRequired to client');
    assert.doesNotMatch(routeContent, /in compliance with (?:GDPR|CCPA)/i,
      'Must not claim legal compliance while retention treatment is unconfirmed');
    assert.match(routeContent, /retention exceptions returned with this response/i,
      'Must direct the customer to the retention exceptions returned by the API');

    console.log('✓ Test 6 Passed: Route security guards and Origin validation verified.');
  }

  // Test 7: Database Migration Inspection (F-05 & F-08)
  console.log('Test 7: Database migration foreign key, audit ledger, and disclosures inspection');
  {
    const migrationContent = fs.readFileSync(
      path.join(ROOT, 'supabase/migrations/20261124160000_phase8_account_deletion.sql'),
      'utf8'
    );

    const retentionCompatibilityMigration = fs.readFileSync(
      path.join(ROOT, 'supabase/migrations/20261207133907_phase8_account_deletion_coupon_and_ai_usage_retention.sql'),
      'utf8'
    );

    const emailCleanupFlagMigration = fs.readFileSync(
      path.join(ROOT, 'supabase/migrations/20261207140302_phase8_email_keyed_cleanup_completion_flag.sql'),
      'utf8'
    );

    assert.match(
      migrationContent,
      /payment_orders\s+ALTER\s+COLUMN\s+user_id\s+DROP\s+NOT\s+NULL/i,
      'Migration must allow nullable user_id on payment_orders'
    );
    assert.match(
      migrationContent,
      /ON\s+DELETE\s+SET\s+NULL/i,
      'Migration must configure ON DELETE SET NULL'
    );
    assert.match(
      migrationContent,
      /current_stage\s+TEXT\s+NOT\s+NULL/i,
      'Migration must track current_stage in account_deletion_requests'
    );
    assert.match(
      migrationContent,
      /UNCONFIRMED/,
      'Migration comments must accurately disclose statutory retention schedule as UNCONFIRMED'
    );
    assert.doesNotMatch(
      migrationContent,
      /7-year statutory financial rules/i,
      'Migration comments must NOT claim unverified 7-year statutory rules'
    );

    assert.match(retentionCompatibilityMigration, /ALTER TABLE public\.coupon_redemptions\s+ALTER COLUMN user_id DROP NOT NULL/i);
    assert.match(retentionCompatibilityMigration, /coupon_redemptions_user_id_fkey[\s\S]*?ON DELETE SET NULL/i);
    assert.match(retentionCompatibilityMigration, /CREATE OR REPLACE FUNCTION public\.unlink_account_ai_usage_v2/i);
    assert.match(retentionCompatibilityMigration, /v_actor_id text := 'deleted:'/i);
    assert.match(retentionCompatibilityMigration, /UPDATE public\.ai_usage_reservations_v2[\s\S]*?user_id = NULL/i);
    assert.match(retentionCompatibilityMigration, /to_regclass\('public\.ai_usage_ledger'\)/i);
    assert.match(retentionCompatibilityMigration, /REVOKE ALL ON FUNCTION public\.unlink_account_ai_usage_v2\(uuid\)/i);
    assert.match(emailCleanupFlagMigration, /ADD COLUMN IF NOT EXISTS email_keyed_cleanup_completed boolean NOT NULL DEFAULT false/i);
    assert.match(retentionCompatibilityMigration, /GRANT EXECUTE ON FUNCTION public\.unlink_account_ai_usage_v2\(uuid\) TO service_role/i);
    console.log('✓ Test 7 Passed: Additive database migration verified.');
  }

  // Test 8: DeleteAccountModal UI Accessibility & Disclosures Inspection
  console.log('Test 8: DeleteAccountModal accessibility, TOTP input, and disclosures inspection');
  {
    const modalContent = fs.readFileSync(
      path.join(ROOT, 'src/components/account/DeleteAccountModal.tsx'),
      'utf8'
    );

    assert.match(modalContent, /role=["']dialog["']/, 'Must declare role="dialog"');
    assert.match(modalContent, /aria-modal=["']true["']/, 'Must declare aria-modal="true"');
    assert.match(modalContent, /type=["']password["']/, 'Must provide password input');
    assert.match(modalContent, /hasMfaEnrolled/, 'Must support conditional MFA TOTP code input');
    assert.match(modalContent, /reauth-totp/, 'Must provide TOTP input ID');
    assert.match(modalContent, /UNCONFIRMED/, 'Must disclose statutory retention schedule as UNCONFIRMED');
    assert.doesNotMatch(modalContent, /Statutory Financial Retention/i,
      'Must not label an unconfirmed retention schedule as an established statutory requirement');

    assert.match(modalContent, /AI usage history \(tokens and costs\) is retained under a newly generated random actor identifier/i,
      'Must disclose unresolved v2 AI-usage identifier retention treatment');
    assert.match(modalContent, /one-way hash of the request email remains in the deletion audit log/i,
      'Must disclose the retained request-email hash and unconfirmed retention period');

    assert.match(modalContent, /Public Blockchain Immutability Notice/, 'Must disclose blockchain immutability notice');
    console.log('✓ Test 8 Passed: DeleteAccountModal accessibility, MFA input, and disclosures verified.');
  }

  // Test 9: Privacy Policy Retention & Blockchain Disclosures Inspection
  console.log('Test 9: Privacy Policy UNCONFIRMED retention schedule and blockchain notice');
  {
    const privacyContent = fs.readFileSync(
      path.join(ROOT, 'src/app/privacy-policy/page.tsx'),
      'utf8'
    );

    assert.match(privacyContent, /Schedule:\s*UNCONFIRMED/i, 'Privacy Policy must designate retention schedule as UNCONFIRMED');
    assert.match(privacyContent, /Public Blockchain Immutability/i, 'Privacy Policy must disclose blockchain immutability');
    assert.doesNotMatch(privacyContent, /for up to 7 years/i, 'Privacy policy must NOT claim unverified 7-year retention');
    console.log('✓ Test 9 Passed: Privacy Policy disclosures verified.');
  }

  // Test 10: Support deletion ordering, multiple conversations & scoping
  console.log('Test 10: Support deletion ordering, multiple conversations & scoping');
  {
    resetMocks();
    setMockServerSupabaseClient(createTestMockServerClient({ passwordValid: true }));

    // 10a: Failure before unlinking: If customer chat message redaction fails, conversations must NOT be unlinked!
    const failAdmin = createTestMockAdminClient({
      conversations: [
        { id: 'conv_A', channel: 'web', session_id: 'synthetic-web-session-A', telegram_chat_id: null },
        { id: 'conv_B', channel: 'telegram', session_id: null, telegram_chat_id: '123456789' },
      ],
      chatMessagesFail: true,
    });
    setMockAdminSupabaseClient(failAdmin);

    const failResult = await executeAccountDeletion({
      userId: 'usr_mock_123',
      userEmail: 'testuser@example.com',
      currentPassword: 'ValidPassword123!',
      confirmationText: 'DELETE',
    });

    assert.equal(failResult.success, false, 'Must fail closed when message redaction fails');
    assert.match(failResult.error || '', /Failed to redact customer support chat messages/i);
    assert.equal(
      (updatedTables['support_conversations'] || []).length,
      0,
      'Conversations must NOT be unlinked when chat message redaction fails'
    );

    // 10b: Successful redaction & unlinking across multiple conversations
    resetMocks();
    const successAdmin = createTestMockAdminClient({
      conversations: [
        { id: 'conv_A', channel: 'web', session_id: 'synthetic-web-session-A', telegram_chat_id: null },
        { id: 'conv_B', channel: 'telegram', session_id: null, telegram_chat_id: '123456789' },
      ],
      tickets: [{ id: 'ticket_1' }],
    });
    setMockAdminSupabaseClient(successAdmin);

    const successResult = await executeAccountDeletion({
      userId: 'usr_mock_123',
      userEmail: 'testuser@example.com',
      currentPassword: 'ValidPassword123!',
      confirmationText: 'DELETE',
    });

    assert.equal(successResult.success, true);
    const chatUpdates = updatedTables['support_chat_messages'] || [];
    assert.ok(chatUpdates.length > 0, 'Must redact support chat messages');
    assert.equal(chatUpdates[0].update.message_text, '[Message redacted upon user account deletion]');
    assert.equal(chatUpdates[0].filter.sender_role, undefined, 'Must redact all message roles in the verified conversation');
    assert.equal(chatUpdates[0].update.source_identifier, null, 'Must clear external message source identifiers');

    // Verify conversation IDs included both conversations
    assert.ok(chatUpdates[0].filter.conversation_id.includes('conv_A'));
    assert.ok(chatUpdates[0].filter.conversation_id.includes('conv_B'));

    // Verify conversations unlinked after redaction
    const convUpdates = updatedTables['support_conversations'] || [];
    assert.ok(convUpdates.length > 0, 'Must unlink conversations after redaction');
    assert.equal(convUpdates.length, 2, 'Must update each verified conversation exactly once');
    const webConversationUpdate = convUpdates.find((entry) => entry.filter.id === 'conv_A');
    const telegramConversationUpdate = convUpdates.find((entry) => entry.filter.id === 'conv_B');
    assert.ok(webConversationUpdate);
    assert.equal(webConversationUpdate.update.user_id, null);
    assert.ok(webConversationUpdate.update.session_id.startsWith('deleted-session:'));
    assert.equal(webConversationUpdate.update.telegram_chat_id, null);
    assert.ok(telegramConversationUpdate);
    assert.equal(telegramConversationUpdate.update.user_id, null);
    assert.equal(telegramConversationUpdate.update.session_id, null);
    assert.ok(/^\d+$/.test(telegramConversationUpdate.update.telegram_chat_id));
    assert.notEqual(telegramConversationUpdate.update.telegram_chat_id, '123456789');

    console.log('✓ Test 10 Passed: Support deletion ordering, channel-valid pseudonyms, multiple conversations & scoping verified.');
  }

  // Test 11: Auth Deletion Recovery - Absent User (with verified persisted manifest)
  console.log('Test 11: Auth deletion recovery when user already deleted from Auth');
  {
    resetMocks();
    const mockAdmin = createTestMockAdminClient({
      deletionRequests: [
        {
          id: 'req_abandoned_1',
          user_id: 'usr_absent_123',
          current_stage: 'stage_10_auth_deleted',
          email_keyed_cleanup_completed: true,
          status: 'processing',
          cleanup_manifest: buildTestManifest({
            targetUserId: 'usr_absent_123',
            ticketIds: ['ticket_123'],
            directConversationIds: ['conv_123'],
          }),
          updated_at: new Date(Date.now() - 3600000).toISOString(),
        },
      ],
      getUserByIdHandler: async (id: string) => {
        return { data: { user: null }, error: { message: 'User not found', status: 404 } };
      },
    });

    const recovery = await reconcileIncompleteAccountDeletions({
      requestId: 'req_abandoned_1',
      adminClient: mockAdmin,
    });

    assert.equal(recovery.success, true);
    assert.equal(recovery.finalizedCount, 1, 'Must finalize request');
    assert.equal(recovery.items[0].actionTaken, 'finalized');
    assert.equal(recovery.items[0].authStatus, 'absent');

    const ledgerUpdates = updatedTables['account_deletion_requests'] || [];
    assert.ok(ledgerUpdates.some((u) => u.update.status === 'completed'));
    console.log('✓ Test 11 Passed: Absent Auth user safely finalized in audit ledger.');
  }

  // Test 12: Auth Deletion Recovery - User Still Exists in Auth (Safely Resumes)
  console.log('Test 12: Auth deletion recovery when user still exists in Auth (safely resumes)');
  {
    resetMocks();
    let authUserDeleted = false;
    const resumeReq = {
      id: 'req_interrupted_2',
      user_id: 'usr_resume_456',
      current_stage: 'stage_2_messages_redacted',
      status: 'failed',
      cleanup_manifest: buildTestManifest({ targetUserId: 'usr_resume_456' }),
      updated_at: new Date(Date.now() - 3600000).toISOString(),
    };
    const mockAdmin = createTestMockAdminClient({
      deletionRequests: [resumeReq],
      getUserByIdHandler: async (id: string) => {
        if (authUserDeleted) {
          return { data: { user: null }, error: { message: 'User not found', status: 404 } };
        }
        return { data: { user: { id, email: 'concurrent@example.com' } }, error: null };
      },
    });

    (mockAdmin.auth.admin as any).deleteUser = async (id: string) => {
      authUserDeleted = true;
      authDeletedUsers.push(id);
      return { data: { user: { id } }, error: null };
    };

    const recovery = await reconcileIncompleteAccountDeletions({
      requestId: 'req_interrupted_2',
      adminClient: mockAdmin,
    });

    assert.equal(recovery.success, true);
    assert.equal(recovery.resumedCount, 1, 'Must resume and complete deletion');
    assert.equal(recovery.items[0].actionTaken, 'resumed_and_completed');
    assert.equal(recovery.items[0].authStatus, 'present');
    assert.ok(authDeletedUsers.includes('usr_resume_456'), 'Must call deleteUser during recovery');
    assert.equal(resumeReq.status, 'completed');
    const resumedFinal = (updatedTables['account_deletion_requests'] || [])
      .find((u) => u.update.status === 'completed');
    assert.ok(resumedFinal, 'Present-Auth recovery must finalize the audit record');
    assert.equal(resumedFinal.update.user_id, null);
    assert.equal(resumedFinal.update.cleanup_manifest, null);
    assert.equal(resumedFinal.update.ip_address_hash, null);
    console.log('✓ Test 12 Passed: User still in Auth successfully resumed and verified deleted.');
  }

  // Test 13: Auth Deletion Recovery - Service Outage Fail-Closed
  console.log('Test 13: Auth deletion recovery during service outage fails closed');
  {
    resetMocks();
    const mockAdmin = createTestMockAdminClient({
      deletionRequests: [
        {
          id: 'req_outage_3',
          user_id: 'usr_outage_789',
          current_stage: 'stage_9_profile_deleted',
          status: 'processing',
          updated_at: new Date(Date.now() - 3600000).toISOString(),
        },
      ],
      getUserByIdHandler: async () => {
        return { data: { user: null }, error: { message: 'Internal Server Error (500)', status: 500 } };
      },
    });

    const recovery = await reconcileIncompleteAccountDeletions({
      requestId: 'req_outage_3',
      adminClient: mockAdmin,
    });

    assert.equal(recovery.errorCount, 1, 'Must record error for outage');
    assert.equal(recovery.finalizedCount, 0, 'Must NOT falsely finalize on service outage');
    assert.equal(recovery.items[0].authStatus, 'lookup_error');
    console.log('✓ Test 13 Passed: Auth service outage fails closed without false finalization.');
  }

  // Test 14: Repeated and Concurrent Recovery Calls Idempotency
  console.log('Test 14: Repeated recovery calls on finalized requests are idempotent');
  {
    resetMocks();
    const mockAdmin = createTestMockAdminClient({
      deletionRequests: [
        {
          id: 'req_already_done',
          user_id: 'usr_done_999',
          current_stage: 'completed',
          status: 'completed',
        },
      ],
    });

    const recovery = await reconcileIncompleteAccountDeletions({
      requestId: 'req_already_done',
      adminClient: mockAdmin,
    });

    assert.equal(recovery.skippedCount, 1, 'Must safely skip completed request');
    assert.equal(recovery.finalizedCount, 0);
    assert.equal(recovery.resumedCount, 0);
    console.log('✓ Test 14 Passed: Idempotent recovery verified for already-completed requests.');
  }

  // Test 15: Privileged Reconciliation Route Security Guard Inspection
  console.log('Test 15: POST /api/admin/account-deletion/reconcile route security guard inspection');
  {
    const routeContent = fs.readFileSync(
      path.join(ROOT, 'src/app/api/admin/account-deletion/reconcile/route.ts'),
      'utf8'
    );

    assert.match(routeContent, /guardApiRequest/, 'Must invoke guardApiRequest');
    assert.match(routeContent, /allowedMethods:\s*\[['"]POST['"]\]/, 'Must restrict to POST method');
    assert.match(routeContent, /requireAdmin/, 'Must require administrator privileges');
    assert.match(routeContent, /CRON_SECRET/, 'Must support verified CRON_SECRET');
    assert.match(routeContent, /reconcileIncompleteAccountDeletions/, 'Must invoke reconciliation function');
    assert.match(routeContent, /401/, 'Must reject unauthorized callers');
    console.log('✓ Test 15 Passed: Privileged reconciliation route security guards verified.');
  }

  // Test 16: Absent Auth User Reconciliation Performs Every Remaining Ordered Cleanup Stage Using Manifest
  console.log('Test 16: Absent Auth user reconciliation executes full ordered support & data cleanup');
  {
    resetMocks();
    const absentReq = {
      id: 'req_absent_full_cleanup',
      user_id: 'usr_absent_early_123',
      current_stage: 'stage_2_identity_records_cleaned',
      email_keyed_cleanup_completed: true,
      status: 'processing',
      cleanup_manifest: buildTestManifest({
        targetUserId: 'usr_absent_early_123',
        ticketIds: ['ticket_absent_1'],
        directConversationIds: ['conv_absent_1', 'conv_absent_2'],
      }),
    };
    const mockAdmin = createTestMockAdminClient({
      conversations: [{ id: 'conv_absent_1', channel: 'web', session_id: 'synthetic-conv_absent_1', telegram_chat_id: null }, { id: 'conv_absent_2', channel: 'web', session_id: 'synthetic-conv_absent_2', telegram_chat_id: null }],
      tickets: [{ id: 'ticket_absent_1' }],
      deletionRequests: [absentReq],
      getUserByIdHandler: async () => ({
        data: { user: null },
        error: { message: 'User not found', status: 404 },
      }),
    });

    const recovery = await reconcileIncompleteAccountDeletions({
      requestId: 'req_absent_full_cleanup',
      adminClient: mockAdmin,
    });

    assert.equal(recovery.success, true);
    assert.equal(recovery.finalizedCount, 1, 'Test 16 recovery result: ' + JSON.stringify(recovery.items) + '; operations: ' + JSON.stringify(operationLog));
    assert.equal(recovery.errorCount, 0);
    assert.equal(recovery.items[0].actionTaken, 'finalized');
    assert.equal(recovery.items[0].authStatus, 'absent');

    // Verify customer support chat redaction & Telegram cleanup happened
    const chatUpdates = updatedTables['support_chat_messages'] || [];
    assert.equal(chatUpdates.length, 1, 'Test 16 support-chat redaction count; manifest: ' + JSON.stringify(absentReq.cleanup_manifest) + '; operations: ' + JSON.stringify(operationLog));
    assert.equal(chatUpdates[0].update.message_text, '[Message redacted upon user account deletion]');
    assert.equal(chatUpdates[0].filter.sender_role, undefined);
    assert.equal(chatUpdates[0].update.source_identifier, null);

    const tgUpdates = updatedTables['telegram_support_tickets'] || [];
    assert.equal(tgUpdates.length, 1, 'Test 16 Telegram ticket redaction count; manifest: ' + JSON.stringify(absentReq.cleanup_manifest) + '; operations: ' + JSON.stringify(operationLog));
    assert.equal(tgUpdates[0].update.customer_name, 'Deleted User');

    // Verify conversation unlinking occurred STRICTLY AFTER customer message redaction
    const msgIdx = operationLog.indexOf('update:support_chat_messages');
    const tgIdx = operationLog.indexOf('update:telegram_support_tickets');
    const convIdx = operationLog.indexOf('update:support_conversations');
    const ticketIdx = operationLog.indexOf('update:support_tickets');
    const profileIdx = operationLog.indexOf('delete:profiles');
    assert.ok(msgIdx >= 0 && tgIdx > msgIdx && convIdx > tgIdx && ticketIdx > convIdx && profileIdx > ticketIdx,
      'Must execute ordered stages: messages -> telegram -> unlink conversations -> anonymize tickets -> delete profile');

    // Verify support_tickets anonymization uses actual name & email columns
    const ticketUpdates = updatedTables['support_tickets'] || [];
    assert.ok(ticketUpdates.length > 0, 'Test 16 ticket anonymization must be recorded; operations: ' + JSON.stringify(operationLog));
    assert.equal(ticketUpdates[0].update.user_id, null);
    assert.equal(ticketUpdates[0].update.email, 'deleted-user@anonymized.docunexa.local');
    assert.equal(ticketUpdates[0].update.name, 'Deleted User');
    assert.equal(ticketUpdates[0].update.status, 'closed');

    // Verify financial, legal, AI telemetry unlinking and profile deletion
    assert.ok((updatedTables['payment_orders'] || []).length > 0, 'Test 16 payment rows must be unlinked; operations: ' + JSON.stringify(operationLog));
    assert.ok((updatedTables['legal_acceptances'] || []).length > 0, 'Test 16 legal acceptance rows must be unlinked; operations: ' + JSON.stringify(operationLog));
    assert.ok(
      aiUsageRpcCalls.some((call) => call.name === 'unlink_account_ai_usage_v2' && call.args.p_user_id === 'usr_absent_early_123'),
      'Recovery must invoke the durable v2 AI usage unlink RPC for the deleting user'
    );
    assert.ok((deletedTables['profiles'] || []).some((p) => p.id === 'usr_absent_early_123'), 'Test 16 profile deletion must be recorded; operations: ' + JSON.stringify(operationLog));

    // Verify final completion state
    assert.equal(absentReq.status, 'completed');
    assert.equal(absentReq.current_stage, 'completed');
    const absentFinal = (updatedTables['account_deletion_requests'] || [])
      .find((u) => u.update.status === 'completed');
    assert.ok(absentFinal, 'Absent-Auth recovery must finalize the audit record');
    assert.equal(absentFinal.update.user_id, null);
    assert.equal(absentFinal.update.cleanup_manifest, null);
    assert.equal(absentFinal.update.ip_address_hash, null);
    console.log('✓ Test 16 Passed: Absent Auth user reconciliation executes all ordered cleanup stages.');
  }

  // Test 16b: Auth absent before email-keyed cleanup requires manual review.
  console.log('Test 16b: Auth absent before email-keyed cleanup requires manual review');
  {
    resetMocks();
    const earlyReq = {
      id: 'req_absent_before_email_cleanup',
      user_id: 'usr_absent_before_email_cleanup',
      current_stage: 'stage_1_initiated',
      status: 'failed',
      cleanup_manifest: buildTestManifest({ targetUserId: 'usr_absent_before_email_cleanup' }),
    };
    const mockAdmin = createTestMockAdminClient({
      deletionRequests: [earlyReq],
      getUserByIdHandler: async () => ({ data: { user: null }, error: { message: 'User not found', status: 404 } }),
    });
    const result = await reconcileIncompleteAccountDeletions({
      requestId: earlyReq.id,
      adminClient: mockAdmin,
    });
    assert.equal(result.success, true);
    assert.equal(result.manualReviewCount, 1);
    assert.equal(earlyReq.status, 'manual_review_required');
    assert.equal((deletedTables['account_login_attempts'] || []).length, 0);
    assert.equal(authDeletedUsers.length, 0);
  }

  // Test 17: Absent Auth User Recovery Failure Aborts Safely & Retries Idempotently
  console.log('Test 17: Absent Auth user recovery failure does not mark completed and retries cleanly');
  {
    resetMocks();
    let failRedaction = true;
    const retryReq: any = {
      id: 'req_absent_retry_1',
      user_id: 'usr_absent_retry_999',
      current_stage: 'stage_2_identity_records_cleaned',
      email_keyed_cleanup_completed: true,
      status: 'processing',
      cleanup_manifest: buildTestManifest({
        targetUserId: 'usr_absent_retry_999',
        ticketIds: ['ticket_retry_1'],
        directConversationIds: ['conv_retry_1'],
      }),
    };
    const mockAdmin = createTestMockAdminClient({
      conversations: [{ id: 'conv_retry_1', channel: 'web', session_id: 'synthetic-conv_retry_1', telegram_chat_id: null }],
      tickets: [{ id: 'ticket_retry_1' }],
      chatMessagesFail: () => failRedaction,
      deletionRequests: [retryReq],
      getUserByIdHandler: async () => ({
        data: { user: null },
        error: { message: 'User not found', status: 404 },
      }),
    });

    // Attempt 1: Fails during customer chat redaction -> MUST abort before unlinking & NEVER mark completed
    const attempt1 = await reconcileIncompleteAccountDeletions({
      requestId: 'req_absent_retry_1',
      adminClient: mockAdmin,
    });
    assert.equal(attempt1.errorCount, 1);
    assert.equal(attempt1.finalizedCount, 0);
    assert.equal(attempt1.items[0].actionTaken, 'error');
    assert.equal((updatedTables['support_conversations'] || []).length, 0, 'Must NOT unlink conversations on redaction error');
    assert.equal((updatedTables['support_tickets'] || []).length, 0, 'Must NOT unlink tickets on redaction error');
    assert.equal(retryReq.status, 'failed', 'Audit ledger must record failed, never completed');

    // Attempt 2: Clear transient error & retry
    failRedaction = false;
    const attempt2 = await reconcileIncompleteAccountDeletions({
      requestId: 'req_absent_retry_1',
      adminClient: mockAdmin,
    });
    assert.equal(attempt2.finalizedCount, 1);
    assert.equal(attempt2.errorCount, 0);
    assert.equal(attempt2.items[0].actionTaken, 'finalized');
    assert.equal((updatedTables['support_chat_messages'] || []).length, 1);
    assert.equal((updatedTables['support_conversations'] || []).length, 1);
    assert.equal((updatedTables['support_tickets'] || []).length, 1);
    assert.equal(retryReq.status, 'completed');
    assert.equal(retryReq.current_stage, 'completed');
    console.log('✓ Test 17 Passed: Failed absent-user recovery safely stays unfinalized and retries idempotently.');
  }

  // Test 18: Session Revocation Uses Verified SDK Contract (JWT Only for admin.signOut; deleteUser for Recovery)
  console.log('Test 18: Session revocation follows verified @supabase/auth-js SDK behavior');
  {
    resetMocks();
    // 1. Verify interactive MFA-authenticated deletion uses MFA AAL2 JWT (never UUID)
    setMockServerSupabaseClient(createTestMockServerClient({ passwordValid: true, hasMfaEnrolled: true, validTotpCode: '654321' }));
    setMockAdminSupabaseClient(createTestMockAdminClient());

    const mfaRes = await executeAccountDeletion({
      userId: 'usr_mock_123',
      userEmail: 'testuser@example.com',
      currentPassword: 'ValidPassword123!',
      confirmationText: 'DELETE',
      totpCode: '654321',
    });
    assert.equal(mfaRes.success, true);
    assert.ok(authSignedOutUsers.includes('mock.mfa.aal2.jwt.usr_123:global'), 'Must pass elevated JWT to admin.signOut');
    assert.ok(!authSignedOutUsers.some((s) => s.startsWith('usr_mock_123:')), 'Must never pass UUID to admin.signOut');

    // 2. Verify Case B admin-only recovery does NOT call admin.signOut with UUID; relies on deleteUser cascade
    resetMocks();
    let userDeleted = false;
    const resumeMockAdmin = createTestMockAdminClient({
      deletionRequests: [{ id: 'req_case_b', user_id: 'usr_resume_only_uuid', current_stage: 'stage_3_conversations_unlinked', status: 'failed' }],
      getUserByIdHandler: async (id: string) =>
        userDeleted
          ? { data: { user: null }, error: { message: 'User not found', status: 404 } }
          : { data: { user: { id, email: 'resume-only@example.com' } }, error: null },
    });
    (resumeMockAdmin.auth.admin as any).deleteUser = async (id: string) => {
      userDeleted = true;
      authDeletedUsers.push(id);
      return { data: { user: { id } }, error: null };
    };
    const caseBRes = await reconcileIncompleteAccountDeletions({ requestId: 'req_case_b', adminClient: resumeMockAdmin });
    assert.equal(caseBRes.resumedCount, 1);
    assert.equal(authSignedOutUsers.length, 0, 'Admin-only recovery must NOT call admin.signOut(userId) without JWT');
    assert.ok(authDeletedUsers.includes('usr_resume_only_uuid'), 'Admin recovery deletes Auth user (cascading GoTrue sessions)');

    // 3. Verify delete route uses local session signOut after Stage 10 user deletion and SDK header contract
    const routeSrc = fs.readFileSync(path.join(ROOT, 'src/app/api/account/delete/route.ts'), 'utf8');
    assert.match(routeSrc, /signOut\(\{\s*scope:\s*['"]local['"]\s*\}\)/, 'Post-deletion route cleanup must use scope: local');
    const authAdminDts = fs.readFileSync(path.join(ROOT, 'node_modules/@supabase/auth-js/dist/main/GoTrueAdminApi.d.ts'), 'utf8');
    assert.match(authAdminDts, /signOut\(jwt:\s*string,\s*scope\?:\s*SignOutScope\)/, 'SDK signOut contract expects JWT');
    console.log('✓ Test 18 Passed: Verified @supabase/auth-js JWT/deleteUser session revocation compliance.');
  }

  // Test 19: Staging Fixture Cleanup Boundaries Inspection
  console.log('Test 19: Staging fixture cleanup boundaries');
  {
    const integSrc = fs.readFileSync(
      path.join(ROOT, 'test/phase8-isolated-database-integration.test.ts'),
      'utf8'
    );
    assert.match(integSrc, /detectedRef === STAGING_SUPABASE_PROJECT_REF/, 'Must hard-gate to staging project ref');
    assert.match(integSrc, /profiles'\)\.delete\(\)\.eq\('id',\s*userAId\)/, 'Cleanup must remove userAId profile on crash');
    assert.match(integSrc, /auth\.admin\.deleteUser\(userAId\)/, 'Cleanup must delete userAId auth user on crash');
    assert.match(integSrc, /auth\.admin\.deleteUser\(userBId\)/, 'Cleanup must delete userBId auth user');
    assert.match(integSrc, /auth\.admin\.deleteUser\(userCId\)/, 'Cleanup must delete userCId auth user');
    assert.doesNotMatch(integSrc, /from\(['"]profiles['"]\)\.upsert\([\s\S]{0,200}full_name/, 'profiles upsert must not reference non-existent full_name column');
    assert.doesNotMatch(integSrc, /from\(['"]profiles['"]\)\.upsert\([\s\S]{0,200}\btier:/, 'profiles upsert must not reference non-existent tier column');
    assert.match(integSrc, /if\s*\(profUpsertErr\)\s*\{\s*throw/, 'profiles upsert must check and fail on DB errors');
    console.log('✓ Test 19 Passed: Strict staging cleanup scoping and crash cleanup verified.');
  }

  // Test 20: Durable Manifest Discovery, Persistence Gate Before Auth Deletion & Zero PII
  console.log('Test 20: Manifest creation, direct + ticket-linked discovery & persistence barrier');
  {
    resetMocks();
    setMockServerSupabaseClient(createTestMockServerClient({ passwordValid: true }));

    const tickets = [
      { id: 'tkt_a_1', user_id: 'usr_mock_123', email: 'a@example.com', name: 'User A', status: 'open' },
      { id: 'tkt_other', user_id: 'usr_other_999', email: 'other@example.com', name: 'Other', status: 'open' },
    ];
    const conversations = [
      { id: 'conv_direct_a', user_id: 'usr_mock_123', ticket_id: 'tkt_a_1', channel: 'web', session_id: 'session-direct-a', telegram_chat_id: null },
      { id: 'conv_ticket_only_a', user_id: null, ticket_id: 'tkt_a_1', channel: 'web', session_id: 'session-ticket-a', telegram_chat_id: null },
      { id: 'conv_other', user_id: 'usr_other_999', ticket_id: 'tkt_other', channel: 'web', session_id: 'session-other', telegram_chat_id: null },
    ];
    const chatMessages = [
      { id: 'm1', conversation_id: 'conv_direct_a', sender_role: 'customer', message_text: 'direct secret', source_identifier: 'synthetic-source' },
      { id: 'm2', conversation_id: 'conv_ticket_only_a', sender_role: 'customer', message_text: 'ticket-linked secret', source_identifier: 'synthetic-source' },
      { id: 'm3', conversation_id: 'conv_ticket_only_a', sender_role: 'agent', message_text: 'staff reply preserved', source_identifier: 'synthetic-source' },
      { id: 'm4', conversation_id: 'conv_other', sender_role: 'customer', message_text: 'other user intact', source_identifier: 'synthetic-source' },
    ];

    // 20a: Persistence failure aborts BEFORE Auth deletion
    const failPersistAdmin = createTestMockAdminClient({
      tickets: tickets.map((t) => ({ ...t })),
      conversations: conversations.map((c) => ({ ...c })),
      chatMessages: chatMessages.map((m) => ({ ...m })),
      manifestPersistFail: true,
    });
    setMockAdminSupabaseClient(failPersistAdmin);

    const blockedRes = await executeAccountDeletion({
      userId: 'usr_mock_123',
      userEmail: 'testuser@example.com',
      currentPassword: 'ValidPassword123!',
      confirmationText: 'DELETE',
    });
    assert.equal(blockedRes.success, false, 'Must fail closed if cleanup manifest cannot be persisted');
    assert.equal(authDeletedUsers.length, 0, 'Must NEVER delete Auth user if manifest persistence failed');

    // 20b: Successful discovery, persistence check before Auth deletion, and multi-user isolation
    resetMocks();
    const deletionRequests: any[] = [];
    const okTickets = tickets.map((t) => ({ ...t }));
    const okConversations = conversations.map((c) => ({ ...c }));
    const okChatMessages = chatMessages.map((m) => ({ ...m }));
    const okAdmin = createTestMockAdminClient({
      tickets: okTickets,
      conversations: okConversations,
      chatMessages: okChatMessages,
      deletionRequests,
    });
    setMockAdminSupabaseClient(okAdmin);

    const okRes = await executeAccountDeletion({
      userId: 'usr_mock_123',
      userEmail: 'testuser@example.com',
      currentPassword: 'ValidPassword123!',
      confirmationText: 'DELETE',
    });
    assert.equal(okRes.success, true);

    const originalPersistedRequest = insertedTables['account_deletion_requests']?.[0];
    const persistedManifest = originalPersistedRequest?.cleanup_manifest;
    assert.ok(
      isTrustworthyCleanupManifest(persistedManifest, 'usr_mock_123'),
      'The originally persisted cleanup manifest must be complete and target the deleting user: ' + JSON.stringify(persistedManifest),
    );
    assert.equal(deletionRequests[0]?.status, 'completed');
    assert.equal(deletionRequests[0]?.user_id, null,
      'After successful Auth deletion, the audit ledger must no longer retain the deleted user UUID.');
    assert.equal(deletionRequests[0]?.cleanup_manifest, null,
      'After successful Auth deletion, recovery-only identifiers must be discarded from the completed ledger row.');
    assert.deepEqual(persistedManifest.ticketIds, ['tkt_a_1']);
    assert.deepEqual(persistedManifest.directConversationIds, ['conv_direct_a']);
    assert.deepEqual(persistedManifest.ticketConversationIds, ['conv_direct_a', 'conv_ticket_only_a']);
    assert.deepEqual(persistedManifest.conversationIds, ['conv_direct_a', 'conv_ticket_only_a']);
    assert.equal((persistedManifest as any).email, undefined, 'Manifest must store IDs only, zero PII');

    const insertIdx = operationLog.indexOf('insert:account_deletion_requests');
    const authDelIdx = operationLog.indexOf('auth_deleteUser:usr_mock_123');
    assert.ok(insertIdx >= 0 && authDelIdx > insertIdx, 'Manifest must be persisted before Auth user deletion');

    assert.equal(okChatMessages[0].message_text, '[Message redacted upon user account deletion]');
    assert.equal(okChatMessages[1].message_text, '[Message redacted upon user account deletion]');
    assert.equal(okChatMessages[2].message_text, '[Message redacted upon user account deletion]',
      'Agent replies in the deleting user’s conversations can also contain PII and must be redacted');
    assert.equal(okChatMessages[3].message_text, 'other user intact',
      'Messages in another user’s conversation must remain untouched');
    assert.equal(okChatMessages[0].source_identifier, null);
    assert.equal(okChatMessages[2].source_identifier, null);
    assert.equal(okTickets[1].user_id, 'usr_other_999');
    assert.equal(okConversations[2].user_id, 'usr_other_999');
    console.log('✓ Test 20 Passed: Manifest discovery, persistence barrier, and isolation verified.');
  }

  // Test 21: Retry Reuse of Verified Manifest (Idempotency Across Interrupted Stages)
  console.log('Test 21: Retries reuse existing verified cleanup manifest even after partial unlinking');
  {
    resetMocks();
    setMockServerSupabaseClient(createTestMockServerClient({ passwordValid: true }));

    // Simulate pre-existing failed request carrying complete manifest while tickets/conversations were partially nulled
    const existingManifest = buildTestManifest({
      targetUserId: 'usr_mock_123',
      ticketIds: ['tkt_prior_1'],
      directConversationIds: ['conv_prior_1'],
      ticketConversationIds: ['conv_prior_1', 'conv_prior_2'],
    });
    const tickets = [{ id: 'tkt_prior_1', user_id: null, email: 'still-raw@example.com', name: 'Victim', status: 'open' }];
    const conversations = [
      { id: 'conv_prior_1', user_id: null, ticket_id: 'tkt_prior_1', channel: 'web', session_id: 'prior-session-1', telegram_chat_id: null },
      { id: 'conv_prior_2', user_id: null, ticket_id: 'tkt_prior_1', channel: 'web', session_id: 'prior-session-2', telegram_chat_id: null },
    ];
    const chatMessages = [
      { id: 'mp1', conversation_id: 'conv_prior_2', sender_role: 'customer', message_text: 'unredacted prior text' },
    ];
    const existingReqs = [
      {
        id: 'req_retry_reuse',
        user_id: 'usr_mock_123',
        status: 'failed',
        current_stage: 'stage_3_conversations_unlinked',
        cleanup_manifest: existingManifest,
      },
    ];

    setMockAdminSupabaseClient(
      createTestMockAdminClient({
        tickets,
        conversations,
        chatMessages,
        deletionRequests: existingReqs,
      })
    );

    const retryRes = await executeAccountDeletion({
      userId: 'usr_mock_123',
      userEmail: 'testuser@example.com',
      currentPassword: 'ValidPassword123!',
      confirmationText: 'DELETE',
    });

    assert.equal(retryRes.success, true);
    assert.equal(retryRes.requestId, 'req_retry_reuse', 'Must reuse existing incomplete deletion request ID');
    assert.equal((insertedTables['account_deletion_requests'] || []).length, 0, 'Must NOT insert duplicate deletion request');
    assert.equal(chatMessages[0].message_text, '[Message redacted upon user account deletion]');
    assert.equal(tickets[0].email, 'deleted-user@anonymized.docunexa.local');
    assert.equal(tickets[0].status, 'closed');
    console.log('✓ Test 21 Passed: Retries reuse existing verified manifest cleanly.');
  }

  // Test 22: Recovery After Auth Deletion & ON DELETE SET NULL Cascade (Manifest-Driven By ID)
  console.log('Test 22: Post-Auth-deletion recovery anonymizes nulled-FK tickets & messages using manifest');
  {
    resetMocks();
    const targetUid = 'usr_deleted_before_stage4';
    const otherUid = 'usr_innocent_control';

    // Simulate PostgreSQL ON DELETE SET NULL having already set support_tickets.user_id = null!
    const tickets = [
      { id: 'tkt_nulled_1', user_id: null, email: 'victim@example.com', name: 'Real Victim Name', status: 'open' },
      { id: 'tkt_other_1', user_id: otherUid, email: 'control@example.com', name: 'Control User', status: 'open' },
    ];
    const conversations = [
      // The live schema requires every conversation to reference a support ticket.
      // Keep the direct user link and the ticket-only link as separate ownership paths.
      { id: 'conv_direct_1', user_id: targetUid, ticket_id: 'tkt_nulled_1', channel: 'web', session_id: 'recovery-direct-session', telegram_chat_id: null },
      { id: 'conv_ticket_1', user_id: null, ticket_id: 'tkt_nulled_1', channel: 'web', session_id: 'recovery-ticket-session', telegram_chat_id: null },
      { id: 'conv_other_1', user_id: otherUid, ticket_id: 'tkt_other_1', channel: 'web', session_id: 'control-session', telegram_chat_id: null },
    ];
    const chatMessages = [
      { id: 'mc1', conversation_id: 'conv_direct_1', sender_role: 'customer', message_text: 'Victim direct message' },
      { id: 'mc2', conversation_id: 'conv_ticket_1', sender_role: 'customer', message_text: 'Victim ticket message' },
      { id: 'mc3', conversation_id: 'conv_ticket_1', sender_role: 'agent', message_text: 'Support agent note' },
      { id: 'mc4', conversation_id: 'conv_other_1', sender_role: 'customer', message_text: 'Control customer text' },
    ];

    const persistedManifest = buildTestManifest({
      targetUserId: targetUid,
      ticketIds: ['tkt_nulled_1'],
      directConversationIds: ['conv_direct_1'],
      ticketConversationIds: ['conv_direct_1', 'conv_ticket_1'],
    });
    const reqs = [
      {
        id: 'req_case_a_fk_nulled',
        user_id: targetUid,
        status: 'processing',
        // The explicit persisted email-keyed-cleanup flag is mandatory when Auth
        // is already absent; without it recovery must remain manual-review-only.
        current_stage: 'stage_2_identity_records_cleaned',
        email_keyed_cleanup_completed: true,
        cleanup_manifest: persistedManifest,
        updated_at: new Date().toISOString(),
      },
    ];

    const admin = createTestMockAdminClient({
      tickets,
      conversations,
      chatMessages,
      deletionRequests: reqs,
      getUserByIdHandler: async () => ({
        data: { user: null },
        error: { message: 'User not found', status: 404 },
      }),
    });

    const summary = await reconcileIncompleteAccountDeletions({
      requestId: 'req_case_a_fk_nulled',
      adminClient: admin,
    });

    assert.equal(summary.finalizedCount, 1, 'Test 22 may auto-finalize an Auth-absent user only after verified email-keyed cleanup: ' + JSON.stringify(summary.items));
    assert.equal(summary.errorCount, 0);
    assert.equal(summary.manualReviewCount, 0);

    // Ordering: customer message redaction strictly before conversation unlinking
    const msgIdx = operationLog.indexOf('update:support_chat_messages');
    const convIdx = operationLog.indexOf('update:support_conversations');
    const tktIdx = operationLog.indexOf('update:support_tickets');
    assert.ok(msgIdx >= 0 && convIdx > msgIdx && tktIdx > convIdx, 'Must redact messages BEFORE unlinking conversations');

    // Both direct & ticket-linked conversations unlinked and customer messages redacted
    assert.equal(chatMessages[0].message_text, '[Message redacted upon user account deletion]');
    assert.equal(chatMessages[1].message_text, '[Message redacted upon user account deletion]');
    assert.equal(chatMessages[2].message_text, '[Message redacted upon user account deletion]');
    assert.equal(conversations[0].user_id, null);
    assert.equal(conversations[1].user_id, null);

    // Ticket with pre-nulled user_id MUST still be anonymized by ID!
    assert.equal(tickets[0].email, 'deleted-user@anonymized.docunexa.local');
    assert.equal(tickets[0].name, 'Deleted User');
    assert.equal(tickets[0].status, 'closed');

    // Other user's data strictly untouched
    assert.equal(tickets[1].email, 'control@example.com');
    assert.equal(tickets[1].user_id, otherUid);
    assert.equal(conversations[2].user_id, otherUid);
    assert.equal(chatMessages[3].message_text, 'Control customer text');
    console.log('✓ Test 22 Passed: Manifest-driven recovery succeeded despite prior FK nullification.');
  }

  // Test 23: Missing, Incomplete, or Cross-User Manifest Must Require Manual Review (Zero Guessing)
  console.log('Test 23: Absent Auth user without trustworthy manifest marks manual_review_required');
  {
    resetMocks();
    const tickets = [
      { id: 'tkt_guess_trap', user_id: null, email: 'victim@example.com', name: 'Victim', status: 'open' },
    ];
    const reqs = [
      {
        id: 'req_missing_manifest',
        user_id: 'usr_absent_no_manifest',
        status: 'processing',
        current_stage: 'stage_1_initiated',
        cleanup_manifest: null,
      },
      {
        id: 'req_incomplete_manifest',
        user_id: 'usr_absent_bad_manifest',
        status: 'failed',
        current_stage: 'stage_1_initiated',
        cleanup_manifest: { version: 1, targetUserId: 'usr_absent_bad_manifest', complete: false, ticketIds: [] },
      },
      {
        id: 'req_wrong_user_manifest',
        user_id: 'usr_absent_mismatch',
        status: 'processing',
        current_stage: 'stage_1_initiated',
        cleanup_manifest: buildTestManifest({ targetUserId: 'someone_else' }),
      },
      {
        id: 'req_missing_email_cleanup_proof',
        user_id: 'usr_absent_cleanup_unproven',
        status: 'failed',
        // A complete manifest and an old stage label are not proof that
        // email-keyed login-attempt/password-reset cleanup completed.
        current_stage: 'stage_2_identity_records_cleaned',
        cleanup_manifest: buildTestManifest({
          targetUserId: 'usr_absent_cleanup_unproven',
          ticketIds: ['tkt_guess_trap'],
        }),
        // email_keyed_cleanup_completed deliberately omitted (defaults false).
      },
    ];

    const admin = createTestMockAdminClient({
      tickets,
      deletionRequests: reqs,
      getUserByIdHandler: async () => ({
        data: { user: null },
        error: { message: 'User not found', status: 404 },
      }),
    });

    const summary = await reconcileIncompleteAccountDeletions({ adminClient: admin });
    assert.equal(summary.manualReviewCount, 4, 'Auth-absent recovery must require explicit email-keyed cleanup proof even when the manifest and old stage look complete');
    assert.equal(summary.finalizedCount, 0);
    assert.equal(summary.resumedCount, 0);
    assert.equal(summary.errorCount, 0);

    for (const r of reqs) {
      assert.equal(r.status, 'manual_review_required', `Request ${r.id} must be flagged manual_review_required`);
    }

    // Must NEVER touch support messages, conversations, or tickets by email/name guessing!
    assert.equal((updatedTables['support_chat_messages'] || []).length, 0);
    assert.equal((updatedTables['support_conversations'] || []).length, 0);
    assert.equal((updatedTables['support_tickets'] || []).length, 0);
    assert.equal(tickets[0].email, 'victim@example.com');
    assert.equal(tickets[0].status, 'open');

    // Re-running reconcile targeting flagged request must keep manual_review_required idempotently
    const secondSweep = await reconcileIncompleteAccountDeletions({
      requestId: 'req_missing_manifest',
      adminClient: admin,
    });
    assert.equal(secondSweep.manualReviewCount, 1);
    assert.equal(reqs[0].status, 'manual_review_required');
    console.log('✓ Test 23 Passed: Missing or untrusted manifests require manual review without guessing.');
  }

  // Test 24: Concurrent Recovery Serialization & Cross-Worker Optimistic Claim Safety
  console.log('Test 24: Concurrent recovery serializes safely without double execution');
  {
    resetMocks();
    const uid = 'usr_concurrent_123';
    let userDeleted = false;
    let deleteCalls = 0;

    const manifest = buildTestManifest({
      targetUserId: uid,
      ticketIds: ['tkt_c1'],
      directConversationIds: ['conv_c1'],
    });
    const reqs = [
      {
        id: 'req_concurrent_1',
        user_id: uid,
        status: 'failed',
        current_stage: 'stage_3_conversations_unlinked',
        email_keyed_cleanup_completed: true,
        cleanup_manifest: manifest,
        updated_at: '2026-11-24T18:00:00.000Z',
      },
    ];

    const admin = createTestMockAdminClient({
      tickets: [{ id: 'tkt_c1', user_id: uid, email: 'c@example.com', name: 'C', status: 'open' }],
      conversations: [{ id: 'conv_c1', user_id: uid, ticket_id: 'tkt_c1', channel: 'web', session_id: 'concurrent-session', telegram_chat_id: null }],
      deletionRequests: reqs,
      getUserByIdHandler: async (id: string) => {
        await new Promise((r) => setTimeout(r, 15));
        if (userDeleted) {
          return { data: { user: null }, error: { message: 'User not found', status: 404 } };
        }
        return { data: { user: { id, email: 'concurrent@example.com' } }, error: null };
      },
    });
    (admin.auth.admin as any).deleteUser = async (id: string) => {
      deleteCalls++;
      userDeleted = true;
      authDeletedUsers.push(id);
      return { data: { user: { id } }, error: null };
    };

    const [s1, s2] = await Promise.all([
      reconcileIncompleteAccountDeletions({ requestId: 'req_concurrent_1', adminClient: admin }),
      reconcileIncompleteAccountDeletions({ requestId: 'req_concurrent_1', adminClient: admin }),
    ]);

    assert.equal(deleteCalls, 1, 'Auth deleteUser must run exactly once across concurrent recovery calls');
    assert.equal(s1.resumedCount + s2.resumedCount, 1);
    assert.equal(s1.skippedCount + s2.skippedCount, 1);
    assert.equal(reqs[0].status, 'completed');

    // Verify cross-worker CAS contention returns skipped_in_flight safely
    const casAdmin = createTestMockAdminClient({
      deletionRequests: [
        {
          id: 'req_cas_race',
          user_id: 'usr_cas',
          status: 'processing',
          current_stage: 'stage_1_initiated',
          cleanup_manifest: buildTestManifest({ targetUserId: 'usr_cas' }),
          updated_at: '2026-11-24T18:00:00.000Z',
        },
      ],
      simulateCasConflictForRequestId: 'req_cas_race',
    });
    const casRes = await reconcileIncompleteAccountDeletions({ requestId: 'req_cas_race', adminClient: casAdmin });
    assert.equal(casRes.skippedCount, 1);
    assert.equal(casRes.finalizedCount, 0);
    assert.equal(casRes.resumedCount, 0);
    console.log('✓ Test 24 Passed: Concurrent recovery serialization & CAS claim protection verified.');
  }

  // Test 25: Migration Privileges & Manifest Security Inspection
  console.log('Test 25: Draft migration manifest schema, manual_review_required constraint & ACLs');
  {
    const migPath = path.join(
      ROOT,
      'supabase/migrations/20261124213000_phase8_deletion_manifest_and_consent_concurrency.sql'
    );
    const migSrc = fs.readFileSync(migPath, 'utf8');
    assert.match(migSrc, /cleanup_manifest\s+JSONB/i);
    assert.match(migSrc, /manual_review_required/);
    assert.match(migSrc, /REVOKE\s+ALL\s+ON\s+TABLE\s+public\.account_deletion_requests\s+FROM\s+PUBLIC,\s*anon,\s*authenticated/i);
    assert.match(migSrc, /replace_consent_token_atomic/i);
    console.log('✓ Test 25 Passed: Draft migration schema, status constraint, and ACLs verified.');
  }

  console.log('\n======================================================');
  console.log('ALL PHASE 8 GROUP 3 ACCOUNT DELETION TESTS PASSED!');
  console.log('======================================================\n');
})();
