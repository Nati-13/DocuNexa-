# DocuNexa Website AI Support — Cloudflare Workers AI Setup

## Provider decision

DocuNexa uses Cloudflare Workers AI with the Cloudflare-hosted model
`@cf/zai-org/glm-4.7-flash` for the Website Support Chat only. The upstream
GLM-4.7-Flash model is MIT-licensed. Cloudflare's current model page marks the
hosted model as zero-data-retention and lists it among models available on the
Workers Free plan.

This is a hosted open-weight model, not a model trained by DocuNexa. DocuNexa
keeps its own verified support knowledge base in
`src/lib/knowledge/supportKnowledge.ts`; the model is instructed to answer
from that approved context. Customer PDFs and file bytes must never be included
in prompts.

## Free-plan cost boundary

Cloudflare currently documents a no-charge allocation of 10,000 Neurons per
day. The free Workers plan does not charge for usage above that allocation:
inference requests are rejected when the quota is exhausted. Cloudflare maps
that condition to HTTP 429 / error 3036.

To keep this deployment no-charge:
- Keep the Cloudflare account on the Workers Free plan.
- Do not enable Workers Paid, add prepaid AI Gateway credits, or route to a
  third-party model.
- Treat HTTP 429 / error 3036 as a temporary AI-support outage and preserve human support.
- Never upgrade to Workers Paid and never buy or attach prepaid AI Gateway credits for DocuNexa.
- Keep the account on Workers Free; do not attach a billing method solely to unlock AI models.
- Cloudflare mode does not invoke the secondary provider, even when it is configured. Quota exhaustion cannot trigger paid fallback.
- Review Cloudflare usage, but never authorize spending to restore service.

Workers Paid currently starts at $5/month and bills usage above the free
allocation at the published Neuron rate. Do not upgrade without a separate
cost approval. The application records conservative token-based estimated
provider value in its usage ledger; this is not a Cloudflare invoice.

## Create the server token

1. Sign in to Cloudflare and open **Workers AI**.
2. Choose **Use REST API** / **Create a Workers AI API Token**.
3. Keep the token limited to **Account → Workers AI → Read** permission.
4. Copy the Account ID from the Workers AI REST API setup screen.
5. Store both values only in the Vercel Production environment variables:
   - `CLOUDFLARE_ACCOUNT_ID`
   - `CLOUDFLARE_AI_TOKEN`
6. Never add either value to Git, a browser variable, a public issue, or a chat.

The adapter builds the API URL from a fixed Cloudflare hostname and validates
the Account ID shape. It does not permit a caller-controlled endpoint or model.
The AI Gateway explicitly disables secondary-provider failover whenever the
primary provider is Cloudflare, so a rate-limit/quota error cannot trigger
billing with OpenAI or another configured fallback.

## Deployment order — do not skip

1. Merge and deploy the persistent AI usage-ledger work only after its own
   regression, type, lint, build, migration, and production backup gates pass.
2. Confirm the Production database contains the AI usage-ledger table and the
   four hardened service-role-only ledger RPCs. Production AI must fail closed
   when the persistent ledger is unavailable.
3. Deploy this provider adapter with AI feature flags still disabled.
4. Add the Cloudflare credentials to Vercel Production and set
   `DOCUNEXA_AI_PROVIDER=cloudflare`.
5. Confirm the Production deployment uses the intended commit and that the
   provider can answer a controlled, non-sensitive test prompt.
6. Only after the above, explicitly enable:
   - `DOCUNEXA_AI_ENABLED=true`
   - `DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED=true`
7. Run the live website support-chat smoke test; confirm verified tool links,
   human handoff, rate limits, and a working kill switch.
8. Keep `DOCUNEXA_KILL_SWITCH_AI` and
   `DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT` unset/false during normal operation.
   Set either to `true` to stop AI immediately.

## Privacy and failure behavior

- The existing route rejects document bytes, PDF signatures, base64 documents,
  and document-content metadata before inference.
- Only the bounded support conversation and approved support prompt are sent
  to Cloudflare.
- The API request sets `store: false`; the Cloudflare model catalog currently
  labels this model zero-data-retention.
- Visitors must not share passwords, payment credentials, or private files in
  support chat. Human support is available for account and payment issues.
- The endpoint keeps its existing 10/minute IP rate limit and the persistent
  100/day hashed-IP cap from the ledger remediation.
- Cloudflare quota exhaustion or service unavailability must never bypass
  human support, invoke another paid provider, or disable the PDF tools.
- Strict spending boundary: $0. Keep the Cloudflare account on Workers Free;
  never upgrade, enable prepaid inference credits, or configure a paid fallback.
- No production flags, Vercel variables, payment settings, or database objects
  are changed by this code change.

## Offline verification

Run:

```bash
npm test -- cloudflare-ai-provider
```

The suite uses synthetic credentials and a mocked fetch. It does not call
Cloudflare or require real secrets.
