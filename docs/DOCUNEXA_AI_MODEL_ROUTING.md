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

**Production AI is currently hard-blocked in code.** `isAiEnabled()` returns `false` whenever `VERCEL_ENV=production`, even if `DOCUNEXA_AI_ENABLED=true`. The current `AiUsageLedger` uses in-memory Maps and is process-local; it cannot provide durable, cross-instance token quotas or a reliable platform spend ceiling on serverless infrastructure. Do not remove this hard block until a persistent shared ledger (with atomic reservations, idempotency, settlement, and concurrency tests), commercial provider terms/pricing, privacy/data-processing review, and an explicit release approval are complete.

The NVIDIA API Catalog prototype is for internal evaluation with synthetic, non-customer content only. The adapter enforces this on every prototype request: trusted server metadata must set `dataClassification: 'synthetic'`. Customer prompts or support text, document text, PDF bytes, and personal data must not be sent to the prototype endpoint. Production always rejects the prototype hostname and requires an approved commercial endpoint, applicable data-processing terms, pricing, quotas and documented consent before customer content is sent externally.

The AI kill switch remains fail-closed. Do not enable AI in a deployed environment until provider access, pricing/accounting, quotas, security review and data-flow disclosure are approved. Model routing alone does not activate AI or permit sending document contents.

## Language and quality limitations

Model capability is not proof of translation quality. The published model language list does not include Amharic or Afaan Oromo, so DocuNexa must not advertise either as supported based on the model name alone. Evaluate each target language, fonts, directionality, tables, scanned pages and text-overflow cases with independent synthetic benchmarks before enabling or advertising a translation workflow. Local glossary tools remain distinct from model-powered translation.
