# DocuNexa Tool Versioning Policy

**Initial baseline:** `2.01.01`  
**Coverage:** All 44 registered tools: 41 validated public tools plus three hidden or safety-held tools (Redact PDF, Translate PDF, and English–Amharic Glossary Translator).

## Version format

DocuNexa displays tool versions as `MAJOR.MINOR.PATCH`, with the minor and patch fields padded to two digits (for example, `2.01.01`). This is a product-facing format; it is not the npm package version.

- **PATCH** (for example, `2.01.02`): bug fixes, reliability, performance, accessibility, resource-use, and compatibility improvements that preserve the existing tool workflow.
- **MINOR** (for example, `2.02.00`): additive user-visible capabilities or supported input/output improvements that remain backward-compatible.
- **MAJOR** (for example, `3.00.00`): breaking workflow, format, or behavior changes that require user migration or materially change the tool contract.

## Required release discipline

1. Every registered tool starts at `2.01.01`.
2. A tool version changes only when its implementation change is present, reviewed, and its focused regression tests pass. Do not bump a version merely to make a release look newer.
3. Add a tool's slug and new version to `TOOL_VERSION_OVERRIDES` in `src/config/toolVersions.ts` when that tool receives a substantive improvement.
4. When a shared engine or shared UI change materially affects multiple tools, bump every affected tool individually.
5. Update focused tests and the tool's capability/limitation documentation whenever behavior changes. Do not claim a capability before it is implemented and tested.
6. Keep performance claims measurable: record before/after bundle size, processing duration, peak memory where available, input characteristics, and device/browser context.
7. Keep the tool release version separate from the website/package version and dependency versions.

## Current baseline

All 44 registered tools inherit `2.01.01` from `DEFAULT_TOOL_VERSION`. The public catalogue currently contains 41 validated tools; the three hidden or safety-held tools remain versioned internally but are not discoverable or advertised. Specific tools receive explicit overrides as verified improvements ship.
