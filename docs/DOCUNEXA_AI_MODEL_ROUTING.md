# DocuNexa AI Model Configuration

## Single NVIDIA model

All NVIDIA-powered roles use one configured model:

- Model: `nvidia/nemotron-3-ultra-550b-a55b`
- Environment variable: `NVIDIA_MODEL`
- Roles: support conversations, instruction parsing, tool planning, document assistance, summarization, translation and rewriting.

There is no task-to-model split and no per-request model override. The task metadata is retained for policy, audit and reasoning-effort selection only. The existing secondary provider remains available only as the gateway's provider-level transient-error fallback; it is not a second NVIDIA role.

Nemotron 3 Ultra's current NVIDIA chat-completions API exposes `reasoning_effort` values `none`, `medium`, and `high`. DocuNexa defaults to `medium`; trusted server-side callers can choose `none` for straightforward structured extraction or `high` where a complex task justifies its additional latency and token use. The adapter sets `temperature` but does not also set `top_p`.

## Structured outputs

The NVIDIA Ultra chat-completions endpoint is called without native `response_format: json_object`. Instruction parsing and tool planning prompt for a single JSON object, extract a balanced object from the model response, parse it locally, and validate it against the application's strict schema and document/page bounds before any action is taken. A syntactically valid response is not trusted until the schema validator accepts it.

## Environment variables

- `NVIDIA_API_KEY`: server-only NVIDIA key.
- `NVIDIA_API_BASE_URL`: NVIDIA API Catalog endpoint for synthetic Preview evaluation, or an approved commercial endpoint for customer-facing Production use.
- `NVIDIA_MODEL`: the single model identifier; set to `nvidia/nemotron-3-ultra-550b-a55b`.
- `NVIDIA_PRICE_INPUT_PER_MILLION` / `NVIDIA_PRICE_OUTPUT_PER_MILLION`: price per million tokens for this single configured model on a paid endpoint.
- `NVIDIA_ALLOW_PROTOTYPE_ENDPOINT=true`: permits prototype endpoint use only for local or Preview evaluation. It never permits Production.
- `NVIDIA_PROTOTYPE_ZERO_COST=true`: permits zero-price accounting only when the prototype endpoint is explicitly enabled outside Production. Token quotas and the monthly spend ceiling remain mandatory.

The former `NVIDIA_DOCUMENT_MODEL` and `NVIDIA_DOCUMENT_PRICE_*` settings are retired and are not read by the adapter.

## Privacy and release gates

**Deployed Production AI remains hard-blocked in code.** `isAiEnabled()` returns `false` whenever `VERCEL_ENV=production`, even if `DOCUNEXA_AI_ENABLED=true`. Vercel Preview and any local `NODE_ENV=production` server use the persistent Supabase ledger; the existing database environment guard forces local production-mode builds onto the isolated Staging Supabase project and blocks accidental local access to Production. The durable accounting layer is now implemented and deployed to both DocuNexa Production Supabase and the isolated Preview/Staging Supabase project.

The v2 ledger uses PostgreSQL row locks and atomic counters for UTC daily per-actor token quotas and the global monthly spend ceiling. It supports idempotent request reservations, actual-usage settlement, cancellation, fallback-cost increases, and expiry of abandoned reservations after 30 minutes. Anonymous actors use a hashed actor key and are not coerced into `auth.users` UUIDs. The three ledger tables have RLS enabled, no anon/authenticated table grants, and service-role-only RPC execution. The former aggregate-based Phase 2 RPCs are revoked.

Synthetic database verification passed: concurrent reservations for one actor with a one-token daily limit allowed exactly one request; concurrent reservations against a one-mill monthly budget allowed exactly one request; settlement and repeated settlement were idempotent; cancellation and stale-reservation cleanup released counters. Test rows and counters were removed afterward. CI also tests the Vercel runtime path through the Supabase RPC adapter.

**AI is still not approved to run.** No owner-approved values exist for `AI_DAILY_TOKEN_LIMIT_FREE`, `AI_DAILY_TOKEN_LIMIT_STANDARD`, `AI_DAILY_TOKEN_LIMIT_PRO`, `AI_DAILY_TOKEN_LIMIT_LIFETIME`, `AI_DAILY_TOKEN_LIMIT_ADMIN`, or `AI_MONTHLY_SPEND_LIMIT_USD`. Do not invent defaults or enable billing until these values, provider pricing/terms, privacy/data-processing review, and customer-facing data-flow disclosures are approved. The Vercel Preview AI enable flag remains false, the AI kill switch remains true, and no Preview NVIDIA key is configured.

The NVIDIA API Catalog prototype is for internal evaluation with synthetic, non-customer content only. The adapter enforces this on every prototype request: trusted server metadata must set `dataClassification: 'synthetic'`. Customer prompts or support text, document text, PDF bytes, and personal data must not be sent to the prototype endpoint. Production always rejects the prototype hostname and requires an approved commercial endpoint, applicable data-processing terms, pricing, quotas and documented consent before customer content is sent externally.

Model routing alone does not activate AI or permit sending document contents. Do not remove the Production hard block until the owner-approved financial, commercial, privacy, and release gates are complete.

## Language and quality limitations

Model capability is not proof of translation quality. The published model language list does not include Amharic or Afaan Oromo, so DocuNexa must not advertise either as supported based on the model name alone. Evaluate each target language, fonts, directionality, tables, scanned pages and text-overflow cases with independent synthetic benchmarks before enabling or advertising a translation workflow. Local glossary tools remain distinct from model-powered translation.
