# PDF Unit Cutter - training corpus and model-readiness plan

**Status:** corpus bootstrap and detector hardening in progress. No page-boundary ML model has been trained.

## 1. What exists today

The current detector is primarily a deterministic structural detector in `src/lib/detector.ts`. It combines TOC matching, physical headings, printed-to-physical page calibration, and structural fallback patterns.

`src/lib/ai/unitCutterPlanner.ts` is not a model for recognizing unit-opening pages. It parses a user's natural-language instruction (for example, "extract Units 2 and 4") and validates the proposed extraction plan. Its privacy contract explicitly excludes PDF bytes, extracted page text, and page images.

`src/lib/ai/benchmarkValidator.ts` and `test/fixtures/ai/docunexa-task-benchmark-220.json` validate a 220-case instruction/tool/security benchmark. Those 220 cases are not 220 labeled textbooks and must not be represented as training examples for page-boundary detection.

## 2. Current reference corpus inventory

The repository currently has four physically inspected textbook-reference candidates:

| Reference | Physical pages | Units | Status |
|---|---:|---:|---|
| Grade 10 Geography | 214 | 8 | PDF inspected; owner acceptance pending |
| Grade 10 English | 326 | 10 | PDF inspected; owner acceptance pending |
| Grade 11 English | 290 | 10 | PDF inspected; owner acceptance pending |
| Grade 12 Agriculture | 302 | 17 | PDF inspected; owner acceptance pending |

That is **4 independent books and 45 labeled unit ranges**, not 45 independent training books. The expanded Grade 10 metadata file contains 9 additional subject entries whose source PDFs are still marked `awaiting_pdf_upload`; those entries are discovery candidates, not verified labels.

The Grade 12 Agriculture golden-reference fixture is:

- `test/fixtures/reference-corpus/docunexa-grade12-agriculture-reference-corpus.json`
- `test/grade12-agriculture-reference-corpus.test.ts`

It records 1-based physical PDF page indexes, the 9-page front matter, 17 contiguous unit ranges, source file size; a raw digest is computed locally only and is not published. The copyrighted textbook binary and rendered page images are intentionally not committed. The matching regression in `test/pdf-unit-cutter-accuracy.test.ts` uses generated page-layout samples and does not claim the original binary was present in CI.

## 3. Immediate detector improvements

The Grade 12 source revealed a two-column layout: the left column contains the numbered `N.1` section and the right column contains "Learning Outcomes" or "Learning Competencies". PDF text extraction may place both column headings on one line or return the numbered subsection before the learning-outcomes text.

The detector now:
- Recognizes a combined `Contents + Learning Outcomes/Competencies` row.
- Searches for the first `N.1` subsection after the structural banner rather than assuming it follows the learning-outcomes label.
- Prevents a unit-opening page containing the word "Contents" from being classified as a TOC page when it also carries learning-outcomes/competencies evidence.
- Continues to require multiple distinct, increasing physical unit numbers before trusting this structural fallback.

The synthetic regression now checks the same two-column ordering and verifies that TOC pages 5-9 are not confused with the physical unit-opening pages. PR #53's PDF Unit Cutter version is bumped to **2.01.23**.

## 4. Corpus format and privacy

Use a book-level record with:
- Opaque document ID; subject, grade, language, publisher/series, edition and scan type.
- Physical page count and page-index convention.
- Unit starts/ends, titles, appendix/front-matter ranges and ambiguous-boundary flags.
- Source provenance, label reviewer, review date, rights/permission basis and deletion date.
- A keyed HMAC for deduplication. Avoid publishing a plain source-file hash in public logs or datasets when it would make copyrighted-document membership easy to confirm.

**Default retention:** do not retain full textbooks, full-page images, or long OCR text in the training store. Extract page-level structured features locally and keep only the minimum information needed to evaluate the detector: physical page number, text/OCR provenance, OCR confidence, text-density bins, heading/number features, layout coordinates/bins, TOC alignment evidence and reviewed boundary labels.

When a reviewer needs a visual sample, retain only the selected page/crop after rights review and explicit opt-in. Treat page images and OCR text as copyrighted content, not harmless metadata. Use per-document encryption keys, least-privilege access, short-lived signed uploads/downloads, audit logs and an explicit retention/deletion operation. A deletion request must remove original objects and derived samples; record the dataset/model versions that used the document. Deleting training data cannot fully reverse an already trained model, so keep training sets small and versioned until a deletion/retraining policy is in place.

