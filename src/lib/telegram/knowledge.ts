/**
 * DocuNexa — Telegram AI Assistant Knowledge Base & PDF Specialist Catalog
 * Source of truth: the public, non-hidden catalogue in src/config/tools.ts
 */

import { getPublicTools, TOOL_CATEGORIES } from '@/config/tools';
import { getActiveSiteUrl, getActiveTelegramBotHandle } from './constants';

export const SITE_URL = getActiveSiteUrl();
export const BOT_HANDLE = getActiveTelegramBotHandle();
export const OFFICIAL_SUPPORT_EMAIL = 'support@docunexa.pro.et';

export interface PDFToolInfo {
  id: string;
  name: string;
  slug: string;
  category: string;
  categoryName: string;
  description: string;
  url: string;
  clientSide: boolean;
  supportedInputTypes: string[];
  keywords: string[];
}

/**
 * Dynamically resolves the currently published DocuNexa tools using the active site URL
 */
export function getVerifiedPdfTools(siteUrl = getActiveSiteUrl()): PDFToolInfo[] {
  return getPublicTools().map((t) => {
    const cat = TOOL_CATEGORIES.find((c) => c.id === t.category);
    return {
      id: t.id,
      name: t.name,
      slug: t.slug,
      category: t.category,
      categoryName: cat?.name || t.category,
      description: t.description,
      url: `${siteUrl}/tools/${t.slug}`,
      clientSide: t.clientSide === true,
      supportedInputTypes: t.supportedInputTypes,
      keywords: t.keywords,
    };
  });
}

export const VERIFIED_PDF_TOOLS: PDFToolInfo[] = getVerifiedPdfTools();

/**
 * Flagship Tool: PDF Unit Cutter Specialist Deep Knowledge for the active environment
 */
export function getPdfUnitCutterKnowledge(siteUrl = getActiveSiteUrl()) {
  return {
    name: 'PDF Unit Cutter',
    slug: 'pdf-unit-cutter',
    url: `${siteUrl}/tools/pdf-unit-cutter`,
    tagline: 'Automated textbook syllabus splitting with TOC and chapter recognition',
    keyCapabilities: [
      'Automatically parses and scans textbook Table of Contents (TOC)',
      'Calibrates printed page numbering (e.g. Page 1 of Chapter 1) to physical PDF page index (e.g. Page 14 after front matter)',
      'Extracts individual syllabus units or chapters into clean standalone PDF slices',
      'Supports custom multi-range inputs (e.g., "1-15, 22, 30-45")',
      'Performs all slicing directly in user browser using WebAssembly and PDF.js',
      'Preserves original vector quality, embedded images, and clickable bookmarks',
    ],
    commonTroubleshooting: [
      {
        issue: 'Scanned / Image-Only PDF without OCR',
        symptom: 'Auto-detection finds 0 units or fails to read chapter headings.',
        solution: `The textbook is an image-only scan without an embedded text layer. Run it first through DocuNexa OCR PDF (${siteUrl}/tools/ocr-pdf) to create a searchable text layer, or enter page ranges manually.`,
      },
      {
        issue: 'Page Number Offset Mismatch',
        symptom: 'Extracted slice starts a few pages before or after the desired chapter.',
        solution: 'Textbook front matter (preface, Roman numeral pages i-xii) creates an offset between printed page numbers and PDF page numbers. Use the Unit Cutter Calibration slider or enter the actual physical PDF page numbers.',
      },
      {
        issue: 'Invalid Page Range Format',
        symptom: 'Download button is disabled or highlights an error in the range input.',
        solution: 'Use comma-separated ranges or single pages. Correct examples: "1-12, 15, 20-35". Ensure end page is greater than start page and within total document page count.',
      },
      {
        issue: 'Large Textbook Browser Memory Limit',
        symptom: 'Browser tab slows down or crashes on 600+ page textbooks.',
        solution: 'For very large textbooks, extract units in batches of 2-3 units at a time, or close unused browser tabs to free up WebAssembly memory.',
      },
      {
        issue: 'Password-Protected PDF',
        symptom: 'File fails to open or prompts for password.',
        solution: `Unlock the file first using DocuNexa Unlock PDF (${siteUrl}/tools/unlock-pdf) before running Unit Cutter.`,
      },
    ],
  };
}

export const PDF_UNIT_CUTTER_KNOWLEDGE = getPdfUnitCutterKnowledge();

/**
 * Search the verified tools catalog by keyword or slug
 */
export function findTool(query: string, siteUrl = getActiveSiteUrl()): PDFToolInfo | undefined {
  const q = query.toLowerCase().trim();
  if (!q) return undefined;

  const tools = getVerifiedPdfTools(siteUrl);

  const bySlug = tools.find((t) => t.slug === q || t.id === q);
  if (bySlug) return bySlug;

  const byName = tools.find((t) => t.name.toLowerCase() === q);
  if (byName) return byName;

  const byKeyword = tools.find((t) =>
    t.keywords.some((k) => k.toLowerCase() === q || q.includes(k.toLowerCase()))
  );
  if (byKeyword) return byKeyword;

  return tools.find((t) => t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q));
}

/**
 * Formats full tool catalog by category for Telegram messages
 */
export function formatToolsList(siteUrl = getActiveSiteUrl()): string {
  const tools = getVerifiedPdfTools(siteUrl);
  let output = `🛠️ <b>DocuNexa PDF Tools (${tools.length} public utilities)</b>\n\n`;

  for (const cat of TOOL_CATEGORIES) {
    const toolsInCat = tools.filter((t) => t.category === cat.id);
    output += `📁 <b>${cat.name}</b> (${toolsInCat.length})\n`;
    for (const tool of toolsInCat) {
      output += `• <a href="${tool.url}">${tool.name}</a> — ${tool.description.slice(0, 60)}...\n`;
    }
    output += `\n`;
  }

  output += `🌐 <i>Many document transformations run in your browser. Account, access, usage, and optional support/AI services use network connections.</i>\n`;
  output += `🔗 <a href="${siteUrl}/tools">Browse All Tools on Website</a>`;
  return output;
}

/**
 * Privacy notice explanation formatted with active bot handle and website URL
 */
export function getPrivacyDisclosure(
  siteUrl = getActiveSiteUrl(),
  botHandle = getActiveTelegramBotHandle()
): string {
  return `🔒 <b>DocuNexa Privacy & AI Processing Notice</b>

1. <b>Browser-Local Document Processing:</b>
Many supported PDF transformations run in your browser. Account sign-in, access checks, daily-usage accounting, support, and optional AI services use network connections. Check each tool page for its processing mode and limits.

2. <b>Telegram Support & Optional AI:</b>
When you contact this Telegram bot (${botHandle}), Telegram processes the message and DocuNexa may record support-ticket details for human support follow-up.
• Optional Telegram AI is disabled by default and depends on separate feature flags. AI is hard-disabled in Vercel Production.
• The NVIDIA API Catalog trial endpoint accepts synthetic evaluation content only and rejects real customer chat messages and personal data. Real customer text must not be sent to that trial endpoint.
• A separately approved commercial AI endpoint could receive Telegram chat text and recent bot conversation context only if the optional AI feature is explicitly enabled outside Production.
• Do not send passwords, payment credentials, private keys, seed phrases, or confidential document content in chat.

🛡️ <a href='${siteUrl}/privacy-policy'>Read Full Privacy Policy</a> | <a href='${siteUrl}/security'>Security Architecture</a>`;
}

export const PRIVACY_DISCLOSURE = getPrivacyDisclosure();

