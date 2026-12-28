# DocuNexa

**Browser-based PDF and document tools for students, educators, researchers, and professionals.**

DocuNexa is an actively maintained web application for working with PDF and Office documents. The current release candidate contains **41 validated public tool pages across seven categories**. Capabilities, access requirements, supported formats, and limitations are documented on each tool page.

- Website: https://docunexa.pro.et/
- Public tool directory: https://docunexa.pro.et/tools
- Practical guides: https://docunexa.pro.et/guides
- Support and security contact: https://docunexa.pro.et/contact

> **Project status:** active development. Some tools are marked Beta or have limited capabilities. A public repository does not mean every feature is production-ready. The release candidate remains subject to regression, security, and authenticated Preview acceptance.

## What DocuNexa provides

The public catalogue includes workflows for:

- **Organizing PDFs:** split, merge, extract, remove, reorder, rotate, and divide long textbooks into chapters or units.
- **Optimizing PDFs:** compression, OCR, diagnostics, and supported repair operations.
- **Converting documents:** PDF and image conversion to and from common Office and web formats.
- **Editing PDFs:** page numbers, watermarks, cropping, annotations, and forms.
- **PDF security:** password protection, unlocking, visual signatures, redaction, and comparison.
- **Document intelligence:** local heuristic summaries and limited glossary-based text assistance, with gated or paused capabilities clearly identified.

The online tool directory is the current source of truth for the published tool list. Hidden legacy routes are not part of the public catalogue.

## Important capability and access notes

- DocuNexa has a **free, ad-supported tier** with a separate daily run allowance for each tool. Allowances vary by workload and reset daily at 00:00 UTC.
- Paid plans provide different allowances and features. Some PDF Intelligence workspaces require Pro or Admin access.
- Some tools are Beta. Check the individual tool page for supported file types, page limits, and known constraints before relying on an output.
- OCR PDF accepts PDF, JPG, PNG, and WebP inputs and produces an OCR PDF plus a UTF-8 transcript. Amharic/Ethiopic characters may be preserved in the transcript without being fully searchable in the generated PDF.
- PDF to PowerPoint produces image-based slides; slide artwork is not reconstructed as separately editable PowerPoint objects.
- PDF to Word and PDF to Excel extract selectable text and layout information. Scanned image-only documents generally need OCR first.
- Two English–Amharic glossary-based translation routes remain hidden from the public catalogue while their output is validated. They perform limited terminology substitution, not full-sentence translation; Amharic OCR remains a separate supported workflow.
- Hosted AI inference for PDF Intelligence is currently paused. Do not assume that a page labelled Intelligence provides live hosted AI inference.

## Privacy and processing model

Many document transformations run in the browser so the selected file does not need to be uploaded for that processing operation. However, **not every part of the application is offline or network-free**:

- Sign-in, account, entitlement, and daily-usage checks use network services.
- Some optional support or account workflows may communicate with configured services.
- Browser tools may download public code or language assets on first use.
- A browser-local document operation does not mean that the entire application is independent of its backend.

Read the Privacy Policy (https://docunexa.pro.et/privacy-policy), Security Policy (https://docunexa.pro.et/security-policy), and Subprocessors (https://docunexa.pro.et/subprocessors) pages for the current service disclosures.

## Development setup

### Requirements

- Node.js version supported by the current Next.js 15 project.
- npm.
- A modern browser for browser-based PDF workflows.

### Install

    git clone https://github.com/Nati-13/DocuNexa-.git
    cd DocuNexa-
    npm install

Copy .env.example to the appropriate local environment file and configure only the services needed for the task. Use synthetic credentials for tests. **Never put production keys, service-role credentials, payment secrets, or real customer data in a local fixture or commit.**

Start the local development workflow:

    npm run dev

### Validation commands

    npm test
    npm run typecheck
    npm run lint
    npm run build
    npm audit --audit-level=moderate

Some tests use isolated fixtures and the repository's offline test harness. Read the test output and environment requirements before running tests that interact with external services. Do not point local or Preview tests at Production databases or accounts.

## Contributing

Contributions are welcome. Before opening a pull request:

1. Read the current tool documentation and identify the exact workflow being changed.
2. Keep claims, supported formats, limits, and privacy disclosures consistent with the implementation.
3. Add or update regression tests for the changed behavior.
4. Run the relevant tests, typecheck, lint, and dependency audit.
5. Never include API keys, environment files, private customer documents, production data, or real credentials.
6. Describe what you tested and list any checks that remain blocked or unverified.

See CONTRIBUTING.md for the contribution workflow and SECURITY.md for vulnerability reporting.

## Project policies

- Terms of Service: https://docunexa.pro.et/terms-of-service
- Privacy Policy: https://docunexa.pro.et/privacy-policy
- Security Policy: https://docunexa.pro.et/security-policy
- Refund Policy: https://docunexa.pro.et/refund-policy
- Payment Policy: https://docunexa.pro.et/payment-policy
- Third-party notices: docs/THIRD_PARTY_NOTICES.md

## License

DocuNexa's original code is licensed under the MIT License; see LICENSE. Third-party dependencies and assets remain subject to their own licenses and notices.
