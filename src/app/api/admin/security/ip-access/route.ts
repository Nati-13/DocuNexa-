import { NextRequest } from 'next/server';
import { requireAdmin } from '@/lib/admin/auth';
import { logAdminAction } from '@/lib/admin/audit';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { guardApiRequest, readBoundedJson, secureJsonResponse } from '@/lib/security/apiGuard';
import { getIpAccessEnforcementGate, ipNetworksOverlap, isSafeIpAccessNetwork, parseIpNetwork } from '@/lib/security/ipNetwork';

export const dynamic = 'force-dynamic';

interface CreateRuleBody {
  network?: unknown;
  effect?: unknown;
  reason?: unknown;
  notes?: unknown;
  expiresAt?: unknown;
}

function validateExpiry(value: unknown): string | null | undefined {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') return undefined;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return undefined;

  const now = Date.now();
  const minExpiry = now + 10 * 60 * 1000;
  const maxExpiry = now + 366 * 24 * 60 * 60 * 1000;
  if (parsed < minExpiry || parsed > maxExpiry) return undefined;
  return new Date(parsed).toISOString();
}

function isValidRuleReason(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length >= 5 && value.trim().length <= 240;
}

function isValidNotes(value: unknown): value is string | null {
  return value === undefined || value === null ||
    (typeof value === 'string' && value.trim().length <= 500);
}

function migrationUnavailable(error: unknown) {
  const message = error instanceof Error ? error.message : String(error || '');
  return /ip_access_(rules|settings|match_observations)|does not exist|schema cache/i.test(message);
}

export async function GET(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'admin-ip-access-read',
    maxRequests: 60,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    await requireAdmin();
    const admin = createAdminSupabaseClient() as any;

    const [{ data: rules, error: rulesError }, { data: settings, error: settingsError }, observations] =
      await Promise.all([
        admin
          .from('ip_access_rules')
          .select('id, network, address_family, prefix_length, effect, reason, notes, enabled, created_at, expires_at, disabled_at')
          .order('created_at', { ascending: false })
          .limit(200),
        admin
          .from('ip_access_settings')
          .select('mode, updated_at')
          .eq('singleton', true)
          .maybeSingle(),
        admin
          .from('ip_access_match_observations')
          .select('rule_id', { count: 'exact', head: true })
          .eq('observation_day', new Date().toISOString().slice(0, 10)),
      ]);

    if (rulesError || settingsError || observations.error) {
      const error = rulesError || settingsError || observations.error;
      if (migrationUnavailable(error)) {
        return secureJsonResponse(
          { error: 'IP_ACCESS_MIGRATION_REQUIRED', message: 'The IP access monitoring migration must be applied to the connected staging database before this console can be used.' },
          { status: 503 },
          requestId,
        );
      }
      return secureJsonResponse(
        { error: 'IP_ACCESS_LOAD_FAILED', message: 'Unable to load IP access settings.' },
        { status: 503 },
        requestId,
      );
    }

    return secureJsonResponse({
      success: true,
      mode: settings?.mode === 'enforce' ? (getIpAccessEnforcementGate().approved ? 'enforce' : 'off') : settings?.mode === 'dry_run' ? 'dry_run' : 'off',
      canEnforce: getIpAccessEnforcementGate().approved,
      updatedAt: settings?.updated_at || null,
      rules: rules || [],
      observationsToday: observations.count || 0,
    }, { status: 200 }, requestId);
  } catch (error: any) {
    return secureJsonResponse(
      { error: error?.message || 'Unauthorized or unable to load IP access settings.' },
      { status: error?.statusCode || 500 },
      requestId,
    );
  }
}

