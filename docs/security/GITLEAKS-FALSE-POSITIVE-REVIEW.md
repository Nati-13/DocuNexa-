# Gitleaks false-positive review

**Review date:** 2026-12-20  
**Scanner:** Gitleaks 8.24.3, pinned Gitleaks Action v3.0.0  
**Scope:** 1,453 commits across all fetched Git references in the release-branch workflow run.

The full-history scan reported 14 `generic-api-key` findings. Each finding was reviewed at its historical commit and exact source line. None of the 14 values is an active provider credential or production secret. The entries in the root `.gitleaksignore` are exact Gitleaks fingerprints, not path-wide or rule-wide suppressions.

| Findings | Historical source | Review result |
|---:|---|---|
| 11 | `test/ai-gateway.test.ts` (commits `93d5449347f39cfa0a947ed48178793b87f11ed5` and `f443727786ecd4f8686f85dc6f481d0f4014df70`) | Explicit synthetic provider-key strings used by unit tests for pricing, provider configuration, and trial-endpoint rejection. They are deliberately labelled test/dummy/commercial fixture values and are not live API credentials. |
| 1 | `src/lib/pdfa/srgbIccProfile.ts` (commit `7f8937b3fffb5770d4250006f4b4458bef274429`) | Base64-encoded public sRGB IEC61966-2.1 ICC color profile data. The source identifies it as an authentic reference profile and includes its SHA-256 integrity hash; it is not a credential. |
| 1 | `test/telegram-outbox-maintenance.test.ts` (commit `bb70863c8758853444cc5cb76c3a5a4f148f966a`) | Synthetic test idempotency identifier in a database-maintenance failure test; not an authentication token or Telegram bot credential. |
| 1 | `test/generate-complete-corpus.ts` (commit `4e61e72bc500c1ded571c22e8ee412a70c67baa1`) | Test-only PDF owner-password fixture used to generate an encrypted sample document; not an account or service password. |

## Suppression safeguards

- Only the 14 individually reviewed fingerprints are allowlisted.
- No entire file, directory, or detection rule is excluded.
- New values or changed lines produce new fingerprints and remain subject to scanning.
- The workflow scans the triggering change and separately runs `gitleaks detect --source . --redact --verbose --exit-code=2 --log-opts=--all` over all fetched refs and reachable history.
- The scan must pass after these exact suppressions are applied before the secret-history gate can be marked green.

## Limitations

This review establishes that the 14 reported matches are synthetic test fixtures or public reference data. It does not prove that no credential was ever exposed in another system, deployment log, external backup, or GitHub security alert. Any suspected real credential must be revoked/rotated and investigated even if a repository scanner does not report it.
