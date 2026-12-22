# DocuNexa Website Support Assistant — API-backed Preview

The website Support Assistant uses a server-side OpenAI-compatible chat-completions API. Visitors do not download model weights, install a browser model, or need WebGPU.

## Request flow

1. The browser posts a bounded message to the same-origin `/api/ai/support-chat` endpoint.
2. The server rejects document bytes, base64 payloads, oversized messages, and unsupported document fields.
3. Account/payment/bug reports and unvalidated languages use the deterministic verified guide and human-support handoff without calling an external provider.
4. For eligible English tool-help questions, the server builds a prompt from DocuNexa's published tool catalogue, approved FAQs, and the retrieved deterministic answer. The model may only rewrite that verified answer.
5. Model output is validated and recommended tool slugs are restricted to the published catalogue.
6. API credentials remain in server environment variables and are never returned to the browser.

## Preview configuration

After choosing an API provider and reviewing its terms, configure these in the release Preview environment:

- `DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED=true`
- `WEBSITE_SUPPORT_API_KEY` — server-only secret; never prefix it with `NEXT_PUBLIC_`.
- `WEBSITE_SUPPORT_API_BASE_URL` — HTTPS base URL for an OpenAI-compatible API.
- `WEBSITE_SUPPORT_API_MODEL` — exact model identifier supported by the provider.
- `WEBSITE_SUPPORT_API_PRICE_INPUT_PER_MILLION` and `WEBSITE_SUPPORT_API_PRICE_OUTPUT_PER_MILLION` — positive USD prices per million tokens for that model.

The existing `AI_FALLBACK_*` configuration is accepted as an alias. The API key, endpoint, model, and both token prices must be present. Existing daily token quota settings (`AI_DAILY_TOKEN_LIMIT_*`) and the platform monthly spend ceiling (`AI_MONTHLY_SPEND_LIMIT_USD`) are mandatory; Preview uses the persistent Supabase usage ledger for reservation and settlement.

The global `DOCUNEXA_AI_ENABLED` flag and `DOCUNEXA_KILL_SWITCH_AI` remain dedicated to the global document/planning AI gateway and can stay disabled. The website Support Assistant is isolated behind `DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED` and is stopped by `DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT=true`. Website AI support is hard-blocked in Vercel Production regardless of flags.

## Validation requirements

- Keep provider credentials server-only.
- Verify the provider's OpenAI-compatible chat-completions response and usage metadata.
- Verify daily quota reservation, usage settlement, cancellation on provider failure, and the monthly spend ceiling.
- Verify API failures and rejected model output fall back to the deterministic verified guide.
- Never send private documents, passwords, payment details, or verification codes to support chat.
- Do not enable document/planning AI or deploy this feature to Production as part of this change.
