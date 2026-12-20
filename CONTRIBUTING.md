# Contributing to DocuNexa

Thank you for considering a contribution.

## Before you start

- Check existing issues and pull requests for related work.
- For security vulnerabilities, follow SECURITY.md instead of opening a public issue.
- For significant changes, describe the problem and proposed approach before making a large implementation change.

## Development workflow

1. Fork the repository and create a focused branch.
2. Install the project dependencies using npm.
3. Configure only the local services required for your task using .env.example as a template.
4. Use synthetic accounts, credentials, and documents in tests. Never use Production data.
5. Add regression coverage for behavior changes.
6. Run the checks that apply to your changes:

       npm test
       npm run typecheck
       npm run lint
       npm audit --audit-level=moderate

7. Open a pull request with a clear summary, test evidence, known limitations, and any migration or configuration requirements.

## Engineering expectations

- Preserve authorization checks and fail-closed behavior.
- Keep server-only credentials out of browser bundles and source control.
- Do not weaken tests merely to obtain a passing result.
- Keep tool descriptions, SEO metadata, FAQ answers, supported formats, and technical limitations aligned with implemented behavior.
- Do not claim that a tool is fully working, private, unlimited, or AI-powered unless the implementation and tests support that claim.
- Keep migrations, account data, payment processing, and administrative routes isolated from Production during development.
- Respect third-party licenses and update the third-party notices when dependencies or assets change.

## Pull request checklist

- [ ] The change is scoped and explained.
- [ ] Regression tests were added or updated.
- [ ] Relevant tests, typecheck, and lint were run.
- [ ] Dependency/security implications were reviewed.
- [ ] No secrets, personal data, or Production data were committed.
- [ ] Documentation accurately describes behavior and limitations.