export async function POST(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: 8192,
    rateLimitAction: 'admin-ip-access-create',
    maxRequests: 10,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    const { adminUserId } = await requireAdmin();
    const bounded = await readBoundedJson<CreateRuleBody>(req, 8192, requestId);
    if (bounded.errorResponse) return bounded.errorResponse;

    const body = bounded.data || {};
    if (typeof body.network !== 'string') {
      return secureJsonResponse({ error: 'A valid IPv4, IPv6 or CIDR network is required.' }, { status: 400 }, requestId);
    }

    const network = parseIpNetwork(body.network);
    if (!network || !isSafeIpAccessNetwork(network)) {
      return secureJsonResponse(
        { error: 'Invalid or overly broad network. Use IPv4 /16–/32 or IPv6 /32–/128.' },
        { status: 400 },
        requestId,
      );
    }
    if (body.effect !== 'deny' && body.effect !== 'allow') {
      return secureJsonResponse({ error: 'Rule effect must be deny or allow.' }, { status: 400 }, requestId);
    }
    const gate = getIpAccessEnforcementGate();
    if (body.effect === 'deny' && gate.recoveryNetworks.some((entry) => {
      const recovery = parseIpNetwork(entry);
      return recovery ? ipNetworksOverlap(network, recovery) : false;
    })) {
      return secureJsonResponse({ error: 'This network overlaps the protected administrator recovery allowlist and cannot be denied.' }, { status: 400 }, requestId);
    }
    if (!isValidRuleReason(body.reason)) {
      return secureJsonResponse({ error: 'Reason must contain 5 to 240 characters.' }, { status: 400 }, requestId);
    }
    if (!isValidNotes(body.notes)) {
      return secureJsonResponse({ error: 'Notes must be 500 characters or fewer.' }, { status: 400 }, requestId);
    }

    const expiresAt = validateExpiry(body.expiresAt);
    if (expiresAt === undefined || (body.effect === 'deny' && expiresAt === null)) {
      return secureJsonResponse(
        { error: body.effect === 'deny'
          ? 'Deny rules must expire within 366 days; choose an expiry at least 10 minutes in the future.'
          : 'Expiry must be at least 10 minutes in the future and no more than 366 days away.' },
        { status: 400 },
        requestId,
      );
    }

    const admin = createAdminSupabaseClient() as any;
    const now = new Date().toISOString();
    const { data: inserted, error: insertError } = await admin
      .from('ip_access_rules')
      .insert({
        network: network.network,
        address_family: network.family,
        prefix_length: network.prefixLength,
        effect: body.effect,
        reason: body.reason.trim(),
        notes: typeof body.notes === 'string' ? body.notes.trim() || null : null,
        enabled: true,
        created_by: adminUserId,
        created_at: now,
        updated_at: now,
        expires_at: expiresAt,
      })
      .select('id, network, address_family, prefix_length, effect, reason, notes, enabled, created_at, expires_at, disabled_at')
      .single();

    if (insertError) {
      if (migrationUnavailable(insertError)) {
        return secureJsonResponse(
          { error: 'IP_ACCESS_MIGRATION_REQUIRED', message: 'Apply the IP access monitoring migration to staging first.' },
          { status: 503 },
          requestId,
        );
      }
      return secureJsonResponse(
        { error: insertError.code === '23505' ? 'An active rule with this network and effect already exists.' : 'Unable to save the IP access rule.' },
        { status: insertError.code === '23505' ? 409 : 503 },
        requestId,
      );
    }

    const audit = await logAdminAction({
      adminUserId,
      action: 'ip_access_rule_created',
      reason: 'Administrator created an IP access rule.',
      metadata: {
        ruleId: inserted.id,
        network: inserted.network,
        effect: inserted.effect,
        ruleReason: inserted.reason,
        ruleNotes: inserted.notes,
        addressFamily: inserted.address_family,
        prefixLength: inserted.prefix_length,
        expiresAt: inserted.expires_at,
      },
    });

    if (!audit.success) {
      await admin.from('ip_access_rules').delete().eq('id', inserted.id);
      return secureJsonResponse(
        { error: 'IP_ACCESS_AUDIT_FAILED', message: 'The rule was rolled back because its audit event could not be recorded.' },
        { status: 503 },
        requestId,
      );
    }

    return secureJsonResponse({ success: true, rule: inserted }, { status: 201 }, requestId);
  } catch (error: any) {
    return secureJsonResponse(
      { error: error?.message || 'Unauthorized or unable to create IP access rule.' },
      { status: error?.statusCode || 500 },
      requestId,
    );
  }
}

