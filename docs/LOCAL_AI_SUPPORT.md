# DocuNexa local support AI

## Runtime and model

The website support assistant uses the open-source MLC WebLLM runtime from https://github.com/mlc-ai/web-llm, pinned to version 0.2.89 and licensed under Apache-2.0. It executes inference inside a dedicated browser worker using WebGPU; there is no hosted inference endpoint, provider API key, or server-side prompt transmission.

The selected prebuilt model is Qwen2.5-0.5B-Instruct-q4f16_1-MLC. The model files are available from https://huggingface.co/mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC. The WebLLM model catalog marks this variant as low-resource and lists approximately 945 MB required VRAM. The first use downloads model artifacts (approximately 290 MB); WebLLM caches these files in the browser for later use. The Preview CSP permits the documented Hugging Face download hosts and raw.githubusercontent.com only when the Preview-only feature flag is set, and adds the WebAssembly evaluation source required by the runtime.

## User experience and safety

- The model is loaded only after a visitor submits a support question.
- The inquiry and chat history are passed directly to the local browser engine. The support widget no longer posts visitor prompts to the server support-AI endpoint.
- Generation is limited to 256 new tokens. The existing 500-character input bound remains.
- The deterministic DocuNexa knowledge-base answer is supplied as the only answer source. The model is instructed to rewrite only that approved content.
- Model output is checked for prompt leakage and disallowed pricing claims. Recommended tools are resolved against the published tool catalog; arbitrary model-created URLs are never used.
- Account, billing, password, support-ticket, and unverified questions use the verified guide and human handoff instead of local model generation.
- English is the only enabled model language until Amharic, Afaan Oromoo, and Tigrinya output passes language-specific validation.
- When WebGPU is missing or model loading/inference fails, the widget falls back to the deterministic verified guide and human support handoff.

## Deployment boundary

This local model path is enabled only when NEXT_PUBLIC_DOCUNEXA_LOCAL_SUPPORT_AI_ENABLED=true. Set that public feature flag on the release Preview branch only; do not add it to Production. Without the flag, the widget stays on the deterministic verified guide. Production therefore remains disabled by default until real-device quality, accessibility, privacy, and release checks are completed. This change affects the website support widget only. Other server-side AI routes remain behind the existing kill switch and persistent usage controls. No Production environment variables, secrets, or database settings are changed.

## References

- WebLLM runtime and license: https://github.com/mlc-ai/web-llm
- WebLLM WebGPU setup: https://webllm.mlc.ai/docs/user/get_started.html
- Qwen2.5 MLC model files: https://huggingface.co/mlc-ai/Qwen2.5-0.5B-Instruct-q4f16_1-MLC
- Official WebLLM prebuilt model catalog: https://github.com/mlc-ai/web-llm/blob/main/src/config.ts
