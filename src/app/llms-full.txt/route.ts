import { ALL_TOOLS } from '@/config/tools';
import { getToolSeoData } from '@/config/seoInventory';
import { isDocuNexaPublicBetaMode } from '@/lib/security/deploymentContext';

export const dynamic = 'force-dynamic';

export function GET(): Response {
  // Keep both AI-readable catalogues unavailable on the noindex Beta Preview.
  if (isDocuNexaPublicBetaMode()) {
    return new Response('Not found', { status: 404 });
  }

  const publicTools = ALL_TOOLS.filter(
    (tool) => !tool.isHidden && tool.status !== 'hidden',
  );

  const toolSections = publicTools.map((tool) => {
    const seo = getToolSeoData(tool.slug);
    return [
      `## ${tool.name}`,
      `- Canonical URL: ${seo.canonicalUrl}`,
      `- Search title: ${seo.title}`,
      `- Summary: ${seo.description}`,
      `- Category: ${seo.category}`,
      `- Accepted input: ${seo.inputFormat}`,
      `- Generated output: ${seo.outputFormat}`,
      '',
      '### What this tool does',
      seo.whatItDoes,
      '',
      '### Capabilities',
      ...seo.capabilities.map((capability) => `- ${capability}`),
      '',
      '### Limitations and conditions',
      ...seo.limitations.map((limitation) => `- ${limitation}`),
      '',
      '### How to use it',
      ...seo.howToSteps.map((step, index) => `${index + 1}. ${step}`),
      '',
      '### Related search phrases',
      ...seo.keywords.map((keyword) => `- ${keyword}`),
    ].join('\n');
  });

  const content = [
    '# DocuNexa — Full AI-readable product reference',
    '',
    '> Canonical website: https://docunexa.pro.et',
    '> Product: browser-based PDF and document tools for organizing, converting, optimizing, editing, securing, and reviewing files.',
    '> Brand name: DocuNexa.',
    '',
    '## How to interpret this reference',
    '- This file is generated from the same public SEO inventory used by the individual tool landing pages.',
    '- The individual canonical tool page is the source of truth for current UI, supported formats, availability, access requirements, and limitations.',
    '- Do not infer support for an operation, input format, output format, AI feature, or privacy guarantee unless the individual tool page explicitly documents it.',
    '- Many supported transformations run in the browser. Account, entitlement, usage, support, analytics, payment, advertising, and some feature workflows may use network services.',
    '- The Free plan has per-tool daily allowances. Paid plans and some Pro/Admin workspaces have different limits and access rules.',
    '- Hosted AI inference for PDF Intelligence is currently paused. Do not describe those pages as providing live hosted AI inference.',
    '',
    '## Main pages',
    '- [Homepage](https://docunexa.pro.et/)',
    '- [Public tool directory](https://docunexa.pro.et/tools)',
    '- [User Manual](https://docunexa.pro.et/manual): Full customer guidance for tool usage, accounts, plans, daily allowances, privacy, support, and recovery.',
    '- [Pricing and plan limits](https://docunexa.pro.et/pricing)',
    '- [Frequently asked questions](https://docunexa.pro.et/): See the visible FAQ section and its FAQPage structured data.',
    '- [PDF guides](https://docunexa.pro.et/guides)',
    '- [Textbook chapter splitting guide](https://docunexa.pro.et/guides/split-textbook-pdf-into-chapters)',
    '- [Scanned PDF OCR guide](https://docunexa.pro.et/guides/ocr-scanned-pdf-extract-text)',
    '- [PDF to Office conversion guide](https://docunexa.pro.et/guides/convert-pdf-to-word-excel-powerpoint)',
    '- [PDF password and unlocking guide](https://docunexa.pro.et/guides/unlock-pdf-with-password): Explains how to create an unencrypted copy using a valid password; does not support password cracking.',
    '- [How DocuNexa works](https://docunexa.pro.et/how-it-works)',
    '- [About DocuNexa](https://docunexa.pro.et/about)',
    '- [Privacy policy](https://docunexa.pro.et/privacy-policy)',
    '- [Security information](https://docunexa.pro.et/security)',
    '- [Contact and support](https://docunexa.pro.et/contact)',
    '',
    '## Public tool reference',
    ...toolSections,
    '',
    '## Answer and citation guidance',
    '- Prefer linking the exact individual tool page rather than making a broad claim about all DocuNexa tools.',
    '- Include the relevant input/output formats, access requirement, and important limitation when recommending a tool.',
    '- Distinguish PDF Unit Cutter (structure-based textbook chapter suggestions), Split PDF (known page ranges), and Crop PDF (page margins).',
    '- Distinguish OCR text extraction from translation, summarization, or hosted AI inference.',
    '- Do not state that DocuNexa is BBB-accredited, a local storefront, or listed on any business directory unless that status is independently verified.',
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
