# DocuNexa 2.0 — Production Database & AI Support Remediation

**Inspection date:** 2026-11-28  
**Repository:** `Nati-13/DocuNexa-`  
**Production Supabase project:** `sztdcptdaxsqbazfbvhh`  
**Staging Supabase project:** `geohojaknkovgecxgroa`  
**Production domain:** `https://docunexa.pro.et`

## 1. Current Production blockers confirmed from live schema and logs

### Checkout / coupons

Production PostgREST returned `PGRST202` because the deployed checkout route calls `public.create_payment_order_atomic`, but that function is absent from the Production database.

The checkout handler intentionally fails closed when the atomic RPC is unavailable. It returns:

`Payment checkout system is temporarily unavailable during database synchronization. Please try again shortly.`

Production `public.coupons` also lacks `applicable_plan_ids`, while current coupon code selects and validates that field. This causes:

`Could not find the 'applicable_plan_ids' column of 'coupons' in the schema cache`

The Production database also does not yet contain the newer unified support-chat conversation tables or `public.ai_usage_ledger`. Read-only function inspection confirmed that `public.redeem_zero_cost_coupon_atomic` exists only with the legacy signature `(p_user_id uuid, p_coupon_id uuid, p_order_id text)`, while the current application supplies the additional `p_plan_id` argument; 100%-coupon activation can therefore fail even after the coupon column is added. Production does have `public.check_rate_limit(p_key text, p_max_requests integer, p_window_seconds integer)`, so the new hashed-IP daily support limit can use the existing persistent limiter after its code is deployed.

### Migration history drift

- Production records **14** applied migrations.
- Staging records **37** applied migrations, including the two AI ledger privilege/concurrency migrations applied during this remediation.
- The first 14 Production migration version identifiers differ from the current repository migration filenames. The corresponding historical changes must be matched by schema/function evidence and reconciled in migration history before any CLI push. Do not blindly rerun the repository's baseline migrations.
- Production is missing the newer payment/coupon/support/AI/receipt migrations that are present on staging.

### Existing Production data preflight

Read-only checks on 2026-11-28 returned:

| Object | Rows |
|---|---:|
| `auth.users` | 25 |
| `public.profiles` | 25 |
| `public.payment_orders` | 39 |
| `public.coupons` | 5 |
| `public.coupon_redemptions` | 5 |
| `public.support_tickets` | 43 |
| `public.telegram_support_tickets` | 20 |
| `public.telegram_processed_updates` | 105 |
| Supabase Storage buckets / objects | 0 / 0 |

Preflight also found:
- Two duplicate Telegram `update_id` groups: update IDs `123999` (4 rows) and `888123` (3 rows). Rows within each group have the same message hash and customer chat ID. The upcoming unique-idempotency migration explicitly blocks on duplicate IDs. Preserve every support-ticket record when reconciling; do not delete ticket history.
- 13 expired pending payment orders; a follow-up evidence check found **0** with detected, confirmed, transaction, block, deposit, or received-amount evidence. Do not expire or rewrite order rows outside the reviewed migration/transaction.
- Coupon code, coupon/user redemption, and coupon/payment-order duplicate checks returned zero duplicates.

These are point-in-time counts, not a substitute for a backup.

## 2. Backup requirement before Production DDL

The Production Supabase organization is on the Free plan. Supabase's current guidance recommends regular CLI exports for Free projects; automated daily backups are available on Pro, Team, and Enterprise plans.

Before any Production migration:
1. Obtain the Production database connection string from Supabase Dashboard → Connect (use the session pooler by default).
2. Run Supabase CLI `db dump` to export roles, schema, and data into a private folder outside the Git repository.
3. Keep the connection string and SQL dumps off GitHub and out of support/chat logs.
4. Verify the dump files are non-empty and record SHA-256 hashes.
5. Restore the dump into a disposable local Supabase/Postgres environment and verify key row counts before authorizing Production DDL.
6. Keep the backup encrypted and off the project drive.

Reference: https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore

Suggested PowerShell workflow (enter the connection string interactively; do not paste it into a prompt, source file, or Git-tracked file):

```powershell
$backupDir = 'C:\private-backups\docunexa-prod-2026-11-28'
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
Push-Location $backupDir

$secureUrl = Read-Host 'Paste the Supabase Production session-pooler connection string' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureUrl)
$dbUrl = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
try {
  npx supabase db dump --db-url $dbUrl -f roles.sql --role-only
  if ($LASTEXITCODE -ne 0) { throw 'roles dump failed' }

  npx supabase db dump --db-url $dbUrl -f schema.sql
  if ($LASTEXITCODE -ne 0) { throw 'schema dump failed' }

  npx supabase db dump --db-url $dbUrl -f data.sql --use-copy --data-only -x "storage.buckets_vectors" -x "storage.vector_indexes"
  if ($LASTEXITCODE -ne 0) { throw 'data dump failed' }

  Get-Item roles.sql, schema.sql, data.sql | Select-Object Name, Length
  Get-FileHash roles.sql, schema.sql, data.sql -Algorithm SHA256
}
finally {
  $dbUrl = $null
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  Remove-Variable secureUrl, dbUrl, ptr -ErrorAction SilentlyContinue
  Pop-Location
}
```