## 5. Proposed >2 GB storage design

Preferred object store: a private Cloudflare R2 Standard bucket dedicated to the training corpus (proposed name: `docunexa-unit-cutter-training`). Do not make it public or attach an `r2.dev` public URL. Keep structured labels and index metadata in Git; place opt-in, encrypted derived samples in R2. Do not use R2 as a place to accumulate source textbooks by default.

**Current account blocker:** the R2 API currently returns error 10042, "Please enable R2 through the Cloudflare Dashboard." No R2 bucket was created and no R2 data was uploaded. Owner-side R2 activation is required before provisioning can be completed.

Cloudflare's published R2 pricing lists 10 GB-month of Standard storage and monthly request allowances in the free tier. This is account-wide usage, not a dedicated 10 GB quota for DocuNexa. New pay-as-you-go subscriptions on or after 2027-01-01 are priced at $0.0185 per additional GB-month beyond included usage; request overages can also be billed. Check the account's actual usage and billing settings before any upload. A 2-3 GB corpus can fit within the 10 GB-month allowance only when combined account usage stays within it.

Initial storage policy after R2 activation:
- Private Standard bucket only.
- Alert/stop ingestion at 3 GB for the first pilot; never silently exceed the agreed cap.
- One encrypted object prefix per document ID; no source PDFs by default.
- 30-day expiry for opt-in visual review samples unless a shorter period is requested.
- Abort incomplete multipart uploads and explicitly delete objects on request.
- Record bytes uploaded/deleted and show current bucket usage in the admin-only dataset dashboard.

## 6. Evaluation before ML

Every evaluation must split by **book family**, not by page. Related editions, translations and volumes must remain in the same partition. Do not use pages from the same textbook in both training and test sets.

Report at least:
- Exact physical-start precision and recall.
- Start recall within +/-1 physical page.
- Unit-count exact-match accuracy by book.
- False extra starts (potential false splits) and missed starts (potential false merges).
- Whole-book exact-boundary rate.
- Invalid ranges, gaps and overlaps (hard-fail).
- Separate performance by searchable/scanned source, language/script, subject and publisher.
- Export integrity: output page count and the first/last physical source page of every generated unit PDF.

No-gap/no-overlap is only a structural validity check; it does not prove the boundaries are correct. Reviewers should label test books without seeing detector suggestions, and a second reviewer should resolve disagreements.

## 7. When to train a learned scorer

Do not fine-tune a vision model on four textbooks. First collect at least 30 diverse, rights-cleared textbooks from multiple publishers and scripts, then freeze a book-family holdout set. The Grade 10/11/12 books already used to shape these rules remain regression references and must not be counted as an untouched final test set.

Start with deterministic rules plus an ordered sequence decoder. If held-out errors show that evidence weighting—not OCR quality or missing features—is the main issue, compare a small interpretable model (logistic regression or gradient-boosted trees) on page features. It must beat the rule baseline on whole books, reduce missed/extra boundaries, and not increase false-split rate. Run the candidate in shadow mode before it can influence real cuts. Keep a manual-review/abstain path for uncertain documents.

## 8. Next steps

1. Finish CI on PR #53 for the two-column detector and Grade 12 reference tests.
2. Run the owner-session upload of the actual 302-page textbook, check all 17 detections, export each unit, and verify the first/last page of every output.
3. Get owner acceptance for the four inspected reference candidates; acquire PDFs and physical-page labels for the nine awaiting-pdf references.
4. Owner enables R2 in the Cloudflare Dashboard. Then inspect account-wide R2 usage and billing before creating the private bucket; keep the pilot cap at 3 GB.
5. Build the page-feature extraction/evaluation pipeline and add rights-cleared textbooks until the held-out-book test is credible.
6. Train a small page-boundary scorer only if the deterministic baseline fails on the held-out set for reasons that a model can solve.

**Do not merge or deploy this candidate solely because the synthetic suite passes. Production stays unchanged until the live upload/export acceptance, independent review and release gates pass.**
