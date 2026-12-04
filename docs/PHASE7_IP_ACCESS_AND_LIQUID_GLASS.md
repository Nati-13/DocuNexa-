# Phase 7 — IP Access Controls and Liquid Glass

## Safety state

IP rules support IPv4, IPv6 and CIDR. The database mode defaults to `off`; `dry_run` observes public matches using keyed hashes; `enforce` is available only behind a separate operator gate. The migration is not auto-applied by deployment. It was applied manually to the isolated staging database on 2026-12-04 for schema and transaction acceptance; no Production migration or environment change was made.

Enforcement requires all three server-only settings:
- `DOCUNEXA_TRUSTED_PROXY=vercel` only when requests reach Vercel directly.
- `DOCUNEXA_ADMIN_IP_RECOVERY_ALLOWLIST` with one or more exact public host addresses (IPv4 /32 or IPv6 /128), comma-separated.
- `DOCUNEXA_IP_ACCESS_ENFORCEMENT_APPROVED=true` only after staging acceptance and explicit operator approval.

Keep approval `false` until authenticated admin browser acceptance, direct-ingress verification and a two-location recovery drill pass. The isolated staging database remains in `off` mode after rollback-only acceptance tests. Approved enforcement returns HTTP 403 for active deny matches and HTTP 503 if the trusted client source or rule store cannot be verified. Without approval, enforcement is inactive.

## Trusted client address

Vercel documents `x-real-ip` as identical to its rewritten `x-forwarded-for`. Production code accepts it only when direct Vercel ingress is explicitly selected and the runtime also exposes Vercel deployment markers (`VERCEL=1` plus a deployment ID, region or URL). Setting `DOCUNEXA_TRUSTED_PROXY=vercel` on a non-Vercel host is not sufficient. It never trusts caller-supplied `Forwarded`, `X-Forwarded-For`, `CF-Connecting-IP` or similar headers. When a separate proxy sits in front of Vercel, the observed client may be the proxy address; verify the ingress path before activation.

## Administrator recovery

The server-side recovery allowlist is independent of database rules and cannot be disabled in the UI. It accepts exact public host addresses only; broad, malformed and private/reserved entries invalidate the gate. Deny rules cannot overlap these recovery addresses or protected private, loopback, link-local, carrier-grade NAT, multicast and reserved networks.

Login/password recovery, auth callback/logout, health checks, authenticated `/admin/security` and its admin-only IP-access API, and CRON_SECRET-protected cron routes remain reachable. Other admin pages are subject to IP rules. The security page checks the authenticated admin role, and the management API independently calls `requireAdmin()`.

Matching allow rules take precedence over deny rules. Active duplicate network/effect rules are prevented by a unique database index. Expiry is checked before matching. Disable/unban is an audited soft-disable, never a destructive delete.

## Retention and audit

Observation records contain an HMAC client hash, matched rule, surface, day and aggregate counts—not the raw visitor IP. Observations older than 30 days and disabled/expired rules older than 90 days are removed by an authenticated retention cron. Admin changes are written to the existing audit log with actor, action, rule identifier, family/prefix and timestamp. Admin rule and observation tables use RLS and service-role-only policies. Management endpoints require admin authorization and action-specific rate limits. These records are not exposed to public analytics.

## Liquid Glass

Reusable `.admin-glass-surface` and `.admin-glass-nav-link` styles affect only selected admin navigation/header surfaces and the IP access console. They retain navy/cream/coral theme tokens, use subtle 6–10px blur with a solid fallback, respect reduced-transparency and reduced-motion preferences, and retain visible keyboard focus. No large animated blur layer or new UI dependency is added.

## Before enabling enforcement

1. Apply and review the migration in an isolated staging database.
2. Verify direct ingress and the actual `x-real-ip` value on the staging deployment.
3. Configure staging-only recovery host IPs and test both allowlisted and denied sources.
4. Run authenticated desktop/mobile browser acceptance, including temporary expiry, disable/unban, allowlist precedence, API/page parity and recovery paths.
5. Only then set staging approval and database mode to `enforce`. Production needs a separate review and explicit approval.
