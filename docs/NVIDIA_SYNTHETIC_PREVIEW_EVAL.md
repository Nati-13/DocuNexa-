# Support Assistant Synthetic Preview Evaluation

This is an internal connectivity check for the Support Assistant's NVIDIA API Catalog trial endpoint. It is not the public Support Assistant and is not a document-processing feature.

## Safety boundary

- Route: `POST /api/admin/ai/nvidia-synthetic-eval`.
- Only the DocuNexa Owner may call it. Sub-admin permissions do not grant access.
- It works only on the `release/phase8-integration-preview` Vercel Preview deployment.
- It accepts no request body. The route does not read caller content.
- The outbound prompt is fixed in server code and contains only the marker `DOCUNEXA_NVIDIA_SYNTHETIC_EVAL_OK`.
- It sends no customer messages, documents, personal information, uploaded files, or support transcripts.
- It sends at most one request per 15 minutes per rate-limit key, with a 20-second timeout and a 64-token response cap.
- It uses the pinned model `nvidia/nemotron-3.5-lightning-30b-a3b` and exact NVIDIA API Catalog trial endpoint.
- It is never a fallback for public support or document AI. Production and other Preview branches fail closed.

NVIDIA's API Catalog trial terms restrict this access to trial purposes and do not authorize production customer traffic. See the [NVIDIA API Trial Terms](https://assets.ngc.nvidia.com/products/api-catalog/legal/NVIDIA%20API%20Trial%20Terms%20of%20Service.pdf). A separate approved commercial subscription is required before sending real customer traffic to NVIDIA.

## Release Preview variables

All variables below must be scoped to Preview and the exact Git branch `release/phase8-integration-preview`.

| Variable | Required value |
|---|---|
| `WEBSITE_SUPPORT_API_KEY` | Sensitive server-only NVIDIA API Catalog key |
| `WEBSITE_SUPPORT_API_BASE_URL` | `https://integrate.api.nvidia.com/v1` |
| `WEBSITE_SUPPORT_API_MODEL` | `nvidia/nemotron-3.5-lightning-30b-a3b` |
| `DOCUNEXA_NVIDIA_SYNTHETIC_EVAL_ENABLED` | `true` for a deliberate internal test window |
| `DOCUNEXA_KILL_SWITCH_NVIDIA_SYNTHETIC_EVAL` | `false` during that test window; restore `true` afterward |

The evaluation route is separate from the visitor-facing Support Assistant. Its only outbound payload is the fixed synthetic marker; no visitor prompts, documents, messages, or account data are passed to NVIDIA. Keep the public Support Assistant disabled until a production-authorized NVIDIA service and verified accounting/pricing are available. The document-AI model remains pinned to Nemotron Ultra and is unchanged.

## Result

A successful response reports the provider, model, latency, and token-usage metadata. The API response must contain the synthetic marker and valid token usage. It does not return the raw provider payload or any secret.

The Support Assistant API key is configured as a Sensitive Preview variable. The route uses it only for the fixed synthetic test; Vercel never exposes its value in environment listings. Keep both dedicated feature switches closed until the Owner adds a Preview-only Sensitive NVIDIA key and deliberately opens the internal evaluation window.
