import { NextRequest, NextResponse } from 'next/server';
import { isIP } from 'net';
import { requireAdminPermission } from '@/lib/admin/auth';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { logAdminAction } from '@/lib/admin/audit';
import { guardApiRequest } from '@/lib/security/apiGuard';
import {
  evaluateAdminIpRules,
  getAdminIpSnapshot,
  type AdminIpRule,
} from '@/lib/security/adminIpAccess';

export const dynamic = 'force-dynamic';

function validId(value: unknown): value is string {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export async function GET(req: NextRequest) {
  const { errorResponse } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'admin-ip-access-read',
    maxRequests: 60,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    await requireAdminPermission('security.ip.manage');
    const snapshot = await getAdminIpSnapshot();
    return NextResponse.json({ success: true, ...snapshot }, {
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    });
  } catch (error: any) {
    const status = error?.statusCode || 500;
    return NextResponse.json({
      success: false,
      error: status === 403 ? error.message : 'IP access configuration is temporarily unavailable.',
    }, { status });
  }
}

export async function POST(req: NextRequest) {
  const { errorResponse } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: 8 * 1024,
    rateLimitAction: 'admin-ip-access-write',
    maxRequests: 30,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    const { profile } = await requireAdminPermission('security.ip.manage');
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ success: false, error: 'Invalid IP access request.' }, { status: 400 });
    }

    const snapshot = await getAdminIpSnapshot();
    const admin = createAdminSupabaseClient() as any;
    const now = new Date().toISOString();

    if (body.action === 'mode') {
      if (body.mode !== 'off' && body.mode !== 'enforce') {
        return NextResponse.json({ success: false, error: 'Mode must be off or enforce.' }, { status: 400 });
      }
      if (body.mode === 'enforce') {
        if (isIP(snapshot.currentIp) === 0 ||
            !evaluateAdminIpRules(snapshot.currentIp, snapshot.rules).allowed) {
          return NextResponse.json({
            success: false,
            error: 'This change would block your current administrator IP. Add a matching Allow rule first.',
          }, { status: 409 });
        }
      }

      const { error } = await admin.from('ip_access_settings').upsert({
        singleton: true,
        mode: body.mode,
        updated_by: profile.id,
        updated_at: now,
      }, { onConflict: 'singleton' });
      if (error) throw Object.assign(new Error('Could not update IP access mode.'), { statusCode: 503 });

      const audit = await logAdminAction({
        adminUserId: profile.id,
        action: 'ip_access_mode_updated',
        metadata: { mode: body.mode },
        reason: 'Administrator changed the IP access enforcement mode.',
      });
      if (!audit.success) {
        return NextResponse.json({ success: false, error: 'Mode saved, but the audit record could not be verified. Check the audit log before proceeding.' }, { status: 503 });
      }
      return NextResponse.json({ success: true, mode: body.mode });
    }

    if (body.action === 'create_rule') {
      const network = typeof body.network === 'string' ? body.network.trim() : '';
      const family = isIP(network);
      const prefix = Number(body.prefixLength);
      const effect = body.effect;
      const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
      const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
      const expiresAtInput = typeof body.expiresAt === 'string' && body.expiresAt.trim() ? body.expiresAt.trim() : null;
      const validPrefix = family === 4
        ? Number.isInteger(prefix) && prefix >= 16 && prefix <= 32
        : family === 6
          ? Number.isInteger(prefix) && prefix >= 32 && prefix <= 128
          : false;

      if (!validPrefix || (effect !== 'allow' && effect !== 'deny') ||
          reason.length < 5 || reason.length > 240 || notes.length > 500) {
        return NextResponse.json({ success: false, error: 'Enter a valid IPv4/IPv6 address, prefix, effect, and a reason of 5–240 characters.' }, { status: 400 });
      }

      let expiresAt: string | null = null;
      if (expiresAtInput) {
        const parsed = new Date(expiresAtInput);
        if (!Number.isFinite(parsed.getTime()) || parsed.getTime() <= Date.now() ||
            parsed.getTime() > Date.now() + 366 * 24 * 60 * 60 * 1000) {
          return NextResponse.json({ success: false, error: 'Expiry must be in the future and no more than 366 days away.' }, { status: 400 });
        }
        expiresAt = parsed.toISOString();
      }
      if (effect === 'deny' && !expiresAt) {
        return NextResponse.json({ success: false, error: 'Deny rules must have an expiry time.' }, { status: 400 });
      }

      const candidateRule: AdminIpRule = {
        id: 'pending-rule',
        network,
        address_family: family,
        prefix_length: prefix,
        effect,
        reason,
        notes: notes || null,
        enabled: true,
        created_at: now,
        expires_at: expiresAt,
      };
      if (snapshot.mode === 'enforce' &&
          !evaluateAdminIpRules(snapshot.currentIp, [...snapshot.rules, candidateRule]).allowed) {
        return NextResponse.json({ success: false, error: 'This rule would block your current administrator IP. Change the rule or add a more-specific Allow rule first.' }, { status: 409 });
      }

      const { data, error } = await admin.from('ip_access_rules').insert({
        network,
        address_family: family,
        prefix_length: prefix,
        effect,
        reason,
        notes: notes || null,
        enabled: true,
        created_by: profile.id,
        expires_at: expiresAt,
      }).select('id, network, address_family, prefix_length, effect, reason, notes, enabled, created_at, expires_at').single();
      if (error || !data) throw Object.assign(new Error('Could not save the IP access rule.'), { statusCode: 503 });

      const audit = await logAdminAction({
        adminUserId: profile.id,
        action: 'ip_access_rule_created',
        metadata: { ruleId: data.id, network, prefixLength: prefix, effect },
        reason,
      });
      if (!audit.success) {
        return NextResponse.json({ success: false, error: 'Rule saved, but its audit record could not be verified. Review the rule and audit log.' }, { status: 503 });
      }
      return NextResponse.json({ success: true, rule: data });
    }

    if (body.action === 'disable_rule') {
      if (!validId(body.ruleId)) {
        return NextResponse.json({ success: false, error: 'Invalid rule identifier.' }, { status: 400 });
      }
      const rule = snapshot.rules.find((item) => item.id === body.ruleId);
      if (!rule) return NextResponse.json({ success: false, error: 'Active IP rule not found.' }, { status: 404 });

      const remainingRules = snapshot.rules.filter((item) => item.id !== rule.id);
      if (snapshot.mode === 'enforce' &&
          !evaluateAdminIpRules(snapshot.currentIp, remainingRules).allowed) {
        return NextResponse.json({ success: false, error: 'Disabling this rule would remove your current administrator IP from the allowlist.' }, { status: 409 });
      }

      const { data, error } = await admin.from('ip_access_rules').update({
        enabled: false,
        disabled_by: profile.id,
        disabled_at: now,
        updated_at: now,
      }).eq('id', rule.id).eq('enabled', true).select('id').maybeSingle();
      if (error || !data) throw Object.assign(new Error('Could not disable the IP access rule.'), { statusCode: 503 });

      const audit = await logAdminAction({
        adminUserId: profile.id,
        action: 'ip_access_rule_disabled',
        metadata: { ruleId: rule.id, network: rule.network, effect: rule.effect },
        reason: 'Administrator disabled an IP access rule.',
      });
      if (!audit.success) {
        return NextResponse.json({ success: false, error: 'Rule disabled, but its audit record could not be verified.' }, { status: 503 });
      }
      return NextResponse.json({ success: true, disabledRuleId: rule.id });
    }

    return NextResponse.json({ success: false, error: 'Unsupported IP access action.' }, { status: 400 });
  } catch (error: any) {
    const status = error?.statusCode || 500;
    return NextResponse.json({
      success: false,
      error: status === 403 ? error.message : 'IP access change could not be completed.',
    }, { status });
  }
}
