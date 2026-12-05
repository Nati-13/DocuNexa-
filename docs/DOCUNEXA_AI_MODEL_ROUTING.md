# DocuNexa AI Model Routing

## Configured model roles

- Default / existing support and structured instruction model: `NVIDIA_MODEL` (defaults to `nvidia/nemotron-3.5-lightning-30b-a3b`).
- Document-oriented free-form AI model: `NVIDIA_DOCUMENT_MODEL` (selected model: `nvidia/nemotron-3-ultra-550b-a55b`).

The gateway selects Nemotron 3 Ultra only when a trusted server-side caller sets one of these allowlisted task values in request metadata: `document_translation`, `document_chat`, `document_summarization`, `document_rewriting`, or `document_assistance`. Support, tool planning, and instruction parsing remain on Nemotron 3.5 unless a trusted server-side caller explicitly selects another model. Explicit model selection is never accepted from an untrusted browser/client parameter.

Nemotron 3.5 retains native JSON response mode for structured instruction parsing. Nemotron 3 Ultra does not support native structured-output mode in the current NVIDIA API reference, so the adapter deliberately omits `response_format` for Ultra. Any Ultra workflow that expects structured data must instruct the model to return JSON, parse the response server-side, and validate it against the application schema before acting on it. Ultra uses `reasoning_effort=medium` by default; trusted callers may request `none` or `high` when the task warrants it. The adapter does not set both `temperature` and `top_p` in the same request.

## Environment variables

- `NVIDIA_API_KEY`: server-only NVIDIA key.
- `NVIDIA_API_BASE_URL`: NVIDIA API Catalog endpoint or an approved commercial endpoint.
- `NVIDIA_MODEL`: existing/default model.
- `NVIDIA_DOCUMENT_MODEL`: document AI model.
- `NVIDIA_PRICE_INPUT_PER_MILLION` / `NVIDIA_PRICE_OUTPUT_PER_MILLION`: default model pricing.
- `NVIDIA_DOCUMENT_PRICE_INPUT_PER_MILLION` / `NVIDIA_DOCUMENT_PRICE_OUTPUT_PER_MILLION`: document model pricing.
- `NVIDIA_ALLOW_PROTOTYPE_ENDPOINT=true`: permits prototype endpoint use only for local or Preview evaluation. It is never sufficient to permit Production.
- `NVIDIA_PROTOTYPE_ZERO_COST=true`: permits zero-price accounting only when the prototype endpoint is explicitly enabled outside Production. Token quotas and monthly spend ceiling remain mandatory.

## Privacy and release gates

The NVIDIA API Catalog prototype is for internal evaluation with synthetic, non-customer content only. The adapter enforces this on every prototype request, for both model roles and every task type: `metadata.dataClassification` must be set to `synthetic` by a trusted server caller. Customer prompts or support text, document text, PDF bytes, and personal data must not be sent to the prototype endpoint. Production always rejects the prototype hostname and requires an approved commercial endpoint, applicable data-processing terms, and documented consent before any customer text is sent externally.

The AI kill switch remains fail-closed. Do not enable AI in a deployed environment until provider access, pricing/accounting, quotas, security review, and data-flow disclosure are approved. Model routing alone does not activate AI or permit sending document contents.

## Translation limitations

Model capability is not proof of translation quality. Evaluate each target language, fonts, directionality, tables, scanned pages, and text-overflow cases with synthetic fixtures. Amharic and Afaan Oromo must be separately benchmarked before being advertised as supported.
