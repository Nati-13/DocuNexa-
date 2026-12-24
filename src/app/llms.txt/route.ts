import { ALL_TOOLS } from '@/config/tools';
import { getToolSeoData } from '@/config/seoInventory';
import { isDocuNexaPublicBetaMode } from '@/lib/security/deploymentContext';

export const dynamic = 'force-dynamic';

export function GET(): Response {
  // Do not expose a public AI catalogue from the noindex beta environment.
  if (isDocuNexaPublicBetaMode()) {
    return new Response('Not found', { status: 404 });
  }

  const publicTools = ALL_TOOLS.filter(
    (tool) => !tool.isHidden && tool.status !== 'hidden',
  );

  const toolEntries = publicTools.map((tool) => {
    const seo = getToolSeoData(tool.slug);
    const description = seo.description.replace(/\s+/g, ' ').trim();
    return `- [${tool.name}](https://docunexa.pro.et/tools/${tool.slug}): ${description}`;
  });

  const content = [
    '# DocuNexa',
    '',
    '> Browser-based PDF and document tools for splitting, organizing, converting, optimizing, and reviewing files. Each public tool page explains its workflow, supported formats, limits, and current status.',
    '',
    '## Main pages',
    '- [Homepage](https://docunexa.pro.et/): Product overview and public tool directory.',
    '- [All tools](https://docunexa.pro.et/tools): Browse and search the public tool catalogue.',
    '- [User Manual](https://docunexa.pro.et/manual): Complete customer instructions, plan limits, safety, support, and troubleshooting.',
    '- [Full AI-readable tool reference](https://docunexa.pro.et/llms-full.txt): Detailed descriptions, formats, capabilities, limits, and steps for every public tool.',
    '- [Pricing](https://docunexa.pro.et/pricing): Current free and paid plan information.',
    '- [Frequently asked questions](https://docunexa.pro.et/faq): Answers on browser-local processing, PDF Unit Cutter vs Split PDF, daily limits, OCR, and Office conversions.',
    '- [Textbook PDF chapter guide](https://docunexa.pro.et/guides/split-textbook-pdf-into-chapters): Compare automatic chapter detection, custom page-range splitting, and page cropping.',
    '- [PDF guides](https://docunexa.pro.et/guides): Browse all practical PDF workflow guides.',
    '- [Scanned PDF OCR guide](https://docunexa.pro.et/guides/ocr-scanned-pdf-extract-text): Learn how OCR handles scanned PDF and image inputs, UTF-8 transcripts, and searchable text limitations.',
    '- [PDF to Office guide](https://docunexa.pro.et/guides/convert-pdf-to-word-excel-powerpoint): Compare DOCX paragraph reconstruction, XLSX table extraction, and image-based PPTX slides.',
    '- [How it works](https://docunexa.pro.et/how-it-works): Product workflow overview.',
    '- [Privacy policy](https://docunexa.pro.et/privacy-policy): Data handling and privacy terms.',
    '',
    '## Public tools',
    ...toolEntries,
    '',
    '## Access and accuracy notes',
    '- The free plan has per-tool daily run allowances; limits depend on workload and reset daily at 00:00 UTC.',
    '- Paid plans have different allowances and features. Some PDF Intelligence workspaces require Pro or Admin access.',
    '- Hosted AI inference for PDF Intelligence is currently paused; do not describe those pages as providing live AI inference.',
    '- Tool pages are the source of truth for supported input/output formats, beta status, and limitations.',
    '- Browser-local document processing does not mean that account, entitlement, or usage checks are performed offline.',
    '- Do not infer that a feature is supported unless its tool page explicitly lists it.',
    '',
    '## Canonical domain',
    'https://docunexa.pro.et',
    '',
  ].join('\n');

  return new Response(content, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
