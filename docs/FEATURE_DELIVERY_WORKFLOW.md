# DocuNexa Feature Delivery Rule

This is the default delivery contract for every new DocuNexa feature and redesign.

## Iteration budget

Each feature receives:
1. Up to **two implementation iterations**. The first creates the smallest complete feature; the second is used to address implementation gaps without broadening the agreed scope.
2. Up to **two test/fix iterations**. The first verifies the feature against acceptance criteria; the second is the final targeted repair and regression pass.

Do not burn iterations on cosmetic speculation. Record the acceptance criteria before editing. If a hard blocker remains after the allowed attempts, report the exact blocker rather than silently shipping a partial implementation.

## Test gates

For each feature:
- Add or update focused regression tests.
- Run the focused tests, TypeScript, lint, and production build.
- Verify the affected user flow in a preview deployment, including keyboard/accessibility and mobile behavior where relevant.
- Run critical neighboring regressions. Payment/checkout, authentication, and core client-side document processing must remain unchanged unless explicitly in scope.
- Never mark a test as passed unless it was actually executed and returned success.

## Deployment rule

Deploy each feature as soon as its focused tests, project checks, and preview smoke test pass. Keep the feature isolated in a small pull request and release only the tested commit. Do not combine unrelated features merely to save a deployment. If deployment access, project linkage, or credentials prevent release, state the blocker and leave the feature unpromoted; do not claim it is live.

## Cost boundary

The DocuNexa AI support provider must remain **$0**:
- No paid AI API, plan upgrade, prepaid inference credit, or paid fallback.
- Free quotas are hard ceilings; when exhausted, pause AI replies and keep human support available.
- Never enable customer AI traffic on an unverified provider or without the persistent usage ledger, quota enforcement, and kill switches.

## Operational safety

- Do not put secrets in source files, commits, screenshots, or chat.
- Preserve existing document privacy: customer PDFs and document bytes remain in the browser unless a separately reviewed feature explicitly changes that rule.
- Database migrations require an appropriate verified backup and a safe staging rehearsal.
- Keep payment and receipt behavior isolated from visual changes.
- Respect `prefers-reduced-motion` and preserve accessible labels, focus states, and keyboard interaction.

## Completion report

For every feature, report:
- Commit and pull request.
- Focused tests and full project checks that actually passed.
- Preview URL and the result of the real flow test.
- Production deployment status and deployed commit, if available.
- Any incomplete requirement or blocker.
