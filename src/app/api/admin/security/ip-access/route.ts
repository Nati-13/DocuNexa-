import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/auth';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { guardApiRequest, readBoundedBody } from '@/lib/security/apiGuard';
import { getClientIp } from '@/lib/security/rateLimit';
import {
  evaluateIpAccessDryRun,
  IP_ACCESS_ENFORCEMENT_ENABLED,
  ipMatchesCidr,
  parseIpAddress,
  parseIpCidr,
  validateIpRuleInput,
} from '@/lib/security/ipAccessDryRun';
import { logAdminAction } from '@/lib/admin/audit';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const MAX_BODY_BYTES = 8 * 1024;
const MAX_RULES = 250;
const MAX_EVENTS = 50;

function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
  requestId?: string,
) {
  return NextResponse.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store, max-age=0',
      ...(requestId ? { 'x-request-id': requestId } : {}),
    },
  });
}

function isSchemaUnavailable(error: any): boolean {
  const code = String(error?.code || '');
  const message = String(error?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === 'PGRST204' ||
    message.includes('does not exist') ||
    message.includes('schema cache')
  );
}

function schemaUnavailableResponse(requestId: string) {
  return jsonResponse({
    success: false,
    code: 'IP_ACCESS_SCHEMA_NOT_READY',
    error: 'The IP access dry-run migration has not been installed in the connected database.',
    mode: 'dry_run',
    enforcementEnabled: false,
  }, 503, requestId);
}

function publicRule(row: any) {
  return {
    id: String(row.id),
    ruleType: row.rule_type,
    networkCidr: String(row.network_cidr),
    addressFamily: Number(row.address_family),
    prefixLength: Number(row.prefix_length),
    reason: String(row.reason || ''),
    mode: 'dry_run',
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    revocationReason: row.revocation_reason,
    active:
      !row.revoked_at &&
      (!row.expires_at || Date.parse(row.expires_at) > Date.now()),
  };
}

async function loadRules(admin: any) {
  return admin
    .from('admin_ip_access_rules')
    .select('id,rule_type,network_cidr,address_family,prefix_length,reason,mode,created_at,expires_at,revoked_at,revocation_reason')
    .order('created_at', { ascending: false })
    .limit(MAX_RULES);
}

async function loadEvents(admin: any) {
  return admin
    .from('admin_ip_access_events')
    .select('id,event_type,rule_type,network_cidr,reason,occurred_at,actor_user_id')
    .order('occurred_at', { ascending: false })
    .limit(MAX_EVENTS);
}

export async function GET(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'admin-ip-access-list',
    maxRequests: 30,
    windowSeconds: 60,
    failClosedOnUnavailable: true,
  });

  if (errorResponse) return errorResponse;

  try {
    await requireAdmin();
    const admin = createAdminSupabaseClient();
    const [rulesResult, eventsResult] = await Promise.all([
      loadRules(admin),
      loadEvents(admin),
    ]);

    const error = rulesResult.error || eventsResult.error;
    if (error) {
      if (isSchemaUnavailable(error)) return schemaUnavailableResponse(requestId);
      console.error('[Admin IP Access] list failed:', error.code || 'unknown');
      return jsonResponse({
        success: false,
        code: 'IP_ACCESS_READ_FAILED',
        error: 'Unable to load the IP access dry-run records.',
        mode: 'dry_run',
        enforcementEnabled: false,
      }, 503, requestId);
    }

    const operatorIp = getClientIp(req);
    const operatorRecoveryProtected = Boolean(
      parseIpAddress(operatorIp) && operatorIp !== '0.0.0.0',
    );

    return jsonResponse({
      success: true,
      mode: 'dry_run',
      enforcementEnabled: IP_ACCESS_ENFORCEMENT_ENABLED,
      operatorRecoveryProtected,
      rules: (rulesResult.data || []).map(publicRule),
      events: (eventsResult.data || []).map((event: any) => ({
        id: String(event.id),
        eventType: event.event_type,
        ruleType: event.rule_type,
        networkCidr: String(event.network_cidr),
        reason: String(event.reason || ''),
        occurredAt: event.occurred_at,
        actorUserId: event.actor_user_id,
      })),
    }, 200, requestId);
  } catch (error: any) {
    const status = Number(error?.statusCode) || 500;
    return jsonResponse({
      success: false,
      error: status === 401 || status === 403
        ? error.message
        : 'Unable to load IP access controls.',
      mode: 'dry_run',
      enforcementEnabled: false,
    }, status, requestId);
  }
}

