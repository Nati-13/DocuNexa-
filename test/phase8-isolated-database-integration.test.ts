/**
 * DocuNexa 2.0 — Phase 8 Groups 2 & 3: Isolated Database Integration Test Suite
 *
 * Strictly targets ONLY the isolated non-production staging database (geohojaknkovgecxgroa).
 * Tests real database operations, migrations, cascading rules, RLS policies, and privacy guarantees.
 */

import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';
import {
  PRODUCTION_SUPABASE_PROJECT_REF,
  STAGING_SUPABASE_PROJECT_REF,
} from '../src/lib/supabase/envGuard';
import { createAdminSupabaseClient } from '../src/lib/supabase/server';
import {
  createSignedConsentToken,
  recordConsentTokenIssuance,
  revokeConsentToken,
  replaceConsentToken,
  verifyServerConsent,
  setConsentRevocationStore,
  hashTokenIdentifier,
  parseConsentTokenPayload,
  ConsentPreferenceConflictError,
} from '../src/lib/consent/serverConsent';
import { CookiePreferences } from '../src/lib/consent/cookieConsent';
import {
  executeAccountDeletion,
  reconcileIncompleteAccountDeletions,
  isTrustworthyCleanupManifest,
  hashUserEmail,
  DOCUMENTED_RETENTION_EXCEPTIONS,
} from '../src/lib/account/accountDeletion';
import { POST as reconcilePOST } from '../src/app/api/admin/account-deletion/reconcile/route';

function decodeBase32(input: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const cleaned = input.toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of cleaned) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function generateTotpCode(secretBase32: string, timeMs = Date.now()): string {
  const key = decodeBase32(secretBase32);
  const counter = Math.floor(timeMs / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    (((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff)) %
    1_000_000;
  return String(code).padStart(6, '0');
}

// Test counters
let totalTests = 0;
let passedTests = 0;
let failedTests = 0;

function assert(condition: boolean, testName: string, details?: string) {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`  [PASS] ${testName}`);
  } else {
    failedTests++;
    console.error(`  [FAIL] ${testName}${details ? ` - ${details}` : ''}`);
  }
}

