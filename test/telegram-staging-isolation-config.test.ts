/**
 * DocuNexa — Staging Isolation & Configuration Hardening Tests
 *
 * Strictly offline (zero live Supabase, zero live Telegram network calls):
 * 1. Content Security Policy dynamically constructs validated single-origin HTTPS+WSS
 *    connect-src entries from NEXT_PUBLIC_SUPABASE_URL and contains no hardcoded host.
 * 2. Arbitrary/wildcard/delimiter/non-HTTPS Supabase origins are strictly rejected.
 * 3. Active site URL & Telegram bot identity dynamically resolve from env vars and
 *    preserve production defaults when overrides are omitted.
 * 4. Bot command suffix stripping matches ONLY the active configured bot username.
 * 5. Generated Telegram customer keyboards, welcome messages, FAQ topics, privacy
 *    disclosure, knowledge tool links, and AI prompts reflect the active staging URL/handle.
 * 6. Admin /api/admin/support/telegram sync_webhook requires an explicit HTTPS URL matching
 *    explicit NEXT_PUBLIC_SITE_URL, rejects missing/mismatched/unsafe URLs cleanly with HTTP 400
 *    and zero fetch calls, preserves admin auth & CSRF protections, and accepts valid staging URLs.
 * 7. Webhook API and UI client files contain zero hardcoded staging-blocking identities.
 * 8. Admin sync_webhook helper & UI safety checks.
 * 9. scripts/run-staging.mjs fail-closed parser, duplicate-key rejection, prod-identity block, and env stripping.
 * 10. Real @next/env loadEnvConfig isolation proof & next.config.ts .next-staging vs .next distDir isolation.
 */

import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { pathToFileURL } from 'url';
import { NextRequest } from 'next/server';

process.env.DOCUNEXA_TEST_ENV = 'true';
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.SUPABASE_SECRET_KEY;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

import {
  resolveSupabaseConnectOrigins,
  buildContentSecurityPolicy,
} from '../src/lib/security/csp';
import {
  validateConfiguredSiteOrigin,
  getActiveSiteUrl,
  getActiveMiniAppUrl,
  getActiveWelcomeImageUrl,
  getActiveTelegramBotUsername,
  getActiveTelegramBotHandle,
  getActiveTelegramBotUrl,
  stripTelegramCommandSuffix,
  validateExplicitTelegramWebhookUrl,
  getMainNavigationKeyboard,
  getTelegramFaqTopics,
  getTelegramReplyForText,
} from '../src/lib/telegram/constants';
import {
  findTool,
  formatToolsList,
  getPrivacyDisclosure,
  getPdfUnitCutterKnowledge,
} from '../src/lib/telegram/knowledge';
import { askDocuNexaAiSpecialist } from '../src/lib/telegram/ai';
import {
  clearTelegramLocalCaches,
  handleTelegramWebhookUpdate,
} from '../src/lib/telegram/bot';
import { GET as webhookGet, POST as webhookPost } from '../src/app/api/telegram/webhook/route';
import { POST as adminTelegramPost } from '../src/app/api/admin/support/telegram/route';
import {
  setMockAdminSupabaseClient,
  setMockServerSupabaseClient,
} from '../src/lib/supabase/server';

const ORIGINAL_ENV = { ...process.env };
const ORIGINAL_FETCH = global.fetch;

function restoreEnv() {
  process.env = { ...ORIGINAL_ENV, DOCUNEXA_TEST_ENV: 'true' };
  global.fetch = ORIGINAL_FETCH;
}