export async function DELETE(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['DELETE'],
    rateLimitAction: 'admin-ip-access-disable',
    maxRequests: 10,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    const { adminUserId } = await requireAdmin();
    const ruleId = req.nextUrl.searchParams.get('ruleId');
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!ruleId || !uuidPattern.test(ruleId)) {
      return secureJsonResponse({ error: 'A valid rule ID is required.' }, { status: 400 }, requestId);
    }

    const admin = createAdminSupabaseClient() as any;
    const { data: existing, error: loadError } = await admin
      .from('ip_access_rules')
      .select('id, network, address_family, prefix_length, effect, reason, notes, enabled')
      .eq('id', ruleId)
      .maybeSingle();

    if (loadError || !existing) {
      return secureJsonResponse({ error: 'IP access rule was not found.' }, { status: 404 }, requestId);
    }
    if (!existing.enabled) {
      return secureJsonResponse({ success: true, message: 'The rule is already disabled.' }, { status: 200 }, requestId);
    }

    const now = new Date().toISOString();
    const { error: updateError } = await admin
      .from('ip_access_rules')
      .update({
        enabled: false,
        disabled_by: adminUserId,
        disabled_at: now,
        updated_at: now,
      })
      .eq('id', ruleId);

    if (updateError) {
      return secureJsonResponse({ error: 'Unable to disable the IP access rule.' }, { status: 503 }, requestId);
    }

    const audit = await logAdminAction({
      adminUserId,
      action: 'ip_access_rule_disabled',
      reason: 'Administrator disabled an IP access rule.',
      metadata: {
        ruleId,
        network: existing.network,
        effect: existing.effect,
        ruleReason: existing.reason,
        ruleNotes: existing.notes,
        addressFamily: existing.address_family,
        prefixLength: existing.prefix_length,
      },
    });

    if (!audit.success) {
      await admin.from('ip_access_rules').update({
        enabled: true,
        disabled_by: null,
        disabled_at: null,
        updated_at: new Date().toISOString(),
      }).eq('id', ruleId);
      return secureJsonResponse(
        { error: 'IP_ACCESS_AUDIT_FAILED', message: 'The rule was re-enabled because its audit event could not be recorded.' },
        { status: 503 },
        requestId,
      );
    }

    return secureJsonResponse({ success: true, ruleId }, { status: 200 }, requestId);
  } catch (error: any) {
    return secureJsonResponse(
      { error: error?.message || 'Unauthorized or unable to disable IP access rule.' },
      { status: error?.statusCode || 500 },
      requestId,
    );
  }
}

export async function PATCH(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['PATCH'],
    maxBodyBytes: 4096,
    rateLimitAction: 'admin-ip-access-mode',
    maxRequests: 5,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    const { adminUserId } = await requireAdmin();
    const bounded = await readBoundedJson<{ mode?: unknown }>(req, 4096, requestId);
    if (bounded.errorResponse) return bounded.errorResponse;

    const mode = bounded.data?.mode;
    if (mode !== 'off' && mode !== 'dry_run' && mode !== 'enforce') {
      return secureJsonResponse({ error: 'Mode must be off, dry_run or enforce.' }, { status: 400 }, requestId);
    }
    if (mode === 'enforce' && !getIpAccessEnforcementGate().approved) {
      return secureJsonResponse({ error: 'IP_ACCESS_ENFORCEMENT_LOCKED', message: 'Enforcement requires direct trusted ingress, an exact server-side recovery allowlist and explicit operator approval.' }, { status: 409 }, requestId);
    }

    const admin = createAdminSupabaseClient() as any;
    const { data: previousSettings } = await admin
      .from('ip_access_settings')
      .select('mode')
      .eq('singleton', true)
      .maybeSingle();
    const previousMode = previousSettings?.mode === 'dry_run' ? 'dry_run' : 'off';
    const now = new Date().toISOString();
    const { error: settingsError } = await admin
      .from('ip_access_settings')
      .upsert({
        singleton: true,
        mode,
        updated_by: adminUserId,
        updated_at: now,
      }, { onConflict: 'singleton' });

    if (settingsError) {
      if (migrationUnavailable(settingsError)) {
        return secureJsonResponse(
          { error: 'IP_ACCESS_MIGRATION_REQUIRED', message: 'Apply the IP access monitoring migration to staging first.' },
          { status: 503 },
          requestId,
        );
      }
      return secureJsonResponse({ error: 'Unable to update the IP access monitoring mode.' }, { status: 503 }, requestId);
    }

    const audit = await logAdminAction({
      adminUserId,
      action: 'ip_access_mode_updated',
      reason: 'Administrator changed the IP access monitoring mode.',
      metadata: { previousMode, mode },
    });

    if (!audit.success) {
      await admin.from('ip_access_settings').upsert({
        singleton: true,
        mode: previousMode,
        updated_by: adminUserId,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'singleton' });
      return secureJsonResponse(
        { error: 'IP_ACCESS_AUDIT_FAILED', message: 'The monitoring mode was restored because its audit event could not be recorded.' },
        { status: 503 },
        requestId,
      );
    }

    return secureJsonResponse({ success: true, mode, updatedAt: now }, { status: 200 }, requestId);
  } catch (error: any) {
    return secureJsonResponse(
      { error: error?.message || 'Unauthorized or unable to update IP access monitoring mode.' },
      { status: error?.statusCode || 500 },
      requestId,
    );
  }
}