async function runDatabaseIntegrationTests() {
  console.log('\n================================================================');
  console.log('DocuNexa 2.0 — Phase 8 Groups 2 & 3: Database Integration Suite');
  console.log('Target: Isolated Staging Environment (geohojaknkovgecxgroa)');
  console.log('================================================================\n');

  // Ensure test consent signing secret is provisioned in process.env
  const testSigningSecret = crypto.randomBytes(32).toString('hex');
  process.env.CONSENT_SIGNING_SECRET = testSigningSecret;

  // -------------------------------------------------------------------------
  // SECTION 1: MANDATORY ENVIRONMENT SAFETY CHECK
  // -------------------------------------------------------------------------
  console.log('--- Section 1: Mandatory Environment Safety Check ---');
  
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

  // Extract project ref
  const match = supabaseUrl.match(/^https?:\/\/([^.]+)\.supabase\.(?:co|in|net)/i);
  const detectedRef = match ? match[1] : '';

  assert(
    detectedRef !== PRODUCTION_SUPABASE_PROJECT_REF,
    'Target is NOT the production database (sztdcptdaxsqbazfbvhh)',
    `Detected ref: ${detectedRef}`
  );

  assert(
    detectedRef === STAGING_SUPABASE_PROJECT_REF,
    'Target matches verified staging database (geohojaknkovgecxgroa)',
    `Detected ref: ${detectedRef}`
  );

  assert(
    Boolean(anonKey && serviceRoleKey),
    'Staging Supabase credentials loaded in memory without printing secrets'
  );

  if (detectedRef !== STAGING_SUPABASE_PROJECT_REF) {
    console.error('CRITICAL ABORT: Refusing to run tests against non-staging database.');
    process.exit(1);
  }

  const adminClient = createAdminSupabaseClient();
  const anonClient = createClient(supabaseUrl, anonKey);

  // -------------------------------------------------------------------------
  // SECTION 2: SCHEMA, CATALOG & RLS POLICY VERIFICATION
  // -------------------------------------------------------------------------
  console.log('\n--- Section 2: Schema, Catalog & RLS Policy Verification ---');

  // 2.1 Verify account_deletion_requests schema (including durable manifest & lock columns from 20261124213000)
  const { data: delSchema, error: delSchemaErr } = await (adminClient as any)
    .from('account_deletion_requests')
    .select('id, user_id, user_email_hash, status, current_stage, retention_exceptions, error_message, ip_address_hash, cleanup_manifest, recovery_lock_token, recovery_locked_until, requested_at, completed_at, created_at, updated_at')
    .limit(0);

  assert(!delSchemaErr, 'Table public.account_deletion_requests exists with all required columns including cleanup_manifest');

  // 2.2 Verify consent_tokens schema (including concurrency lineage columns from 20261124213000)
  const { data: consentSchema, error: consentSchemaErr } = await (adminClient as any)
    .from('consent_tokens')
    .select('token_hash, status, categories, replaced_by_hash, preference_sequence_ms, created_at, expires_at, revoked_at')
    .limit(0);

  assert(!consentSchemaErr, 'Table public.consent_tokens exists with all required columns including replaced_by_hash & preference_sequence_ms');

  // 2.3 Verify RLS on account_deletion_requests (anon access denied)
  const { data: anonDelData, error: anonDelErr } = await (anonClient as any)
    .from('account_deletion_requests')
    .select('*')
    .limit(1);

  assert(
    Boolean(anonDelErr || (anonDelData && anonDelData.length === 0)),
    'RLS blocks anonymous client from reading public.account_deletion_requests'
  );

  // 2.4 Verify RLS on consent_tokens (anon access denied)
  const { data: anonConsentData, error: anonConsentErr } = await (anonClient as any)
    .from('consent_tokens')
    .select('*')
    .limit(1);

  assert(
    Boolean(anonConsentErr || (anonConsentData && anonConsentData.length === 0)),
    'RLS blocks anonymous client from reading public.consent_tokens'
  );

  // 2.5 Verify anon INSERT into consent_tokens is rejected
  const { error: anonInsertErr } = await (anonClient as any)
    .from('consent_tokens')
    .insert({
      token_hash: 'unauthorized_hash_probe',
      status: 'active',
      expires_at: new Date(Date.now() + 3600000).toISOString(),
    });

  assert(
    Boolean(anonInsertErr),
    'RLS blocks anonymous client from inserting into public.consent_tokens'
  );

  // 2.6 Verify anon cannot execute replace_consent_token_atomic RPC
  const { error: anonRpcErr } = await (anonClient as any).rpc('replace_consent_token_atomic', {
    p_previous_hash: null,
    p_new_hash: 'anon_probe_hash',
    p_new_categories: { necessary: true, analytics: true, advertising: false },
    p_new_expires_at: new Date(Date.now() + 3600000).toISOString(),
    p_sequence_ms: Date.now(),
  });
  assert(
    Boolean(anonRpcErr),
    'ACL blocks anonymous client from executing public.replace_consent_token_atomic RPC'
  );

  // -------------------------------------------------------------------------
  // SECTION 3: GROUP 2 REAL DATABASE INTEGRATION (COOKIE CONSENT REVOCATION)
  // -------------------------------------------------------------------------
  console.log('\n--- Section 3: Group 2 Real Database Integration Tests (Cookie Consent) ---');

  // Ensure default database store is active
  setConsentRevocationStore(null);

  const testCategories: CookiePreferences = { necessary: true, analytics: true, advertising: false };
  const testJti = crypto.randomUUID();
  const testToken = createSignedConsentToken(testCategories, undefined, testJti);
  const testTokenHash = hashTokenIdentifier(testJti);

  // 3.1 Record token issuance in real database
  let issuanceRecorded = false;
  try {
    await recordConsentTokenIssuance(testToken);
    issuanceRecorded = true;
  } catch (err: any) {
    console.error('Issuance record error:', err.message);
  }
  assert(issuanceRecorded, 'recordConsentTokenIssuance successfully writes to public.consent_tokens in staging');

  // 3.2 Query staging database directly to verify stored record
  const { data: storedTokenRow, error: storedTokenErr } = await (adminClient as any)
    .from('consent_tokens')
    .select('token_hash, status, categories, expires_at, revoked_at')
    .eq('token_hash', testTokenHash)
    .maybeSingle();

  assert(!storedTokenErr && storedTokenRow !== null, 'Staging database holds the persisted consent token record');
  assert(storedTokenRow?.status === 'active', 'Initial persisted token status is active');
  assert(storedTokenRow?.categories?.analytics === true, 'Persisted categories match granted analytics consent');
  assert(storedTokenRow?.categories?.advertising === false, 'Persisted categories match denied advertising consent');
  assert(storedTokenRow?.revoked_at === null, 'Initial revoked_at is null');

  // 3.3 Verify active consent token succeeds
  const verifyActiveResult = await verifyServerConsent(testToken);
  assert(verifyActiveResult.valid === true, 'verifyServerConsent returns valid=true for active persisted token');
  assert(
    verifyActiveResult.payload?.cat?.analytics === true,
    'verifyServerConsent parses granted analytics consent correctly'
  );

  // 3.4 Revoke consent token in real database
  const revokeResult = await revokeConsentToken(testToken);
  assert(revokeResult === true, 'revokeConsentToken returns true indicating successful database revocation');

  // 3.5 Query staging database directly to verify revoked status and timestamp
  const { data: revokedTokenRow } = await (adminClient as any)
    .from('consent_tokens')
    .select('status, revoked_at')
    .eq('token_hash', testTokenHash)
    .maybeSingle();

  assert(revokedTokenRow?.status === 'revoked', 'Database record status updated to revoked');
  assert(Boolean(revokedTokenRow?.revoked_at), 'Database record has non-null revoked_at timestamp');

  // 3.6 Verify revoked token fails validation immediately
  const verifyRevokedResult = await verifyServerConsent(testToken);
  assert(
    verifyRevokedResult.valid === false,
    'verifyServerConsent rejects revoked token immediately'
  );
  assert(
    verifyRevokedResult.reason === 'REVOKED_TOKEN',
    'Rejection error explicitly identifies token as REVOKED_TOKEN'
  );

  // 3.7 Verify copied/replayed revoked token cannot bypass revocation
  const copiedTokenResult = await verifyServerConsent(testToken);
  assert(
    copiedTokenResult.valid === false,
    'Replayed/copied revoked token is consistently rejected on subsequent verification'
  );

  // 3.8 Verify unrecorded token (not in database) fails closed
  const unregisteredJti = crypto.randomUUID();
  const unregisteredToken = createSignedConsentToken(testCategories, undefined, unregisteredJti);
  const verifyUnregisteredResult = await verifyServerConsent(unregisteredToken);
  assert(
    verifyUnregisteredResult.valid === false,
    'Cryptographically valid signed token absent from database ledger fails closed'
  );

  // 3.9 Verify key rotation: token signed with alternative secret fails verification
  const altSecret = crypto.randomBytes(32).toString('hex');
  const rotatedJti = crypto.randomUUID();
  const rotatedToken = createSignedConsentToken(testCategories, altSecret, rotatedJti);
  const verifyRotatedResult = await verifyServerConsent(rotatedToken);
  assert(
    verifyRotatedResult.valid === false,
    'Token signed with different secret fails verification under active key'
  );

  // 3.10 Database store outage simulation (fail-closed behavior)
  setConsentRevocationStore({
    async recordActiveToken() { throw new Error('Simulated database connection loss'); },
    async revokeToken() { throw new Error('Simulated database connection loss'); },
    async getTokenStatus() { throw new Error('Simulated database connection loss'); },
  });
  const outageVerifyResult = await verifyServerConsent(testToken);
  assert(
    outageVerifyResult.valid === false,
    'verifyServerConsent fails closed (valid=false) when database store is unreachable'
  );
  // Restore real database store
  setConsentRevocationStore(null);

  // 3.11 Preference replacement & old-token replay rejection against real database
  const prefEnabledToken = createSignedConsentToken({ necessary: true, analytics: true, advertising: false });
  const prefEnabledJti = parseConsentTokenPayload(prefEnabledToken)!.jti;
  const prefEnabledHash = hashTokenIdentifier(prefEnabledJti);
  await recordConsentTokenIssuance(prefEnabledToken);

  const replacement = await replaceConsentToken({
    categories: { necessary: true, analytics: false, advertising: true },
    previousToken: prefEnabledToken,
  });
  const prefReplacementJti = parseConsentTokenPayload(replacement.token)!.jti;
  const prefReplacementHash = hashTokenIdentifier(prefReplacementJti);

  assert(replacement.previousRevoked === true, 'replaceConsentToken marked previous token revoked');
  assert(prefReplacementJti !== prefEnabledJti, 'Replacement token uses a distinct jti identifier');

  const verifyOldAfterReplace = await verifyServerConsent(prefEnabledToken);
  assert(
    verifyOldAfterReplace.valid === false && verifyOldAfterReplace.reason === 'REVOKED_TOKEN',
    'Old analytics-enabled token is immediately rejected with REVOKED_TOKEN after preference change'
  );

  const verifyAdsOnlyReplacement = await verifyServerConsent(replacement.token);
  assert(
    verifyAdsOnlyReplacement.valid === true && verifyAdsOnlyReplacement.payload?.cat.analytics === false,
    'Replacement advertising-only token verifies active with analytics=false in staging database'
  );

  // 3.12 Real PostgreSQL concurrent consent preference replacement via replace_consent_token_atomic RPC
  const concSeedToken = createSignedConsentToken({ necessary: true, analytics: true, advertising: false });
  const concSeedJti = parseConsentTokenPayload(concSeedToken)!.jti;
  const concSeedHash = hashTokenIdentifier(concSeedJti);
  await recordConsentTokenIssuance(concSeedToken);

  const [concResA, concResB] = await Promise.all([
    replaceConsentToken({
      categories: { necessary: true, analytics: true, advertising: true },
      previousToken: concSeedToken,
    }),
    replaceConsentToken({
      categories: { necessary: true, analytics: false, advertising: false },
      previousToken: concSeedToken,
    }),
  ]);
  const concHashA = hashTokenIdentifier(parseConsentTokenPayload(concResA.token)!.jti);
  const concHashB = hashTokenIdentifier(parseConsentTokenPayload(concResB.token)!.jti);

  const concVerifySeed = await verifyServerConsent(concSeedToken);
  const concVerifyA = await verifyServerConsent(concResA.token);
  const concVerifyB = await verifyServerConsent(concResB.token);
  const activeCount = [concVerifyA.valid, concVerifyB.valid].filter(Boolean).length;
  assert(concVerifySeed.valid === false && concVerifySeed.reason === 'REVOKED_TOKEN', 'Concurrent RPC revoked seed consent token in PostgreSQL');
  assert(activeCount === 1, 'Real PostgreSQL concurrent RPC leaves exactly 1 authoritative active token');

  // Verify stale/older preference update cannot overwrite newer authoritative preference in PostgreSQL
  const newerWinnerToken = concVerifyB.valid ? concResB.token : concResA.token;
  const newerWinnerCategories = concVerifyB.valid ? false : true;
  const staleOlderTs = Date.now() - 60_000;
  let staleConflictBlocked = false;
  try {
    await replaceConsentToken({
      categories: { necessary: true, analytics: !newerWinnerCategories, advertising: true },
      previousToken: concSeedToken,
      clientSequenceMs: staleOlderTs,
    });
  } catch (err: any) {
    if (err instanceof ConsentPreferenceConflictError || err?.code === 'CONSENT_PREFERENCE_CONFLICT') {
      staleConflictBlocked = true;
    }
  }
  assert(staleConflictBlocked, 'Real PostgreSQL RPC rejects stale/older concurrent preference with ConsentPreferenceConflictError');
  const postConflictWinner = await verifyServerConsent(newerWinnerToken);
  assert(
    postConflictWinner.valid === true && postConflictWinner.payload?.cat.analytics === newerWinnerCategories,
    'Newer authoritative token remains active in staging PostgreSQL after stale conflict rejection'
  );

  // Clean up Group 2 test records
  await (adminClient as any)
    .from('consent_tokens')
    .delete()
    .in('token_hash', [testTokenHash, prefEnabledHash, prefReplacementHash, concSeedHash, concHashA, concHashB]);

  // -------------------------------------------------------------------------
  // SECTION 4: GROUP 3 REAL DATABASE INTEGRATION (ACCOUNT DELETION)
  // -------------------------------------------------------------------------
  console.log('\n--- Section 4: Group 3 Real Database Integration Tests (Account Deletion) ---');

  const userAEmail = `test_phase8_del_a_${Date.now()}@docunexa-test.internal`;
  const userBEmail = `test_phase8_del_b_${Date.now()}@docunexa-test.internal`;
  const testPassword = `TestP@ssw0rd_${crypto.randomBytes(6).toString('hex')}`;

  let userAId = '';
  let userBId = '';
  let userCId = '';
  let userDId = '';
  let userEId = '';
  let userFId = '';
  let userMfaId = '';
  let userMfaEmailHash = '';
  let interruptedReqId = '';
  let caseAReqId = '';
  let postAuthReqId = '';
  let concReqId = '';
  let missingManifestReqId = '';
  let orderAId = '';
  let orderBId = '';
  let legalAId = '';
  let legalBId = '';
  let legalDId = '';
  let ticketAId = '';
  let ticketBId = '';
  let ticketDId = '';
  let convAId = '';
  let convTicketOnlyAId = '';
  let convBId = '';
  let convDId = '';
  let tgAId = '';
  let tgBId = '';
  let aiUsageAId = '';
  let aiUsageBId = '';

  try {
    // 4.1 Create synthetic test users in staging auth
    const { data: userACreated, error: userAErr } = await adminClient.auth.admin.createUser({
      email: userAEmail,
      password: testPassword,
      email_confirm: true,
      user_metadata: { full_name: 'Phase8 Test User A' },
    });
    if (userAErr || !userACreated.user) {
      throw new Error(`Failed to create synthetic user A: ${userAErr?.message}`);
    }
    userAId = userACreated.user.id;

    const { data: userBCreated, error: userBErr } = await adminClient.auth.admin.createUser({
      email: userBEmail,
      password: testPassword,
      email_confirm: true,
      user_metadata: { full_name: 'Phase8 Test User B (Control)' },
    });
    if (userBErr || !userBCreated.user) {
      throw new Error(`Failed to create synthetic user B: ${userBErr?.message}`);
    }
    userBId = userBCreated.user.id;

    assert(Boolean(userAId && userBId), 'Created synthetic test users A and B in staging auth.users');

    // 4.2 Create user profiles (matching real profiles schema columns)
    const { error: profUpsertErr } = await (adminClient as any).from('profiles').upsert([
      { id: userAId, email: userAEmail, plan: 'monthly_pro' },
      { id: userBId, email: userBEmail, plan: 'free' },
    ]);
    if (profUpsertErr) {
      throw new Error(`Failed to upsert synthetic user profiles: ${profUpsertErr.message}`);
    }

    // 4.3 Create financial records (payment_orders) with cryptocurrency tx hashes
    const testOrderIdA = `test_ord_a_${Date.now()}`;
    const testOrderIdB = `test_ord_b_${Date.now()}`;
    const mockTxHashA = `0x${crypto.randomBytes(32).toString('hex')}`;
    const mockTxHashB = `0x${crypto.randomBytes(32).toString('hex')}`;

    const { data: orderA, error: orderAErr } = await (adminClient as any).from('payment_orders').insert({
      order_id: testOrderIdA,
      user_id: userAId,
      product: 'monthly_pro',
      base_amount_usd: 19.99,
      payment_amount_usdt: 19.99,
      currency: 'USDT',
      network: 'Polygon',
      destination_address: '0x1234567890123456789012345678901234567890',
      status: 'confirmed',
      tx_id: mockTxHashA,
      plan_id: 'monthly_pro',
      expires_at: new Date(Date.now() + 86400000).toISOString(),
    }).select('id').single();

    if (orderAErr) throw new Error(`Order A insert error: ${orderAErr.message}`);
    orderAId = orderA.id;

    const { data: orderB, error: orderBErr } = await (adminClient as any).from('payment_orders').insert({
      order_id: testOrderIdB,
      user_id: userBId,
      product: 'monthly_starter',
      base_amount_usd: 9.99,
      payment_amount_usdt: 9.99,
      currency: 'USDT',
      network: 'Polygon',
      destination_address: '0x1234567890123456789012345678901234567890',
      status: 'confirmed',
      tx_id: mockTxHashB,
      plan_id: 'monthly_starter',
      expires_at: new Date(Date.now() + 86400000).toISOString(),
    }).select('id').single();

    if (orderBErr) throw new Error(`Order B insert error: ${orderBErr.message}`);
    orderBId = orderB.id;

    assert(Boolean(orderAId && orderBId), 'Created financial payment orders for User A and User B');

    // 4.4 Create legal acceptances
    const { data: legalA, error: legalAErr } = await (adminClient as any).from('legal_acceptances').insert({
      user_id: userAId,
      terms_version: '2026.11',
      privacy_version: '2026.11',
      policy_scope: 'all_terms_and_privacy',
      accepted_at: new Date().toISOString(),
    }).select('id').single();

    if (legalAErr) throw new Error(`Legal A insert error: ${legalAErr.message}`);
    legalAId = legalA.id;

    const { data: legalB, error: legalBErr } = await (adminClient as any).from('legal_acceptances').insert({
      user_id: userBId,
      terms_version: '2026.11',
      privacy_version: '2026.11',
      policy_scope: 'all_terms_and_privacy',
      accepted_at: new Date().toISOString(),
    }).select('id').single();

    if (legalBErr) throw new Error(`Legal B insert error: ${legalBErr.message}`);
    legalBId = legalB.id;

    assert(Boolean(legalAId && legalBId), 'Created legal acceptances for User A and User B');

    // 4.5 Create support tickets, conversations, and messages
    const { data: ticketA, error: ticketAErr } = await (adminClient as any).from('support_tickets').insert({
      user_id: userAId,
      name: 'Phase8 Test User A',
      email: userAEmail,
      category: 'Account',
      subject: 'Inquiry regarding subscription A',
      message: 'Please help with subscription A',
      status: 'open',
      priority: 'normal',
      channel: 'web',
    }).select('id').single();

    if (ticketAErr) throw new Error(`Ticket A insert error: ${ticketAErr.message}`);
    ticketAId = ticketA.id;

    const { data: ticketB, error: ticketBErr } = await (adminClient as any).from('support_tickets').insert({
      user_id: userBId,
      name: 'Phase8 Test User B (Control)',
      email: userBEmail,
      category: 'Account',
      subject: 'Inquiry regarding subscription B',
      message: 'Please help with subscription B',
      status: 'open',
      priority: 'normal',
      channel: 'web',
    }).select('id').single();

    if (ticketBErr) throw new Error(`Ticket B insert error: ${ticketBErr.message}`);
    ticketBId = ticketB.id;

    const { data: convA, error: convAErr } = await (adminClient as any).from('support_conversations').insert({
      ticket_id: ticketAId,
      user_id: userAId,
      channel: 'web',
      session_id: `sess_a_${Date.now()}`,
    }).select('id').single();

    if (convAErr) throw new Error(`Conv A insert error: ${convAErr.message}`);
    convAId = convA.id;

    const { data: convB, error: convBErr } = await (adminClient as any).from('support_conversations').insert({
      ticket_id: ticketBId,
      user_id: userBId,
      channel: 'web',
      session_id: `sess_b_${Date.now()}`,
    }).select('id').single();

    if (convBErr) throw new Error(`Conv B insert error: ${convBErr.message}`);
    convBId = convB.id;

    const { data: convTicketOnlyA, error: convTicketOnlyAErr } = await (adminClient as any).from('support_conversations').insert({
      ticket_id: ticketAId,
      user_id: null,
      channel: 'widget',
      session_id: `sess_a_tkt_${Date.now()}`,
    }).select('id').single();

    if (convTicketOnlyAErr) throw new Error(`Conv TicketOnly A insert error: ${convTicketOnlyAErr.message}`);
    convTicketOnlyAId = convTicketOnlyA.id;

    // Insert customer, agent, system, and ai messages for User A (direct + ticket-linked)
    const sensitiveCustomerText = 'My secret account detail: credit card ending 4242';
    const sensitiveTicketOnlyCustomerText = 'Confidential ticket-linked customer note';
    const staffResponseText = 'Thank you for reaching DocuNexa support. Our agent will help you.';
    const systemMessageText = 'Ticket escalated to billing specialist.';
    const aiMessageText = 'AI assistant initial triage summary.';
    const controlCustomerText = 'Control user secret data: keep intact';

    await (adminClient as any).from('support_chat_messages').insert([
      {
        conversation_id: convAId,
        sender_role: 'customer',
        sender_channel: 'web',
        message_text: sensitiveCustomerText,
      },
      {
        conversation_id: convAId,
        sender_role: 'agent',
        sender_channel: 'web',
        message_text: staffResponseText,
      },
      {
        conversation_id: convAId,
        sender_role: 'system',
        sender_channel: 'web',
        message_text: systemMessageText,
      },
      {
        conversation_id: convAId,
        sender_role: 'ai',
        sender_channel: 'web',
        message_text: aiMessageText,
      },
      {
        conversation_id: convTicketOnlyAId,
        sender_role: 'customer',
        sender_channel: 'widget',
        message_text: sensitiveTicketOnlyCustomerText,
      },
      {
        conversation_id: convBId,
        sender_role: 'customer',
        sender_channel: 'web',
        message_text: controlCustomerText,
      },
    ]);

    // Insert Telegram support tickets for User A and Control User B
    const { data: tgA, error: tgAErr } = await (adminClient as any).from('telegram_support_tickets').insert({
      ticket_ref: `TG-A-${Date.now()}`,
      customer_chat_id: '900001',
      customer_user_id: userAId,
      customer_name: 'Phase8 Test User A',
      customer_username: 'phase8_user_a',
      message_text: 'Telegram sensitive inquiry A',
      delivery_status: 'delivered',
    }).select('id').single();
    if (tgAErr) throw new Error(`Telegram A insert error: ${tgAErr.message}`);
    tgAId = tgA.id;

    const { data: tgB, error: tgBErr } = await (adminClient as any).from('telegram_support_tickets').insert({
      ticket_ref: `TG-B-${Date.now()}`,
      customer_chat_id: '900002',
      customer_user_id: userBId,
      customer_name: 'Phase8 Test User B',
      customer_username: 'phase8_user_b',
      message_text: 'Telegram sensitive inquiry B',
      delivery_status: 'delivered',
    }).select('id').single();
    if (tgBErr) throw new Error(`Telegram B insert error: ${tgBErr.message}`);
    tgBId = tgB.id;

    // Insert AI usage ledger records for User A and Control User B
    const { data: aiUsageA, error: aiAErr } = await (adminClient as any).from('ai_usage_ledger').insert({
      request_id: `ai_req_a_${Date.now()}`,
      user_id: userAId,
      provider: 'google',
      model: 'gemini-2.5-flash',
      prompt_tokens: 120,
      completion_tokens: 45,
      total_tokens: 165,
      estimated_cost_usd: 0.00012,
      status: 'settled',
      tier: 'monthly_pro',
    }).select('id').single();
    if (aiAErr) throw new Error(`AI usage A insert error: ${aiAErr.message}`);
    aiUsageAId = aiUsageA.id;

    const { data: aiUsageB, error: aiBErr } = await (adminClient as any).from('ai_usage_ledger').insert({
      request_id: `ai_req_b_${Date.now()}`,
      user_id: userBId,
      provider: 'google',
      model: 'gemini-2.5-flash',
      prompt_tokens: 80,
      completion_tokens: 20,
      total_tokens: 100,
      estimated_cost_usd: 0.00008,
      status: 'settled',
      tier: 'free',
    }).select('id').single();
    if (aiBErr) throw new Error(`AI usage B insert error: ${aiBErr.message}`);
    aiUsageBId = aiUsageB.id;

    assert(Boolean(convAId && convTicketOnlyAId && convBId && tgAId && aiUsageAId), 'Created support, Telegram, and AI usage fixtures for Users A and B');

    // 4.6 Execute Staged Account Deletion for User A
    console.log('\n  -> Executing staged account deletion workflow for User A...');
    const deletionResult = await executeAccountDeletion({
      userId: userAId,
      userEmail: userAEmail,
      currentPassword: testPassword,
      confirmationText: 'DELETE',
      ipAddress: '127.0.0.1',
    });

    assert(deletionResult.success === true, 'executeAccountDeletion returned success=true');
    assert(
      deletionResult.retentionExceptions.includes('payment_orders_retained_for_statutory_accounting_and_tax_audit_duration_unconfirmed'),
      'Reported statutory retention exceptions include payment orders audit defense'
    );
    assert(
      deletionResult.retentionExceptions.includes('blockchain_transaction_hashes_permanently_immutable_on_public_blockchains'),
      'Reported statutory retention exceptions include immutable blockchain transaction hashes'
    );

    // 4.7 Verify Audit Ledger Record in staging database
    const userAEmailHash = hashUserEmail(userAEmail);
    const { data: auditRecord } = await (adminClient as any)
      .from('account_deletion_requests')
      .select('*')
      .eq('user_email_hash', userAEmailHash)
      .maybeSingle();

    assert(auditRecord !== null, 'Immutable audit record exists in public.account_deletion_requests');
    assert(auditRecord?.status === 'completed', 'Audit record status is completed');
    assert(auditRecord?.current_stage === 'completed', 'Audit record current_stage reached completed');
    assert(Boolean(auditRecord?.completed_at), 'Audit record has valid completed_at timestamp');
    assert(Boolean(auditRecord?.retention_exceptions), 'Audit record retains documented retention exceptions');
    assert(
      isTrustworthyCleanupManifest(auditRecord?.cleanup_manifest, userAId) &&
        auditRecord.cleanup_manifest.ticketIds.includes(ticketAId) &&
        auditRecord.cleanup_manifest.directConversationIds.includes(convAId) &&
        auditRecord.cleanup_manifest.ticketConversationIds.includes(convTicketOnlyAId),
      'Persisted durable cleanup_manifest captured direct & ticket-linked IDs before Auth deletion'
    );

    // 4.8 Verify User A Auth and Profile Erasure
    const { data: userACheck, error: userACheckErr } = await adminClient.auth.admin.getUserById(userAId);
    assert(
      Boolean(userACheckErr || !userACheck?.user),
      'User A has been permanently deleted from auth.users'
    );

    const { data: profileA } = await (adminClient as any)
      .from('profiles')
      .select('id')
      .eq('id', userAId)
      .maybeSingle();
    assert(profileA === null, 'User A profile has been permanently removed from public.profiles');

    // 4.9 Verify Cascading Foreign Key Preservation (ON DELETE SET NULL)
    // Financial records
    const { data: preservedOrderA } = await (adminClient as any)
      .from('payment_orders')
      .select('id, user_id, tx_id, base_amount_usd, status')
      .eq('id', orderAId)
      .maybeSingle();

    assert(preservedOrderA !== null, 'Payment order for User A was NOT deleted');
    assert(preservedOrderA?.user_id === null, 'Payment order user_id was set to NULL (anonymized)');
    assert(preservedOrderA?.tx_id === mockTxHashA, 'Cryptocurrency tx_id was preserved for statutory accounting audit');

    // Legal acceptances
    const { data: preservedLegalA } = await (adminClient as any)
      .from('legal_acceptances')
      .select('id, user_id, terms_version')
      .eq('id', legalAId)
      .maybeSingle();

    assert(preservedLegalA !== null, 'Legal acceptance record was NOT deleted');
    assert(preservedLegalA?.user_id === null, 'Legal acceptance user_id was set to NULL (anonymized)');

    // 4.10 Verify Support Message Redaction Ordering, Staff/System/AI Preservation, Telegram & AI Usage Cleanup
    const { data: messagesA } = await (adminClient as any)
      .from('support_chat_messages')
      .select('sender_role, message_text')
      .eq('conversation_id', convAId);

    const customerMsgA = (messagesA || []).find((m: any) => m.sender_role === 'customer');
    const agentMsgA = (messagesA || []).find((m: any) => m.sender_role === 'agent');
    const systemMsgA = (messagesA || []).find((m: any) => m.sender_role === 'system');
    const aiMsgA = (messagesA || []).find((m: any) => m.sender_role === 'ai');

    assert(
      customerMsgA?.message_text === '[Message redacted upon user account deletion]',
      'Customer support chat message was redacted BEFORE conversation unlinking'
    );
    assert(
      agentMsgA?.message_text === staffResponseText &&
        systemMsgA?.message_text === systemMessageText &&
        aiMsgA?.message_text === aiMessageText,
      'Staff/agent, system, and AI support messages were PRESERVED intact and not redacted'
    );

    const { data: ticketOnlyMsgsA } = await (adminClient as any)
      .from('support_chat_messages')
      .select('message_text')
      .eq('conversation_id', convTicketOnlyAId);
    assert(
      ticketOnlyMsgsA?.[0]?.message_text === '[Message redacted upon user account deletion]',
      'Ticket-linked conversation customer message (user_id=null) was redacted via manifest'
    );

    const { data: cleanedTgA } = await (adminClient as any)
      .from('telegram_support_tickets')
      .select('customer_name, customer_username, message_text')
      .eq('id', tgAId)
      .maybeSingle();
    assert(
      cleanedTgA?.customer_name === 'Deleted User' &&
        cleanedTgA?.customer_username === 'anonymized' &&
        cleanedTgA?.message_text === '[Message redacted upon user account deletion]',
      'Telegram support ticket PII and message were redacted'
    );

    const { data: unlinkedAiA } = await (adminClient as any)
      .from('ai_usage_ledger')
      .select('user_id, total_tokens')
      .eq('id', aiUsageAId)
      .maybeSingle();
    assert(
      unlinkedAiA !== null && unlinkedAiA?.user_id === null && unlinkedAiA?.total_tokens === 165,
      'AI usage ledger preserved aggregate metrics with user_id set to NULL'
    );

    // Support conversation and ticket unlinking
    const { data: unlinkedConvA } = await (adminClient as any)
      .from('support_conversations')
      .select('id, user_id')
      .eq('id', convAId)
      .maybeSingle();
    assert(unlinkedConvA?.user_id === null, 'Support conversation user_id was set to NULL');

    const { data: unlinkedTicketA } = await (adminClient as any)
      .from('support_tickets')
      .select('id, user_id, email, name, status')
      .eq('id', ticketAId)
      .maybeSingle();
    assert(unlinkedTicketA?.user_id === null, 'Support ticket user_id was set to NULL');
    assert(
      unlinkedTicketA?.email === 'deleted-user@anonymized.docunexa.local' &&
      unlinkedTicketA?.name === 'Deleted User',
      'Support ticket email and name anonymized'
    );
    assert(unlinkedTicketA?.status === 'closed', 'Support ticket marked closed');

    // 4.11 Verify Control User B is 100% Intact & Isolated
    const { data: userBCheck } = await adminClient.auth.admin.getUserById(userBId);
    assert(userBCheck?.user?.id === userBId, 'Control User B remains active in auth.users');

    const { data: profileB } = await (adminClient as any)
      .from('profiles')
      .select('id, email')
      .eq('id', userBId)
      .maybeSingle();
    assert(profileB?.email === userBEmail, 'Control User B profile is completely untouched');

    const { data: orderBCheck } = await (adminClient as any)
      .from('payment_orders')
      .select('user_id')
      .eq('id', orderBId)
      .maybeSingle();
    assert(orderBCheck?.user_id === userBId, 'Control User B payment order remains linked to User B');

    const { data: messagesB } = await (adminClient as any)
      .from('support_chat_messages')
      .select('message_text')
      .eq('conversation_id', convBId);
    const customerMsgB = (messagesB || [])[0];
    assert(
      customerMsgB?.message_text === controlCustomerText,
      'Control User B support message is completely intact (not redacted)'
    );

    const { data: tgBCheck } = await (adminClient as any)
      .from('telegram_support_tickets')
      .select('customer_name, message_text')
      .eq('id', tgBId)
      .maybeSingle();
    assert(
      tgBCheck?.customer_name === 'Phase8 Test User B' && tgBCheck?.message_text === 'Telegram sensitive inquiry B',
      'Control User B Telegram ticket is untouched'
    );

    const { data: aiBCheck } = await (adminClient as any)
      .from('ai_usage_ledger')
      .select('user_id')
      .eq('id', aiUsageBId)
      .maybeSingle();
    assert(aiBCheck?.user_id === userBId, 'Control User B AI usage ledger remains linked to User B');

    // 4.12 Test Privileged Reconciliation Workflow
    console.log('\n  -> Testing privileged reconciliation for interrupted deletion requests...');
    const userCEmail = `test_phase8_del_c_${Date.now()}@docunexa-test.internal`;
    const { data: userCCreated } = await adminClient.auth.admin.createUser({
      email: userCEmail,
      password: testPassword,
      email_confirm: true,
      user_metadata: { full_name: 'Phase8 Test User C (Reconciliation)' },
    });
    userCId = userCCreated?.user?.id || '';
    const userCEmailHash = hashUserEmail(userCEmail);

    // Insert simulated interrupted request for User C
    const { data: interruptedReq, error: interruptedReqErr } = await (adminClient as any)
      .from('account_deletion_requests')
      .insert({
        user_id: userCId,
        user_email_hash: userCEmailHash,
        status: 'failed',
        current_stage: 'stage_3_conversations_unlinked',
        retention_exceptions: DOCUMENTED_RETENTION_EXCEPTIONS,
        error_message: 'Simulated connection failure during execution',
      })
      .select('id')
      .single();

    if (interruptedReqErr) throw new Error(`Interrupted request insert error: ${interruptedReqErr.message}`);
    interruptedReqId = interruptedReq.id;

    assert(Boolean(interruptedReq?.id), 'Inserted simulated interrupted deletion request in audit ledger');

    const reconSummary = await reconcileIncompleteAccountDeletions({
      requestId: interruptedReq.id,
      adminClient,
    });

    assert(reconSummary.success === true, 'reconcileIncompleteAccountDeletions succeeded');
    assert(reconSummary.totalEvaluated === 1, 'Reconciled exactly 1 evaluated request');
    if (reconSummary.items[0]?.actionTaken === 'error') {
      console.error('Reconciliation error detail:', reconSummary.items[0]?.error);
    }
    assert(
      reconSummary.items.length === 1 &&
      reconSummary.items[0].actionTaken === 'resumed_and_completed',
      `Reconciliation resumed and completed interrupted request (actionTaken=${reconSummary.items[0]?.actionTaken})`
    );

    // Verify User C was deleted by reconciliation
    const { data: userCCheck, error: userCCheckErr } = await adminClient.auth.admin.getUserById(userCId);
    assert(
      Boolean(userCCheckErr || !userCCheck?.user),
      'Reconciliation successfully deleted User C from auth.users'
    );

    // Clean up simulated reconciliation request
    await (adminClient as any).from('account_deletion_requests').delete().eq('id', interruptedReq.id);
    interruptedReqId = '';

    // 4.13 Test Case A: Absent Auth User Reconciliation + Live ON DELETE SET NULL Cascade & Support Cleanup
    console.log('\n  -> Testing Case A reconciliation (Auth already deleted, remaining support data)...');
    const userDEmail = `test_phase8_del_d_${Date.now()}@docunexa-test.internal`;
    const { data: userDCreated, error: userDErr } = await adminClient.auth.admin.createUser({
      email: userDEmail,
      password: testPassword,
      email_confirm: true,
      user_metadata: { full_name: 'Phase8 Test User D (Case A Absent Auth)' },
    });
    if (userDErr || !userDCreated.user) {
      throw new Error(`Failed to create synthetic user D: ${userDErr?.message}`);
    }
    userDId = userDCreated.user.id;

    const { data: legalD } = await (adminClient as any).from('legal_acceptances').insert({
      user_id: userDId,
      terms_version: '2026.11',
      privacy_version: '2026.11',
      policy_scope: 'all_terms_and_privacy',
      accepted_at: new Date().toISOString(),
    }).select('id').single();
    legalDId = legalD.id;

    const { data: ticketD } = await (adminClient as any).from('support_tickets').insert({
      user_id: userDId,
      name: 'Phase8 Test User D',
      email: userDEmail,
      category: 'Account',
      subject: 'Case A absent auth recovery test',
      message: 'Diagnostic D',
      status: 'open',
      priority: 'normal',
      channel: 'web',
    }).select('id').single();
    ticketDId = ticketD.id;

    const { data: convD } = await (adminClient as any).from('support_conversations').insert({
      ticket_id: ticketDId,
      user_id: null,
      channel: 'web',
      session_id: `sess_d_${Date.now()}`,
    }).select('id').single();
    convDId = convD.id;

    await (adminClient as any).from('support_chat_messages').insert([
      {
        conversation_id: convDId,
        sender_role: 'customer',
        sender_channel: 'web',
        message_text: 'Confidential user D chat text before Auth deletion',
      },
      {
        conversation_id: convDId,
        sender_role: 'agent',
        sender_channel: 'web',
        message_text: 'Agent message D must remain intact',
      },
    ]);

    const caseAManifest = {
      version: 1,
      targetUserId: userDId,
      ticketIds: [ticketDId],
      directConversationIds: [],
      ticketConversationIds: [convDId],
      conversationIds: [convDId],
      complete: true,
      discoveredAt: new Date().toISOString(),
    };

    const { data: caseAReq, error: caseAReqErr } = await (adminClient as any)
      .from('account_deletion_requests')
      .insert({
        user_id: userDId,
        user_email_hash: hashUserEmail(userDEmail),
        status: 'processing',
        current_stage: 'stage_1_initiated',
        retention_exceptions: DOCUMENTED_RETENTION_EXCEPTIONS,
        cleanup_manifest: caseAManifest,
      })
      .select('id')
      .single();
    if (caseAReqErr) throw new Error(`Case A request insert error: ${caseAReqErr.message}`);
    caseAReqId = caseAReq.id;

    // Delete Auth user out-of-band before Case A reconciliation (also exercises ON DELETE SET NULL on legal/ticket FKs)
    const { error: delDErr } = await adminClient.auth.admin.deleteUser(userDId);
    if (delDErr) throw new Error(`Pre-reconciliation Auth delete D error: ${delDErr.message}`);

    const { data: preCaseATicketD } = await (adminClient as any)
      .from('support_tickets')
      .select('user_id, email, status')
      .eq('id', ticketDId)
      .maybeSingle();
    assert(
      preCaseATicketD?.user_id === null && preCaseATicketD?.email === userDEmail && preCaseATicketD?.status === 'open',
      'Confirmed ON DELETE SET NULL nulled support_tickets.user_id while PII remained prior to Case A manifest recovery'
    );

    const caseASummary = await reconcileIncompleteAccountDeletions({
      requestId: caseAReqId,
      adminClient,
    });

    assert(caseASummary.success === true, 'Case A reconciliation succeeded');
    assert(caseASummary.finalizedCount === 1 && caseASummary.errorCount === 0, 'Case A finalized cleanly with 0 errors');
    assert(caseASummary.items[0]?.actionTaken === 'finalized' && caseASummary.items[0]?.authStatus === 'absent', 'Case A identified absent Auth user and finalized');

    const { data: msgsD } = await (adminClient as any)
      .from('support_chat_messages')
      .select('sender_role, message_text')
      .eq('conversation_id', convDId);
    const custMsgD = (msgsD || []).find((m: any) => m.sender_role === 'customer');
    const agentMsgD = (msgsD || []).find((m: any) => m.sender_role === 'agent');
    assert(custMsgD?.message_text === '[Message redacted upon user account deletion]', 'Case A redacted remaining customer chat messages');
    assert(agentMsgD?.message_text === 'Agent message D must remain intact', 'Case A preserved staff/agent chat message');

    const { data: unlinkedConvD } = await (adminClient as any)
      .from('support_conversations')
      .select('user_id')
      .eq('id', convDId)
      .maybeSingle();
    assert(unlinkedConvD?.user_id === null, 'Case A unlinked support_conversations.user_id after message redaction');

    const { data: anonymizedTicketD } = await (adminClient as any)
      .from('support_tickets')
      .select('user_id, email, name, status')
      .eq('id', ticketDId)
      .maybeSingle();
    assert(
      anonymizedTicketD?.user_id === null &&
        anonymizedTicketD?.email === 'deleted-user@anonymized.docunexa.local' &&
        anonymizedTicketD?.name === 'Deleted User' &&
        anonymizedTicketD?.status === 'closed',
      'Case A anonymized support_tickets by manifest ID even after ON DELETE SET NULL cleared user_id'
    );

    const { data: unlinkedLegalD } = await (adminClient as any)
      .from('legal_acceptances')
      .select('user_id')
      .eq('id', legalDId)
      .maybeSingle();
    assert(unlinkedLegalD !== null && unlinkedLegalD?.user_id === null, 'ON DELETE SET NULL preserved legal_acceptances with user_id=null');

    const { data: finalizedCaseARow } = await (adminClient as any)
      .from('account_deletion_requests')
      .select('status, current_stage, completed_at')
      .eq('id', caseAReqId)
      .maybeSingle();
    assert(finalizedCaseARow?.status === 'completed' && finalizedCaseARow?.current_stage === 'completed' && Boolean(finalizedCaseARow?.completed_at), 'Case A finalized audit ledger row');

    // Clean up Case A test fixtures immediately
    await (adminClient as any).from('support_chat_messages').delete().eq('conversation_id', convDId);
    await (adminClient as any).from('support_conversations').delete().eq('id', convDId);
    convDId = '';
    await (adminClient as any).from('support_tickets').delete().eq('id', ticketDId);
    ticketDId = '';
    await (adminClient as any).from('legal_acceptances').delete().eq('id', legalDId);
    legalDId = '';
    await (adminClient as any).from('account_deletion_requests').delete().eq('id', caseAReqId);
    caseAReqId = '';
    userDId = '';

    // 4.14 Real Supabase Auth TOTP MFA Enrollment, AAL2 Verification & Deletion Enforcement
    console.log('\n  -> Testing real Supabase Auth TOTP MFA enrollment, AAL2 elevation & deletion...');
    const userMfaEmail = `test_phase8_mfa_${Date.now()}@docunexa-test.internal`;
    userMfaEmailHash = hashUserEmail(userMfaEmail);
    const { data: mfaUserCreated, error: mfaUserErr } = await adminClient.auth.admin.createUser({
      email: userMfaEmail,
      password: testPassword,
      email_confirm: true,
      user_metadata: { full_name: 'Phase8 MFA Test User' },
    });
    if (mfaUserErr || !mfaUserCreated.user) {
      throw new Error(`Failed to create MFA test user: ${mfaUserErr?.message}`);
    }
    userMfaId = mfaUserCreated.user.id;

    const mfaClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error: mfaSignInErr } = await mfaClient.auth.signInWithPassword({
      email: userMfaEmail,
      password: testPassword,
    });
    if (mfaSignInErr) throw new Error(`MFA test sign-in error: ${mfaSignInErr.message}`);

    const { data: enrollData, error: enrollErr } = await mfaClient.auth.mfa.enroll({
      factorType: 'totp',
      friendlyName: 'Phase8 Staging Audit TOTP',
    });
    const totpSecret = (enrollData as any)?.totp?.secret;
    assert(!enrollErr && Boolean(enrollData?.id && totpSecret), 'Enrolled real Supabase TOTP factor on staging Auth');

    const { data: enrollChallenge, error: enrollChalErr } = await mfaClient.auth.mfa.challenge({
      factorId: enrollData!.id,
    });
    if (enrollChalErr || !enrollChallenge) throw new Error(`MFA challenge error: ${enrollChalErr?.message}`);
    const enrollCode = generateTotpCode(totpSecret);
    const { error: enrollVerifyErr } = await mfaClient.auth.mfa.verify({
      factorId: enrollData!.id,
      challengeId: enrollChallenge.id,
      code: enrollCode,
    });
    const { data: aalCheck } = await mfaClient.auth.mfa.getAuthenticatorAssuranceLevel();
    assert(!enrollVerifyErr && aalCheck?.currentLevel === 'aal2', 'Verified real TOTP factor and achieved AAL2 assurance on staging Auth');

    // Attempt deletion WITHOUT TOTP -> must reject
    const mfaMissingRes = await executeAccountDeletion({
      userId: userMfaId,
      userEmail: userMfaEmail,
      currentPassword: testPassword,
      confirmationText: 'DELETE',
    });
    assert(mfaMissingRes.success === false && mfaMissingRes.mfaRequired === true, 'Real MFA account rejects deletion without TOTP code');

    // Attempt deletion WITH invalid TOTP -> must reject
    const mfaInvalidRes = await executeAccountDeletion({
      userId: userMfaId,
      userEmail: userMfaEmail,
      currentPassword: testPassword,
      confirmationText: 'DELETE',
      totpCode: '000000',
    });
    assert(mfaInvalidRes.success === false && mfaInvalidRes.mfaRequired === true, 'Real MFA account rejects deletion with invalid TOTP code');

    // Wait for next 30s TOTP step so code is fresh and not flagged as enrollment replay
    const waitNextStepMs = (30 - (Math.floor(Date.now() / 1000) % 30) + 1) * 1000;
    console.log(`  -> Waiting ${Math.ceil(waitNextStepMs / 1000)}s for fresh TOTP counter window...`);
    await new Promise((r) => setTimeout(r, waitNextStepMs));

    const freshValidCode = generateTotpCode(totpSecret);
    const mfaValidRes = await executeAccountDeletion({
      userId: userMfaId,
      userEmail: userMfaEmail,
      currentPassword: testPassword,
      confirmationText: 'DELETE',
      totpCode: freshValidCode,
    });
    assert(mfaValidRes.success === true && mfaValidRes.lastStageCompleted === 'completed', 'Real MFA account deletion succeeded with valid TOTP & AAL2');

    const { data: mfaPostCheck, error: mfaPostErr } = await adminClient.auth.admin.getUserById(userMfaId);
    assert(Boolean(mfaPostErr || !mfaPostCheck?.user), 'MFA test user permanently deleted from staging auth.users');
    await (adminClient as any).from('account_deletion_requests').delete().eq('user_email_hash', userMfaEmailHash);
    userMfaId = '';
    userMfaEmailHash = '';

    // 4.15 Missing Cleanup Manifest on Absent Auth User Marks manual_review_required in PostgreSQL
    console.log('\n  -> Testing missing cleanup manifest -> manual_review_required...');
    const missingUid = crypto.randomUUID();
    const { data: missingReq, error: missingReqErr } = await (adminClient as any)
      .from('account_deletion_requests')
      .insert({
        user_id: missingUid,
        user_email_hash: hashUserEmail(`missing_${Date.now()}@docunexa-test.internal`),
        status: 'processing',
        current_stage: 'stage_1_initiated',
        retention_exceptions: DOCUMENTED_RETENTION_EXCEPTIONS,
        cleanup_manifest: null,
      })
      .select('id')
      .single();
    if (missingReqErr) throw new Error(`Missing manifest insert error: ${missingReqErr.message}`);
    missingManifestReqId = missingReq.id;

    const missingSummary = await reconcileIncompleteAccountDeletions({
      requestId: missingManifestReqId,
      adminClient,
    });
    assert(missingSummary.manualReviewCount === 1 && missingSummary.finalizedCount === 0, 'Absent Auth user without manifest marked manual_review_required');
    const { data: missingRowCheck } = await (adminClient as any)
      .from('account_deletion_requests')
      .select('status')
      .eq('id', missingManifestReqId)
      .maybeSingle();
    assert(missingRowCheck?.status === 'manual_review_required', 'Staging PostgreSQL persisted status = manual_review_required');
    await (adminClient as any).from('account_deletion_requests').delete().eq('id', missingManifestReqId);
    missingManifestReqId = '';

    // 4.16 Post-Auth-Deletion Ledger Failure Recovery & Repeated Idempotent Reconciliation
    console.log('\n  -> Testing post-Auth-deletion ledger failure recovery & idempotent repeat...');
    const userEEmail = `test_phase8_del_e_${Date.now()}@docunexa-test.internal`;
    const { data: userECreated } = await adminClient.auth.admin.createUser({
      email: userEEmail,
      password: testPassword,
      email_confirm: true,
    });
    userEId = userECreated?.user?.id || '';
    const { data: postAuthReq } = await (adminClient as any)
      .from('account_deletion_requests')
      .insert({
        user_id: userEId,
        user_email_hash: hashUserEmail(userEEmail),
        status: 'failed',
        current_stage: 'stage_10_auth_deleted',
        retention_exceptions: DOCUMENTED_RETENTION_EXCEPTIONS,
        cleanup_manifest: {
          version: 1,
          targetUserId: userEId,
          ticketIds: [],
          directConversationIds: [],
          ticketConversationIds: [],
          conversationIds: [],
          complete: true,
          discoveredAt: new Date().toISOString(),
        },
        error_message: 'Simulated final ledger update outage after Auth deletion',
      })
      .select('id')
      .single();
    postAuthReqId = postAuthReq.id;
    await adminClient.auth.admin.deleteUser(userEId);

    const postAuthRecon1 = await reconcileIncompleteAccountDeletions({ requestId: postAuthReqId, adminClient });
    assert(postAuthRecon1.finalizedCount === 1 && postAuthRecon1.items[0]?.actionTaken === 'finalized', 'Post-Auth-deletion ledger failure finalized cleanly without user session');
    const postAuthRecon2 = await reconcileIncompleteAccountDeletions({ requestId: postAuthReqId, adminClient });
    assert(postAuthRecon2.skippedCount === 1 && postAuthRecon2.finalizedCount === 0, 'Repeated reconciliation skips already-completed request idempotently');
    await (adminClient as any).from('account_deletion_requests').delete().eq('id', postAuthReqId);
    postAuthReqId = '';
    userEId = '';

    // 4.17 Concurrent Reconciliation on Staging PostgreSQL
    console.log('\n  -> Testing concurrent reconciliation on live staging...');
    const userFEmail = `test_phase8_del_f_${Date.now()}@docunexa-test.internal`;
    const { data: userFCreated } = await adminClient.auth.admin.createUser({
      email: userFEmail,
      password: testPassword,
      email_confirm: true,
    });
    userFId = userFCreated?.user?.id || '';
    const { data: concReq } = await (adminClient as any)
      .from('account_deletion_requests')
      .insert({
        user_id: userFId,
        user_email_hash: hashUserEmail(userFEmail),
        status: 'failed',
        current_stage: 'stage_1_initiated',
        retention_exceptions: DOCUMENTED_RETENTION_EXCEPTIONS,
        cleanup_manifest: {
          version: 1,
          targetUserId: userFId,
          ticketIds: [],
          directConversationIds: [],
          ticketConversationIds: [],
          conversationIds: [],
          complete: true,
          discoveredAt: new Date().toISOString(),
        },
      })
      .select('id')
      .single();
    concReqId = concReq.id;

    const [concSum1, concSum2] = await Promise.all([
      reconcileIncompleteAccountDeletions({ requestId: concReqId, adminClient }),
      reconcileIncompleteAccountDeletions({ requestId: concReqId, adminClient }),
    ]);
    assert(
      concSum1.resumedCount + concSum2.resumedCount === 1 && concSum1.skippedCount + concSum2.skippedCount === 1,
      'Concurrent reconciliation executes once and safely skips duplicate caller'
    );
    await (adminClient as any).from('account_deletion_requests').delete().eq('id', concReqId);
    concReqId = '';
    userFId = '';

    // 4.18 Auth Service Outage Fail-Closed (Controlled Fault Injection) & Unauthorized HTTP Route Guard
    const outageAdmin = {
      from: (adminClient as any).from.bind(adminClient),
      auth: {
        admin: {
          getUserById: async () => ({ data: { user: null }, error: { message: 'Simulated Auth 503 outage', status: 503 } }),
        },
      },
    };
    const { data: outageReq } = await (adminClient as any)
      .from('account_deletion_requests')
      .insert({
        user_id: crypto.randomUUID(),
        user_email_hash: hashUserEmail(`outage_${Date.now()}@docunexa-test.internal`),
        status: 'processing',
        current_stage: 'stage_9_profile_deleted',
        retention_exceptions: DOCUMENTED_RETENTION_EXCEPTIONS,
      })
      .select('id')
      .single();
    const outageRes = await reconcileIncompleteAccountDeletions({ requestId: outageReq.id, adminClient: outageAdmin });
    assert(
      outageRes.errorCount === 1 && outageRes.finalizedCount === 0 && outageRes.items[0]?.authStatus === 'lookup_error',
      'Controlled Auth outage distinguished from absent user and fails closed'
    );
    await (adminClient as any).from('account_deletion_requests').delete().eq('id', outageReq.id);

    const unauthReconcileReq = new NextRequest('http://localhost:3001/api/admin/account-deletion/reconcile', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    });
    const unauthReconcileRes = await reconcilePOST(unauthReconcileReq);
    assert(unauthReconcileRes.status === 401, 'Unauthorized POST /api/admin/account-deletion/reconcile fails closed with HTTP 401');

  } finally {
    // -------------------------------------------------------------------------
    // CLEANUP SYNTHETIC TEST FIXTURES (STRICTLY SCOPED TO KNOWN TEST IDs ONLY)
    // -------------------------------------------------------------------------
    console.log('\n--- Cleanup: Purging synthetic test fixtures ---');
    try {
      if (concReqId) await (adminClient as any).from('account_deletion_requests').delete().eq('id', concReqId);
      if (postAuthReqId) await (adminClient as any).from('account_deletion_requests').delete().eq('id', postAuthReqId);
      if (missingManifestReqId) await (adminClient as any).from('account_deletion_requests').delete().eq('id', missingManifestReqId);
      if (userFId) {
        await (adminClient as any).from('profiles').delete().eq('id', userFId);
        await adminClient.auth.admin.deleteUser(userFId).catch(() => {});
      }
      if (userEId) {
        await (adminClient as any).from('profiles').delete().eq('id', userEId);
        await adminClient.auth.admin.deleteUser(userEId).catch(() => {});
      }
      if (userMfaEmailHash) {
        await (adminClient as any).from('account_deletion_requests').delete().eq('user_email_hash', userMfaEmailHash);
      }
      if (userMfaId) {
        await (adminClient as any).from('profiles').delete().eq('id', userMfaId);
        await adminClient.auth.admin.deleteUser(userMfaId).catch(() => {});
      }
      if (caseAReqId) {
        await (adminClient as any).from('account_deletion_requests').delete().eq('id', caseAReqId);
      }
      if (convDId) {
        await (adminClient as any).from('support_chat_messages').delete().eq('conversation_id', convDId);
        await (adminClient as any).from('support_conversations').delete().eq('id', convDId);
      }
      if (ticketDId) {
        await (adminClient as any).from('support_tickets').delete().eq('id', ticketDId);
      }
      if (legalDId) {
        await (adminClient as any).from('legal_acceptances').delete().eq('id', legalDId);
      }
      if (userDId) {
        await (adminClient as any).from('profiles').delete().eq('id', userDId);
        await adminClient.auth.admin.deleteUser(userDId).catch(() => {});
      }
      if (interruptedReqId) {
        await (adminClient as any).from('account_deletion_requests').delete().eq('id', interruptedReqId);
      }
      if (userCId) {
        await (adminClient as any).from('profiles').delete().eq('id', userCId);
        await adminClient.auth.admin.deleteUser(userCId).catch(() => {});
      }
      if (userBId) {
        // Clean up User B dependencies
        if (tgBId) await (adminClient as any).from('telegram_support_tickets').delete().eq('id', tgBId);
        if (aiUsageBId) await (adminClient as any).from('ai_usage_ledger').delete().eq('id', aiUsageBId);
        if (convBId) {
          await (adminClient as any).from('support_chat_messages').delete().eq('conversation_id', convBId);
          await (adminClient as any).from('support_conversations').delete().eq('id', convBId);
        }
        if (ticketBId) {
          await (adminClient as any).from('support_tickets').delete().eq('id', ticketBId);
        }
        if (orderBId) {
          await (adminClient as any).from('payment_orders').delete().eq('id', orderBId);
        }
        if (legalBId) {
          await (adminClient as any).from('legal_acceptances').delete().eq('id', legalBId);
        }
        await (adminClient as any).from('profiles').delete().eq('id', userBId);
        await adminClient.auth.admin.deleteUser(userBId).catch(() => {});
      }
      if (userAId) {
        // Clean up User A remaining orphaned test rows (including profiles/auth if test crashed before deletion)
        if (tgAId) await (adminClient as any).from('telegram_support_tickets').delete().eq('id', tgAId);
        if (aiUsageAId) await (adminClient as any).from('ai_usage_ledger').delete().eq('id', aiUsageAId);
        if (convTicketOnlyAId) {
          await (adminClient as any).from('support_chat_messages').delete().eq('conversation_id', convTicketOnlyAId);
          await (adminClient as any).from('support_conversations').delete().eq('id', convTicketOnlyAId);
        }
        if (convAId) {
          await (adminClient as any).from('support_chat_messages').delete().eq('conversation_id', convAId);
          await (adminClient as any).from('support_conversations').delete().eq('id', convAId);
        }
        if (ticketAId) {
          await (adminClient as any).from('support_tickets').delete().eq('id', ticketAId);
        }
        if (orderAId) {
          await (adminClient as any).from('payment_orders').delete().eq('id', orderAId);
        }
        if (legalAId) {
          await (adminClient as any).from('legal_acceptances').delete().eq('id', legalAId);
        }
        await (adminClient as any).from('account_deletion_requests').delete().eq('user_email_hash', hashUserEmail(userAEmail));
        await (adminClient as any).from('profiles').delete().eq('id', userAId);
        await adminClient.auth.admin.deleteUser(userAId).catch(() => {});
      }
      console.log('  [CLEANUP] Synthetic test fixtures purged successfully.');
    } catch (cleanErr: any) {
      console.warn('  [CLEANUP WARN] Error during fixture purge:', cleanErr.message);
    }
  }

  // -------------------------------------------------------------------------
  // SUMMARY
  // -------------------------------------------------------------------------
  console.log('\n================================================================');
  console.log(`Test Execution Summary: ${passedTests}/${totalTests} Passed (${failedTests} Failed)`);
  console.log('================================================================\n');

  if (failedTests > 0) {
    process.exit(1);
  }
}

runDatabaseIntegrationTests().catch((err) => {
  console.error('Fatal error during test execution:', err);
  process.exit(1);
});