export async function POST(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: MAX_BODY_BYTES,
    rateLimitAction: 'admin-ip-access-action',
    maxRequests: 20,
    windowSeconds: 60,
    failClosedOnUnavailable: true,
  });

  if (errorResponse) return errorResponse;

  try {
    const { adminUserId } = await requireAdmin();
    const bounded = await readBoundedBody(req, MAX_BODY_BYTES, requestId);
    if (bounded.errorResponse) return bounded.errorResponse;
    if (!bounded.rawText) {
      return jsonResponse({ success: false, error: 'A JSON request body is required.' }, 400, requestId);
    }

    let body: any;
    try {
      body = JSON.parse(bounded.rawText);
    } catch {
      return jsonResponse({ success: false, error: 'Request body must be valid JSON.' }, 400, requestId);
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return jsonResponse({ success: false, error: 'Request body must be a JSON object.' }, 400, requestId);
    }

    const admin = createAdminSupabaseClient();
    const action = body.action;

    if (action === 'evaluate') {
      const targetIp = typeof body.ip === 'string' ? body.ip.trim() : '';
      const address = parseIpAddress(targetIp);
      if (!address) {
        return jsonResponse({ success: false, error: 'Enter a valid IPv4 or IPv6 address.' }, 400, requestId);
      }

      const rulesResult = await loadRules(admin);
      if (rulesResult.error) {
        if (isSchemaUnavailable(rulesResult.error)) return schemaUnavailableResponse(requestId);
        console.error('[Admin IP Access] evaluation read failed:', rulesResult.error.code || 'unknown');
        return jsonResponse({ success: false, error: 'Unable to evaluate the dry-run rules.' }, 503, requestId);
      }

      const result = evaluateIpAccessDryRun(
        address.canonical,
        rulesResult.data || [],
        getClientIp(req),
      );

      return jsonResponse({
        success: true,
        mode: 'dry_run',
        enforcementEnabled: IP_ACCESS_ENFORCEMENT_ENABLED,
        result,
        note: 'This is a simulation only. It does not deny or allow any network request.',
      }, 200, requestId);
    }

    if (action === 'create') {
      const operatorIp = getClientIp(req);
      const validation = validateIpRuleInput({
        ruleType: body.ruleType,
        cidr: body.cidr,
        reason: body.reason,
        expiresAt: body.expiresAt == null || body.expiresAt === '' ? null : body.expiresAt,
        operatorIp,
      });

      if (!validation.valid) {
        return jsonResponse({ success: false, error: validation.error }, 400, requestId);
      }

      const { data, error } = await admin.rpc('admin_ip_access_create_rule', {
        p_admin_user_id: adminUserId,
        p_rule_type: body.ruleType,
        p_network_cidr: validation.cidr.canonicalCidr,
        p_address_family: validation.cidr.family,
        p_prefix_length: validation.cidr.prefixLength,
        p_reason: validation.reason,
        p_expires_at: validation.expiresAt,
      } as any);

      if (error) {
        if (isSchemaUnavailable(error)) return schemaUnavailableResponse(requestId);
        console.error('[Admin IP Access] create failed:', error.code || 'unknown');
        return jsonResponse({
          success: false,
          error: 'The rule could not be saved. Check that the dry-run schema is installed and the request is valid.',
          mode: 'dry_run',
        }, 400, requestId);
      }

      await logAdminAction({
        adminUserId,
        action: 'ip_access_rule_created',
        reason: validation.reason,
        metadata: {
          ruleType: body.ruleType,
          networkCidr: validation.cidr.canonicalCidr,
          expiresAt: validation.expiresAt,
          mode: 'dry_run',
        },
      });

      return jsonResponse({
        success: true,
        mode: 'dry_run',
        enforcementEnabled: IP_ACCESS_ENFORCEMENT_ENABLED,
        rule: data && typeof data === 'object' ? publicRule(data) : null,
        message: 'Dry-run rule created. No traffic is being blocked.',
      }, 201, requestId);
    }

    if (action === 'revoke') {
      const ruleId = typeof body.ruleId === 'string' ? body.ruleId.trim() : '';
      const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ruleId)) {
        return jsonResponse({ success: false, error: 'A valid rule ID is required.' }, 400, requestId);
      }
      if (reason.length < 5 || reason.length > 240) {
        return jsonResponse({ success: false, error: 'Revocation reason must contain 5 to 240 characters.' }, 400, requestId);
      }

      const currentResult = await admin
        .from('admin_ip_access_rules')
        .select('id,rule_type,network_cidr,expires_at,revoked_at')
        .eq('id', ruleId)
        .maybeSingle();

      if (currentResult.error) {
        if (isSchemaUnavailable(currentResult.error)) return schemaUnavailableResponse(requestId);
        return jsonResponse({ success: false, error: 'Unable to load the selected rule.' }, 503, requestId);
      }
      if (!currentResult.data) {
        return jsonResponse({ success: false, error: 'The selected rule no longer exists.' }, 404, requestId);
      }

      const current = currentResult.data as any;
      const isActive =
        !current.revoked_at &&
        (!current.expires_at || Date.parse(current.expires_at) > Date.now());

      if (current.rule_type === 'allow' && isActive) {
        const operatorIp = getClientIp(req);
        if (!parseIpAddress(operatorIp) || operatorIp === '0.0.0.0') {
          return jsonResponse({
            success: false,
            error: 'Cannot revoke an allow rule while the trusted operator address is unavailable.',
          }, 409, requestId);
        }

        const remainingResult = await admin
          .from('admin_ip_access_rules')
          .select('id,network_cidr,expires_at,revoked_at')
          .eq('rule_type', 'allow')
          .is('revoked_at', null)
          .neq('id', ruleId);

        if (remainingResult.error) {
          if (isSchemaUnavailable(remainingResult.error)) return schemaUnavailableResponse(requestId);
          return jsonResponse({ success: false, error: 'Unable to verify administrator recovery rules.' }, 503, requestId);
        }

        const recoveryRemains = (remainingResult.data || []).some((rule: any) =>
          (!rule.expires_at || Date.parse(rule.expires_at) > Date.now()) &&
          ipMatchesCidr(operatorIp, String(rule.network_cidr)),
        );

        if (!recoveryRemains) {
          return jsonResponse({
            success: false,
            error: 'This is the last allow rule covering the current administrator connection. Add another recovery allow rule first.',
          }, 409, requestId);
        }
      }

      const { data, error } = await admin.rpc('admin_ip_access_revoke_rule', {
        p_admin_user_id: adminUserId,
        p_rule_id: ruleId,
        p_reason: reason,
      } as any);

      if (error) {
        if (isSchemaUnavailable(error)) return schemaUnavailableResponse(requestId);
        console.error('[Admin IP Access] revoke failed:', error.code || 'unknown');
        return jsonResponse({ success: false, error: 'The rule could not be revoked.' }, 400, requestId);
      }

      await logAdminAction({
        adminUserId,
        action: 'ip_access_rule_revoked',
        reason,
        metadata: {
          ruleId,
          ruleType: current.rule_type,
          networkCidr: String(current.network_cidr),
          mode: 'dry_run',
        },
      });

      return jsonResponse({
        success: true,
        mode: 'dry_run',
        enforcementEnabled: IP_ACCESS_ENFORCEMENT_ENABLED,
        rule: data && typeof data === 'object' ? publicRule(data) : null,
        message: 'Dry-run rule revoked.',
      }, 200, requestId);
    }

    return jsonResponse({
      success: false,
      error: 'Unsupported action. Use create, revoke or evaluate.',
    }, 400, requestId);
  } catch (error: any) {
    const status = Number(error?.statusCode) || 500;
    return jsonResponse({
      success: false,
      error: status === 401 || status === 403
        ? error.message
        : 'Unable to update IP access dry-run controls.',
      mode: 'dry_run',
      enforcementEnabled: false,
    }, status, requestId);
  }
}