function createIsolatedDb(options?: {
  user?: { id: string; email: string } | null;
  isAdmin?: boolean;
}) {
  const user =
    options && 'user' in options
      ? (options.user ?? null)
      : { id: '17d2c680-fc22-4a1d-863d-63d46b1905b9', email: 'admin@staging.test' };
  const isAdmin = options?.isAdmin ?? true;
  const tables: Record<string, Array<Record<string, any>>> = {
    telegram_support_tickets: [],
    telegram_support_mappings: [],
    telegram_processed_updates: [],
    admin_audit_logs: [],
    admin_users: user && isAdmin ? [{ user_id: user.id }] : [],
  };

  function makeQuery(table: string) {
    let op: 'select' | 'insert' | 'update' | 'upsert' = 'select';
    let payload: any = null;
    const filters: Array<[string, any]> = [];

    const q: any = {
      select() {
        return q;
      },
      insert(rows: any) {
        op = 'insert';
        payload = rows;
        return q;
      },
      upsert(rows: any) {
        op = 'upsert';
        payload = rows;
        return q;
      },
      update(vals: any) {
        op = 'update';
        payload = vals;
        return q;
      },
      eq(col: string, val: any) {
        filters.push([col, val]);
        return q;
      },
      order() {
        return q;
      },
      limit() {
        return q;
      },
      async maybeSingle() {
        const res = await q._exec();
        return { data: res.data?.[0] || null, error: null };
      },
      async single() {
        const res = await q._exec();
        if (!res.data || res.data.length === 0) {
          return { data: null, error: { code: 'PGRST116', message: 'No row' } };
        }
        return { data: res.data[0], error: null };
      },
      async _exec() {
        const list = (tables[table] ||= []);
        if (op === 'insert' || op === 'upsert') {
          const items = Array.isArray(payload) ? payload : [payload];
          const inserted = items.map((item) => ({
            id: `row_${list.length + 1}`,
            created_at: new Date().toISOString(),
            ...item,
          }));
          list.push(...inserted);
          return { data: inserted, error: null };
        }
        const matched = list.filter((row) => filters.every(([c, v]) => row[c] === v));
        if (op === 'update') {
          for (const row of matched) Object.assign(row, payload);
          return { data: matched, error: null };
        }
        return { data: matched, error: null };
      },
      then(resolve: any, reject: any) {
        return q._exec().then(resolve, reject);
      },
    };
    return q;
  }

  const adminClient: any = {
    from: (table: string) => makeQuery(table),
    rpc: async () => ({ data: true, error: null }),
    auth: {
      admin: {
        getUserById: async (uid: string) => ({
          data: {
            user:
              user && user.id === uid
                ? { ...user, email_confirmed_at: '2026-01-01T00:00:00Z' }
                : null,
          },
          error: null,
        }),
      },
    },
  };

  const serverClient: any = {
    auth: {
      getUser: async () => {
        if (!user) return { data: { user: null }, error: new Error('Not authenticated') };
        return { data: { user }, error: null };
      },
    },
    from: (table: string) => ({
      select: () => ({
        eq: (_col: string, val: any) => ({
          single: async () => {
            if (table === 'profiles' && user && val === user.id) {
              return { data: { id: user.id, email: user.email, plan: 'free' }, error: null };
            }
            if (table === 'admin_users' && user && isAdmin && val === user.id) {
              return { data: { id: user.id }, error: null };
            }
            return { data: null, error: { code: 'PGRST116', message: 'Not found' } };
          },
        }),
      }),
    }),
  };

  setMockAdminSupabaseClient(adminClient);
  setMockServerSupabaseClient(serverClient);
  return { tables };
}