The backup files contain user/authentication and business data. Do not upload them to GitHub or ChatGPT. Do not use the Production connection string in Vercel Preview.

## 3. Migration rollout requirements after backup verification

1. Compare the 14 Production migration-history entries to the corresponding repository baseline migrations. Use schema and function definitions to confirm exact equivalence.
2. Repair migration history using the Supabase CLI migration-repair workflow only after each mapping is verified. Never reapply the original baseline migrations to an already populated Production database.
3. Reconcile duplicate Telegram `update_id` values without deleting support tickets or messages. Preserve one canonical update id per original webhook event; retain all ticket records and record the reconciliation in the audit trail.
4. Review payment-order expiry and duplicate active-order conditions. Do not change any order with detected payment evidence.
5. Apply the remaining additive migrations in order, one controlled batch at a time, with statement/lock timeouts and post-migration checks.
6. Verify the checkout RPCs, coupon columns, support tables, AI usage ledger, receipt structures, RLS, grants, triggers and indexes.
7. Reload PostgREST schema cache after successful migration.
8. Test checkout order creation and coupon validation on a controlled environment before customer transactions.

Keep receipt issuance, receipt email, and NVIDIA customer traffic disabled during the database rollout.

## 4. AI support and NVIDIA DeepSeek V4.1

### Frontend support widget

The current `main` source already mounts `FloatingSupportButton` in `src/app/layout.tsx`. It renders `SupportChatWidget`, which includes:
- an `AI Guide` label;
- a welcome message and starting questions;
- a chat input and message stream;
- recommended tool links;
- human support handoff;
- Telegram and web-ticket links.

The provided screenshot shows a channel-only panel and does not match this source component. Verify the exact Production deployment commit and clear stale browser/service-worker assets before attributing the screenshot to the current source.

### Why AI replies are unavailable

The endpoint `/api/ai/support-chat` fails closed unless all of these conditions are true:
- `DOCUNEXA_AI_ENABLED=true`
- `DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED=true`
- `DOCUNEXA_KILL_SWITCH_AI` is not `true`
- `DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT` is not `true`

Do not set those flags until a production-permitted model endpoint, pricing, quota/spend limits, database migration, and privacy/retention policy are verified.

### NVIDIA model selection

The NVIDIA adapter previously ignored the configured `NVIDIA_MODEL` and always used its hard-coded Nemotron default. Draft PR #2 makes model selection configurable, validates model IDs, and ensures usage cost is calculated against the chosen model.

NVIDIA's current model page lists:
- NVIDIA Build / API Catalog model ID: `deepseek-ai/deepseek-v4.1-flash`.
- The model page currently marks the Free Endpoint as deprecated and Partner Endpoint as unavailable; downloadable deployment is available.
- The current NIM 2.1.6 experimental SGLang Model-Free NIM recipe uses the served model ID `deepseek-ai/DeepSeek-V4.1-Flash-1017`, container and recipe version `2.1.6-variant-deepseek-v4.1-flash-1017`, with weights supplied separately.

The current NIM support matrix lists high-end multi-GPU configurations (for example, 4 B200/GB200 GPUs or 8 H200 GPUs for the FP8 path). The model-specific deployment documentation describes very large model-weight downloads. This is a separate Linux/Docker GPU inference host, not a Vercel function; it has significant infrastructure and operating costs.

The hosted `integrate.api.nvidia.com` endpoint is governed by NVIDIA API Trial Terms, which limit access to trial/internal evaluation and prohibit production use without a separate applicable subscription. DocuNexa's Production code restriction must remain in place. For production customer traffic, obtain an explicitly production-authorized commercial service arrangement or provision and operate a supported NIM host. Do not point Production at the trial endpoint or enable AI just because an API key exists.

### Persistent AI usage accounting

Production AI now needs a cross-instance database ledger. Process-local memory is not a reliable global daily quota/monthly-spend control across multiple Vercel instances.

Draft PR #3 routes Production reserve/settle/cancel/fallback-cost operations to the atomic PostgreSQL RPCs. It also adds migration `20261128113601_harden_ai_usage_ledger_rpc_execute.sql`, which revokes the four `SECURITY DEFINER` AI ledger RPCs from `PUBLIC`, `anon`, and `authenticated`, and grants execution only to `service_role`.

That privilege migration was applied to staging and verified:
- `anon EXECUTE = false`
- `authenticated EXECUTE = false`
- `service_role EXECUTE = true`

No Production database changes were made.

The support endpoint also enforces two persistent hashed-IP limits: 10 requests per minute and 100 requests per 24 hours. Both rate-limit checks fail closed when the database-backed rate-limit RPC is unavailable. The raw client IP is not stored in the rate-limit key. This daily IP control provides a practical allowance for anonymous visitors, who do not have a `user_id` row for the database AI per-user quota.

## 5. Current owner/release decisions

- Production checkout remains unavailable until the Production migration chain is safely reconciled and applied.
- The website AI support feature remains off until model hosting, quota/spend controls, migrations and privacy terms are approved.
- PR #2 (DeepSeek model selection) and PR #3 (persistent AI usage ledger + privilege hardening) are draft review PRs. They must pass GitHub/Vercel checks and local regression/build validation before merge.
- Do not enable receipts, receipt emails, or NVIDIA Production traffic as part of this database repair.