async function runTests() {
  let passed = 0;

  try {
    // 1. CSP removes hardcoded production host and derives staging/prod origins cleanly
    {
      const nextConfigSrc = fs.readFileSync(
        path.join(process.cwd(), 'next.config.ts'),
        'utf8'
      );
      assert(
        !nextConfigSrc.includes('sztdcptdaxsqbazfbvhh'),
        'next.config.ts must not contain hardcoded Supabase project ref'
      );
      assert(
        nextConfigSrc.includes('buildContentSecurityPolicy(process.env.NEXT_PUBLIC_SUPABASE_URL)'),
        'next.config.ts must construct CSP from process.env.NEXT_PUBLIC_SUPABASE_URL'
      );

      const prodOrigins = resolveSupabaseConnectOrigins('https://prodproj123.supabase.co/rest/v1');
      assert.strictEqual(prodOrigins.valid, true);
      assert.strictEqual(prodOrigins.origin, 'https://prodproj123.supabase.co');
      assert.deepStrictEqual(prodOrigins.connectOrigins, [
        'https://prodproj123.supabase.co',
        'wss://prodproj123.supabase.co',
      ]);

      const stagingOrigins = resolveSupabaseConnectOrigins('https://stagingtestproj.supabase.co');
      assert.strictEqual(stagingOrigins.valid, true);
      assert.strictEqual(stagingOrigins.origin, 'https://stagingtestproj.supabase.co');
      assert.deepStrictEqual(stagingOrigins.connectOrigins, [
        'https://stagingtestproj.supabase.co',
        'wss://stagingtestproj.supabase.co',
      ]);

      const stagingCsp = buildContentSecurityPolicy('https://stagingtestproj.supabase.co');
      assert(
        stagingCsp.includes(
          "connect-src 'self' https://stagingtestproj.supabase.co wss://stagingtestproj.supabase.co"
        ),
        'Staging CSP must permit exact staging HTTPS and WSS origins'
      );
      assert(!stagingCsp.includes('*.supabase.co'), 'CSP must never emit wildcards');
      assert(!stagingCsp.includes('sztdcptdaxsqbazfbvhh'), 'CSP must never embed prod host');

      const loopbackOrigins = resolveSupabaseConnectOrigins('http://127.0.0.1:54321');
      assert.strictEqual(loopbackOrigins.valid, true);
      assert.deepStrictEqual(loopbackOrigins.connectOrigins, [
        'http://127.0.0.1:54321',
        'ws://127.0.0.1:54321',
      ]);
      passed++;
    }

    // 2. Arbitrary, wildcard, injection delimiter, and remote HTTP CSP origins rejected
    {
      const invalidInputs = [
        undefined,
        '',
        'https://*.supabase.co',
        "https://evil.com; script-src 'unsafe-inline'",
        'https://evil.com https://another.com',
        'http://remote-insecure.supabase.co',
        'https://user:pass@evil.supabase.co',
        'javascript:alert(1)',
        'not a url',
      ];
      for (const bad of invalidInputs) {
        const res = resolveSupabaseConnectOrigins(bad);
        assert.strictEqual(res.valid, false, `Expected valid=false for ${String(bad)}`);
        assert.deepStrictEqual(
          res.connectOrigins,
          [],
          `Malformed/unsafe Supabase URL should be rejected: ${String(bad)}`
        );
        const csp = buildContentSecurityPolicy(bad);
        assert(
          csp.includes("connect-src 'self' https://quge5.com"),
          `Rejected CSP input should yield connect-src with no Supabase origin: ${String(bad)}`
        );
        assert(!csp.includes('*.supabase.co'), 'CSP must never allow *.supabase.co wildcard');
        if (bad && bad.trim()) {
          assert(!csp.includes(bad.trim()), `CSP must never reflect rejected input: ${bad}`);
        }
      }
      passed++;
    }

    // 3. Production defaults preserved when env vars are omitted
    {
      delete process.env.NEXT_PUBLIC_SITE_URL;
      delete process.env.TELEGRAM_BOT_USERNAME;
      delete process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME;

      assert.strictEqual(getActiveSiteUrl(), 'https://docunexa.pro.et');
      assert.strictEqual(getActiveMiniAppUrl(), 'https://docunexa.pro.et/telegram-app');
      assert.strictEqual(
        getActiveWelcomeImageUrl(),
        'https://docunexa.pro.et/images/docunexa-telegram-welcome.png'
      );
      assert.strictEqual(getActiveTelegramBotUsername(), 'docunexa_bot');
      assert.strictEqual(getActiveTelegramBotHandle(), '@docunexa_bot');
      assert.strictEqual(getActiveTelegramBotUrl(), 'https://t.me/docunexa_bot');
      passed++;
    }

    // 4. Staging URL & bot username selection + rejection of invalid site origins
    {
      process.env.NEXT_PUBLIC_SITE_URL = 'https://staging.docunexa.example/';
      process.env.TELEGRAM_BOT_USERNAME = '@docunexa_staging_bot';

      assert.strictEqual(getActiveSiteUrl(), 'https://staging.docunexa.example');
      assert.strictEqual(getActiveMiniAppUrl(), 'https://staging.docunexa.example/telegram-app');
      assert.strictEqual(
        getActiveWelcomeImageUrl(),
        'https://staging.docunexa.example/images/docunexa-telegram-welcome.png'
      );
      assert.strictEqual(getActiveTelegramBotUsername(), 'docunexa_staging_bot');
      assert.strictEqual(getActiveTelegramBotHandle(), '@docunexa_staging_bot');
      assert.strictEqual(getActiveTelegramBotUrl(), 'https://t.me/docunexa_staging_bot');

      assert.strictEqual(validateConfiguredSiteOrigin('http://staging.example.com').valid, false);
      assert.strictEqual(validateConfiguredSiteOrigin('https://*.example.com').valid, false);
      assert.strictEqual(validateConfiguredSiteOrigin('https://user:pw@staging.example.com').valid, false);
      assert.strictEqual(validateConfiguredSiteOrigin('http://localhost:3000').valid, true);
      passed++;
    }

    // 5. Bot command suffix stripping respects ONLY active bot username
    {
      assert.strictEqual(stripTelegramCommandSuffix('/start@docunexa_staging_bot', 'docunexa_staging_bot'), 'start');
      assert.strictEqual(stripTelegramCommandSuffix('/TOOLS@DOCUNEXA_STAGING_BOT', 'docunexa_staging_bot'), 'tools');
      assert.strictEqual(
        stripTelegramCommandSuffix('/start@docunexa_bot', 'docunexa_staging_bot'),
        'start@docunexa_bot',
        'Cross-bot command suffix must not be stripped under staging bot'
      );
      assert.strictEqual(stripTelegramCommandSuffix('/help', 'docunexa_staging_bot'), 'help');
      passed++;
    }

    // 6. Generated keyboards, FAQ links, knowledge URLs, privacy notice, and webhook update links reflect staging identity
    {
      process.env.NEXT_PUBLIC_SITE_URL = 'https://staging.docunexa.example';
      process.env.TELEGRAM_BOT_USERNAME = 'docunexa_staging_bot';

      const keyboard = getMainNavigationKeyboard();
      const serializedKb = JSON.stringify(keyboard);
      assert(serializedKb.includes('https://staging.docunexa.example'), 'Main keyboard must use staging URL');
      assert(!serializedKb.includes('https://docunexa.pro.et'), 'Main keyboard must not hardcode prod site');

      const faq = getTelegramFaqTopics();
      assert(faq.coupon.includes('https://staging.docunexa.example/choose-plan'));
      assert(faq.support.includes('https://staging.docunexa.example/support'));
      assert(faq.tools.includes('https://staging.docunexa.example/tools'));

      const toolsList = formatToolsList();
      assert(toolsList.includes('https://staging.docunexa.example'));
      assert(!toolsList.includes('https://docunexa.pro.et'));

      const toolReply = findTool('pdf to word');
      assert(toolReply && toolReply.url.includes('https://staging.docunexa.example'));

      const privacy = getPrivacyDisclosure();
      assert(privacy.includes('https://staging.docunexa.example'));
      assert(privacy.includes('@docunexa_staging_bot'));
      assert(!privacy.includes('@docunexa_bot'));

      const knowledge = getPdfUnitCutterKnowledge();
      assert.strictEqual(
        knowledge.url,
        'https://staging.docunexa.example/tools/pdf-unit-cutter'
      );

      const replySupport = getTelegramReplyForText('/support');
      assert(replySupport && replySupport.text.includes('https://staging.docunexa.example/support'));

      // Webhook GET & dormant POST reflect staging bot handle & URL
      const wgRes = await webhookGet();
      const wgJson = await wgRes.json();
      assert.strictEqual(wgJson.handle, '@docunexa_staging_bot');
      assert.strictEqual(wgJson.url, 'https://t.me/docunexa_staging_bot');

      delete process.env.TELEGRAM_BOT_TOKEN;
      const wpRes = await webhookPost(new NextRequest('https://staging.docunexa.example/api/telegram/webhook', { method: 'POST' }));
      assert.strictEqual(wpRes.status, 503);
      const wpJson = await wpRes.json();
      assert.strictEqual(wpJson.handle, '@docunexa_staging_bot');
      assert.strictEqual(wpJson.url, 'https://t.me/docunexa_staging_bot');

      // Test live webhook update /start@docunexa_staging_bot sends staging URL & welcome photo
      createIsolatedDb();
      clearTelegramLocalCaches();
      process.env.TELEGRAM_BOT_TOKEN = 'test-staging-token';
      process.env.TELEGRAM_WEBHOOK_SECRET = 'test-staging-secret';

      const tgPayloads: Array<{ url: string; body: any }> = [];
      global.fetch = (async (input: any, init?: any) => {
        tgPayloads.push({
          url: String(input),
          body: init?.body ? JSON.parse(String(init.body)) : null,
        });
        return new Response(JSON.stringify({ ok: true, result: { message_id: 42 } }), { status: 200 });
      }) as any;

      const startRes = await handleTelegramWebhookUpdate(
        {
          update_id: 990001,
          message: {
            message_id: 1,
            chat: { id: 555001, type: 'private' },
            from: { id: 555001, first_name: 'Tester' },
            text: '/start@docunexa_staging_bot',
          },
        },
        'test-staging-secret'
      );
      assert.strictEqual(startRes.handled, 'customer_welcome_experience');
      assert.strictEqual(tgPayloads.length, 1);
      assert(tgPayloads[0].body.photo.startsWith('https://staging.docunexa.example/'));
      assert(JSON.stringify(tgPayloads[0].body).includes('https://staging.docunexa.example'));
      assert(!JSON.stringify(tgPayloads[0].body).includes('https://docunexa.pro.et'));

      // Verify /tools@docunexa_bot is NOT treated as /tools under staging bot username
      const crossBotRes = await handleTelegramWebhookUpdate(
        {
          update_id: 990002,
          message: {
            message_id: 2,
            chat: { id: 555002, type: 'private' },
            from: { id: 555002, first_name: 'Tester2' },
            text: '/tools@docunexa_bot',
          },
        },
        'test-staging-secret'
      );
      assert.notStrictEqual(crossBotRes.handled, 'customer_command_reply');

      // Verify NVIDIA AI specialist prompt includes staging URL cleanly when NVIDIA API is mocked
      process.env.NVIDIA_API_KEY = 'nvapi-test-key-0000000000';
      let capturedAiSystemPrompt = '';
      global.fetch = (async (_input: any, init?: any) => {
        const reqJson = JSON.parse(String(init?.body || '{}'));
        capturedAiSystemPrompt = reqJson?.messages?.[0]?.content || '';
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: 'Visit https://staging.docunexa.example/merge-pdf for instant local merging.',
                },
              },
            ],
          }),
          { status: 200 }
        );
      }) as any;

      const aiReply = await askDocuNexaAiSpecialist(555001, 'How do I merge two PDFs?');
      assert(capturedAiSystemPrompt.includes('https://staging.docunexa.example'));
      assert(!capturedAiSystemPrompt.includes('https://docunexa.pro.et'));
      assert(aiReply.text.includes('https://staging.docunexa.example'));
      passed++;
    }

    // 7. Admin webhook route enforces explicit HTTPS matching URL + auth + CSRF, rejects missing/mismatched without calling Telegram
    {
      let telegramFetchCount = 0;
      const recordedWebhookCalls: Array<{ url: string; body: any }> = [];
      global.fetch = (async (input: any, init?: any) => {
        telegramFetchCount++;
        recordedWebhookCalls.push({
          url: String(input),
          body: init?.body ? JSON.parse(String(init.body)) : null,
        });
        if (String(input).includes('/getWebhookInfo')) {
          return new Response(
            JSON.stringify({ ok: true, result: { url: 'https://staging.docunexa.example/api/telegram/webhook', pending_update_count: 0 } }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ ok: true, description: 'Webhook was set' }), { status: 200 });
      }) as any;

      // 7a: Unauthenticated -> 401
      createIsolatedDb({ user: null, isAdmin: false });
      delete process.env.ADMIN_SETUP_KEY;
      process.env.NEXT_PUBLIC_SITE_URL = 'https://staging.docunexa.example';
      const unauthRes = await adminTelegramPost(
        new NextRequest('https://staging.docunexa.example/api/admin/support/telegram', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            action: 'sync_webhook',
            url: 'https://staging.docunexa.example/api/telegram/webhook',
          }),
        })
      );
      assert.strictEqual(unauthRes.status, 401);
      assert.strictEqual(telegramFetchCount, 0);

      // 7b: Cookie-authenticated non-admin -> 403
      createIsolatedDb({ user: { id: 'non-admin-1', email: 'user@example.com' }, isAdmin: false });
      const nonAdminRes = await adminTelegramPost(
        new NextRequest('https://staging.docunexa.example/api/admin/support/telegram', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            action: 'sync_webhook',
            url: 'https://staging.docunexa.example/api/telegram/webhook',
          }),
        })
      );
      assert.strictEqual(nonAdminRes.status, 403);
      assert.strictEqual(telegramFetchCount, 0);

      // 7c: Cookie-authenticated admin with cross-origin Origin header -> 403 CSRF rejection
      createIsolatedDb({ user: { id: 'admin-1', email: 'admin@staging.test' }, isAdmin: true });
      const csrfRes = await adminTelegramPost(
        new NextRequest('https://staging.docunexa.example/api/admin/support/telegram', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'https://attacker.example',
          },
          body: JSON.stringify({
            action: 'sync_webhook',
            url: 'https://staging.docunexa.example/api/telegram/webhook',
          }),
        })
      );
      assert.strictEqual(csrfRes.status, 403);
      assert.strictEqual(telegramFetchCount, 0);

      // 7d: sync_webhook with omitted url -> 400 and NEVER defaults to docunexa.pro.et
      const missingUrlRes = await adminTelegramPost(
        new NextRequest('https://staging.docunexa.example/api/admin/support/telegram', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'https://staging.docunexa.example',
          },
          body: JSON.stringify({ action: 'sync_webhook' }),
        })
      );
      assert.strictEqual(missingUrlRes.status, 400);
      assert.strictEqual(telegramFetchCount, 0);

      // 7e: sync_webhook with cross-origin production URL against staging site -> 400
      const crossOriginUrlRes = await adminTelegramPost(
        new NextRequest('https://staging.docunexa.example/api/admin/support/telegram', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'https://staging.docunexa.example',
          },
          body: JSON.stringify({
            action: 'sync_webhook',
            url: 'https://docunexa.pro.et/api/telegram/webhook',
          }),
        })
      );
      assert.strictEqual(crossOriginUrlRes.status, 400);
      assert.strictEqual(telegramFetchCount, 0);

      // 7f: sync_webhook with HTTP or wrong path -> 400
      const badPathRes = await adminTelegramPost(
        new NextRequest('https://staging.docunexa.example/api/admin/support/telegram', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'https://staging.docunexa.example',
          },
          body: JSON.stringify({
            action: 'sync_webhook',
            url: 'https://staging.docunexa.example/api/other/hook',
          }),
        })
      );
      assert.strictEqual(badPathRes.status, 400);
      assert.strictEqual(telegramFetchCount, 0);

      // 7g: sync_webhook with unset NEXT_PUBLIC_SITE_URL -> 400
      delete process.env.NEXT_PUBLIC_SITE_URL;
      const unsetSiteRes = await adminTelegramPost(
        new NextRequest('https://staging.docunexa.example/api/admin/support/telegram', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            action: 'sync_webhook',
            url: 'https://staging.docunexa.example/api/telegram/webhook',
          }),
        })
      );
      assert.strictEqual(unsetSiteRes.status, 400);
      assert.strictEqual(telegramFetchCount, 0);

      // 7h: Valid explicit staging HTTPS URL with matching origin -> 200 and sends staging URL to Telegram
      process.env.NEXT_PUBLIC_SITE_URL = 'https://staging.docunexa.example';
      process.env.TELEGRAM_BOT_TOKEN = 'test-staging-token';
      process.env.TELEGRAM_WEBHOOK_SECRET = 'test-staging-webhook-secret';
      const validRes = await adminTelegramPost(
        new NextRequest('https://staging.docunexa.example/api/admin/support/telegram', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'https://staging.docunexa.example',
          },
          body: JSON.stringify({
            action: 'sync_webhook',
            url: 'https://staging.docunexa.example/api/telegram/webhook',
          }),
        })
      );
      assert.strictEqual(validRes.status, 200);
      assert.strictEqual(
        recordedWebhookCalls.length,
        2,
        'Should call setWebhook and getWebhookInfo once each'
      );
      assert.strictEqual(
        recordedWebhookCalls[0].body.url,
        'https://staging.docunexa.example/api/telegram/webhook'
      );
      assert.strictEqual(
        recordedWebhookCalls[0].body.secret_token,
        'test-staging-webhook-secret'
      );
      assert(!recordedWebhookCalls[0].body.url.includes('docunexa.pro.et'));
      passed++;
    }

    // 8. Validate webhook helper rejection edge cases & UI files free of hardcoded handle literal
    {
      assert.strictEqual(
        validateExplicitTelegramWebhookUrl(
          'http://staging.docunexa.example/api/telegram/webhook',
          'https://staging.docunexa.example'
        ).valid,
        false
      );
      assert.strictEqual(
        validateExplicitTelegramWebhookUrl(
          'https://staging.docunexa.example/api/telegram/webhook?debug=1',
          'https://staging.docunexa.example'
        ).valid,
        false
      );

      const adminPageSrc = fs.readFileSync(
        path.join(process.cwd(), 'src/app/admin/support/page.tsx'),
        'utf8'
      );
      assert(!adminPageSrc.includes('@docunexa_bot'));
      assert(adminPageSrc.includes('`${window.location.origin}/api/telegram/webhook`'));

      const supportClientSrc = fs.readFileSync(
        path.join(process.cwd(), 'src/app/support/SupportClient.tsx'),
        'utf8'
      );
      assert(!supportClientSrc.includes('@docunexa_bot'));

      const telegramAppClientSrc = fs.readFileSync(
        path.join(process.cwd(), 'src/app/telegram-app/TelegramAppClient.tsx'),
        'utf8'
      );
      assert(!telegramAppClientSrc.includes('@docunexa_bot'));

      const footerSrc = fs.readFileSync(
        path.join(process.cwd(), 'src/components/layout/Footer.tsx'),
        'utf8'
      );
      assert(!footerSrc.includes('@docunexa_bot'));
      assert(!footerSrc.includes('t.me/docunexa_bot'));

      const mobileDrawerSrc = fs.readFileSync(
        path.join(process.cwd(), 'src/components/layout/MobileDrawer.tsx'),
        'utf8'
      );
      assert(!mobileDrawerSrc.includes('@docunexa_bot'));
      assert(!mobileDrawerSrc.includes('t.me/docunexa_bot'));

      const supportPageSrc = fs.readFileSync(
        path.join(process.cwd(), 'src/app/support/page.tsx'),
        'utf8'
      );
      assert(!supportPageSrc.includes('@docunexa_bot'));

      assert.strictEqual(fs.existsSync(path.join(process.cwd(), 'public/icon.svg')), true);
      assert.strictEqual(fs.existsSync(path.join(process.cwd(), 'src/app/icon.svg')), false);
      assert.strictEqual(fs.existsSync(path.join(process.cwd(), 'public/apple-icon.png')), true);
      assert.strictEqual(fs.existsSync(path.join(process.cwd(), 'src/app/apple-icon.png')), false);
      passed++;
    }

    // 9. scripts/run-staging.mjs fail-closed parser, duplicate-key guard, and prod-identity blocking
    {
      const runnerUrl = pathToFileURL(path.resolve(process.cwd(), 'scripts/run-staging.mjs')).href;
      const runnerMod: any = await import(runnerUrl);
      const { parseStrictEnvContent, buildIsolatedStagingEnv, resolveStagingEnvFilePath } = runnerMod;

      // Rejects duplicate keys without leaking values
      assert.throws(
        () =>
          parseStrictEnvContent(
            'TELEGRAM_BOT_USERNAME=DocuNexa_Staging_Support_bot\nTELEGRAM_BOT_USERNAME=other_bot\n',
            '.env.staging.local'
          ),
        /Duplicate environment variable definition "TELEGRAM_BOT_USERNAME"/
      );

      // Refuses forbidden non-staging files
      for (const forbidden of ['.env', '.env.local', '.env.production', '.env.production.local', '.env.local.backup']) {
        assert.throws(
          () => resolveStagingEnvFilePath(process.cwd(), forbidden),
          /Refusing to load non-staging environment file/
        );
      }

      const validSyntheticStaging = {
        NEXT_PUBLIC_SUPABASE_URL: 'https://synthetic-test.supabase.co',
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_synthetic_staging',
        SUPABASE_SERVICE_ROLE_KEY: 'synthetic_service_role_key',
        TELEGRAM_BOT_TOKEN: '999999:synthetic_staging_bot_token',
        TELEGRAM_BOT_USERNAME: 'DocuNexa_Staging_Support_bot',
        TELEGRAM_WEBHOOK_SECRET: 'synthetic-webhook-secret-123',
        TELEGRAM_OWNER_CHAT_ID: '123456789',
        NVIDIA_API_KEY: 'nvapi-synthetic-staging-key',
        NEXT_PUBLIC_SITE_URL: 'https://staging.example.invalid',
      };

      // Rejects missing required staging variables
      for (const reqKey of [
        'NEXT_PUBLIC_SUPABASE_URL',
        'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
        'SUPABASE_SERVICE_ROLE_KEY',
        'TELEGRAM_BOT_TOKEN',
        'TELEGRAM_BOT_USERNAME',
        'TELEGRAM_WEBHOOK_SECRET',
        'TELEGRAM_OWNER_CHAT_ID',
        'NVIDIA_API_KEY',
        'NEXT_PUBLIC_SITE_URL',
      ]) {
        const partial = { ...validSyntheticStaging };
        delete (partial as any)[reqKey];
        assert.throws(
          () => buildIsolatedStagingEnv(partial, { mode: 'build', baseOsEnv: {} }),
          /Staging/
        );
      }

      // Rejects production identity leakage into staging
      assert.throws(
        () =>
          buildIsolatedStagingEnv(
            { ...validSyntheticStaging, TELEGRAM_BOT_USERNAME: 'docunexa_bot' },
            { mode: 'build', baseOsEnv: {} }
          ),
        /cannot use production bot/
      );
      assert.throws(
        () =>
          buildIsolatedStagingEnv(
            { ...validSyntheticStaging, NEXT_PUBLIC_SITE_URL: 'https://docunexa.pro.et' },
            { mode: 'build', baseOsEnv: {} }
          ),
        /must not point to the production host/
      );

      // Verifies ambient shell credentials are stripped & aliases pre-guarded
      const isolated = buildIsolatedStagingEnv(validSyntheticStaging, {
        mode: 'build',
        baseOsEnv: {
          PATH: process.env.PATH || '',
          TELEGRAM_BOT_TOKEN: 'AMBIENT_SHELL_PROD_TOKEN',
          SUPABASE_SECRET_KEY: 'AMBIENT_SHELL_SECRET_KEY',
          RESEND_API_KEY: 'AMBIENT_SHELL_RESEND',
          NEXT_PUBLIC_VERCEL_ENV: 'production',
        },
      });
      assert.strictEqual(isolated.DOCUNEXA_ACTIVE_ENV, 'staging');
      assert.strictEqual(isolated.NEXT_PUBLIC_VERCEL_ENV, '');
      assert.strictEqual(isolated.NODE_ENV, 'production');
      assert.strictEqual(isolated.TELEGRAM_BOT_TOKEN, '999999:synthetic_staging_bot_token');
      assert.strictEqual(isolated.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME, 'DocuNexa_Staging_Support_bot');
      assert.strictEqual(isolated.NEXT_PUBLIC_APP_URL, 'https://staging.example.invalid');
      assert.strictEqual(isolated.NEXT_PUBLIC_SUPABASE_ANON_KEY, '');
      assert.strictEqual(isolated.SUPABASE_SECRET_KEY, '');
      assert.strictEqual(isolated.RESEND_API_KEY, '');
      passed++;
    }

    // 10. Real @next/env loadEnvConfig non-fallback subprocess proof & .next-staging distDir isolation
    {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'docunexa-staging-iso-'));
      try {
        fs.writeFileSync(
          path.join(tmpDir, '.env.local'),
          [
            'NEXT_PUBLIC_SUPABASE_URL=https://synth-prod.supabase.co',
            'NEXT_PUBLIC_SUPABASE_ANON_KEY=SYNTH_PROD_ANON',
            'SUPABASE_SECRET_KEY=SYNTH_PROD_SECRET',
            'SMTP_USER=prod-smtp@example.invalid',
            'SMTP_PASS=SYNTH_PROD_SMTP_PASS',
            'RESEND_API_KEY=SYNTH_PROD_RESEND',
            'BYBIT_API_SECRET=SYNTH_PROD_BYBIT',
            'ADMIN_SETUP_KEY=SYNTH_PROD_ADMIN',
            'ANALYTICS_SALT=SYNTH_PROD_SALT',
            'NEXT_PUBLIC_VERCEL_ENV=production',
          ].join('\n'),
          'utf8'
        );
        fs.writeFileSync(
          path.join(tmpDir, '.env.production'),
          [
            'NEXT_PUBLIC_SUPABASE_URL=https://synth-prod-file.supabase.co',
            'TELEGRAM_BOT_TOKEN=111111:SYNTH_PROD_BOT_TOKEN',
            'NVIDIA_API_KEY=SYNTH_PROD_NVIDIA',
          ].join('\n'),
          'utf8'
        );
        const stagingEnvPath = path.join(tmpDir, '.env.staging.local');
        fs.writeFileSync(
          stagingEnvPath,
          [
            'NEXT_PUBLIC_SUPABASE_URL=https://synthetic-test.supabase.co',
            'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=SYNTH_STAGING_PUB',
            'SUPABASE_SERVICE_ROLE_KEY=SYNTH_STAGING_SERVICE_ROLE',
            'TELEGRAM_BOT_TOKEN=999999:SYNTH_STAGING_BOT_TOKEN',
            'TELEGRAM_BOT_USERNAME=DocuNexa_Staging_Support_bot',
            'TELEGRAM_WEBHOOK_SECRET=SYNTH_STAGING_WEBHOOK_SECRET',
            'TELEGRAM_OWNER_CHAT_ID=555555555',
            'NVIDIA_API_KEY=nvapi-synth-staging-key',
            'NEXT_PUBLIC_SITE_URL=https://staging.example.invalid',
          ].join('\n'),
          'utf8'
        );

        const nextEnvCjs = path.join(process.cwd(), 'node_modules/@next/env/dist/index.js');
        const probeCode = [
          `const { loadEnvConfig } = require(${JSON.stringify(nextEnvCjs)});`,
          `loadEnvConfig(${JSON.stringify(tmpDir)}, true, console, true);`,
          `loadEnvConfig(${JSON.stringify(tmpDir)}, false, console, true);`,
          `const out = {`,
          `  activeEnv: process.env.DOCUNEXA_ACTIVE_ENV,`,
          `  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,`,
          `  pubKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,`,
          `  anonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,`,
          `  serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY,`,
          `  secretKey: process.env.SUPABASE_SECRET_KEY,`,
          `  botUser: process.env.TELEGRAM_BOT_USERNAME,`,
          `  pubBotUser: process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME,`,
          `  botToken: process.env.TELEGRAM_BOT_TOKEN,`,
          `  smtpPass: process.env.SMTP_PASS,`,
          `  resend: process.env.RESEND_API_KEY,`,
          `  bybit: process.env.BYBIT_API_SECRET,`,
          `  adminSetup: process.env.ADMIN_SETUP_KEY,`,
          `  salt: process.env.ANALYTICS_SALT,`,
          `  nextVercelEnv: process.env.NEXT_PUBLIC_VERCEL_ENV,`,
          `};`,
          `process.stdout.write('\\n' + JSON.stringify(out));`,
        ].join(' ');

        const stdout = execFileSync(
          process.execPath,
          [
            path.join(process.cwd(), 'scripts/run-staging.mjs'),
            'exec',
            `--env-file=${stagingEnvPath}`,
            process.execPath,
            '-e',
            probeCode,
          ],
          { encoding: 'utf8' }
        );
        const jsonLine = stdout.trim().split(/\r?\n/).pop() || '{}';
        const probed = JSON.parse(jsonLine);

        assert.strictEqual(probed.activeEnv, 'staging');
        assert.strictEqual(probed.supabaseUrl, 'https://synthetic-test.supabase.co');
        assert.strictEqual(probed.pubKey, 'SYNTH_STAGING_PUB');
        assert.strictEqual(probed.anonKey, '');
        assert.strictEqual(probed.serviceKey, 'SYNTH_STAGING_SERVICE_ROLE');
        assert.strictEqual(probed.secretKey, '');
        assert.strictEqual(probed.botUser, 'DocuNexa_Staging_Support_bot');
        assert.strictEqual(probed.pubBotUser, 'DocuNexa_Staging_Support_bot');
        assert.strictEqual(probed.botToken, '999999:SYNTH_STAGING_BOT_TOKEN');
        assert.strictEqual(probed.smtpPass, '');
        assert.strictEqual(probed.resend, '');
        assert.strictEqual(probed.bybit, '');
        assert.strictEqual(probed.adminSetup, '');
        assert.strictEqual(probed.salt, '');
        assert.strictEqual(probed.nextVercelEnv, '');
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }

      // Verify next.config.ts distDir switches between .next and .next-staging and .gitignore ignores both
      const nextConfigSrc = fs.readFileSync(path.join(process.cwd(), 'next.config.ts'), 'utf8');
      assert(nextConfigSrc.includes("distDir: isStagingBuild ? '.next-staging' : '.next'"));
      const gitignoreSrc = fs.readFileSync(path.join(process.cwd(), '.gitignore'), 'utf8');
      assert(gitignoreSrc.includes('.next-staging/'));
      assert(gitignoreSrc.includes('.env*'));

      const layoutSrc = fs.readFileSync(path.join(process.cwd(), 'src/app/layout.tsx'), 'utf8');
      assert(layoutSrc.includes('process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_APP_URL'));
      passed++;
    }

    console.log(`ALL ${passed}/10 STAGING ISOLATION & CONFIG HARDENING TESTS PASSED`);
  } finally {
    restoreEnv();
  }
}

runTests().catch((err) => {
  console.error('STAGING ISOLATION TEST FAILED:', err);
  process.exit(1);
});
