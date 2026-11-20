/**
 * DocuNexa — Telegram AI Assistant Knowledge Base & PDF Specialist Catalog
 * Source of truth: src/config/tools.ts (34 tools across 7 categories)
 */

import { ALL_TOOLS, TOOL_CATEGORIES } from '@/config/tools';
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
 * Dynamically resolves all 34 registered DocuNexa PDF tools using the active site URL
 */
export function getVerifiedPdfTools(siteUrl = getActiveSiteUrl()): PDFToolInfo[] {
  return ALL_TOOLS.filter((t) => !t.isHidden).map((t) => {
    const cat = TOOL_CATEGORIES.find((c) => c.id === t.category);
    return {
      id: t.id,
      name: t.name,
      slug: t.slug,
      category: t.category,
      categoryName: cat?.name || t.category,
      description: t.description,
      url: `${siteUrl}/tools/${t.slug}`,
      clientSide: true,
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
  let output = `🛠️ <b>DocuNexa PDF Tools (34 Utilities Available)</b>\n\n`;

  for (const cat of TOOL_CATEGORIES) {
    const toolsInCat = tools.filter((t) => t.category === cat.id);
    output += `📁 <b>${cat.name}</b> (${toolsInCat.length})\n`;
    for (const tool of toolsInCat) {
      output += `• <a href="${tool.url}">${tool.name}</a> — ${tool.description.slice(0, 60)}...\n`;
    }
    output += `\n`;
  }

  output += `🌐 <i>All operations execute 100% client-side in your browser.</i>\n`;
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

1. <b>Client-Side Document Architecture:</b>
DocuNexa PDF utilities (including PDF Unit Cutter, Merge, Split, Compress, and conversions) execute locally inside your web browser using WebAssembly. Your documents are <b>NOT uploaded</b> to DocuNexa servers for processing.

2. <b>Telegram Customer Support & AI Processing:</b>
When you chat with this Telegram bot (${botHandle}), your text inquiries are processed using <b>DocuNexa's AI support assistant</b> to provide answers, tool guides, and troubleshooting.
• Messages sent to the bot are processed via DocuNexa's AI support assistant.
• Do not send sensitive personal data, passwords, or financial keys in chat.
• Support tickets and contact requests are stored securely in DocuNexa's encrypted database for support staff review.

🛡️ <a href="${siteUrl}/privacy">Read Full Privacy Policy</a> | <a href="${siteUrl}/security">Security Architecture</a>`;
}

export const PRIVACY_DISCLOSURE = getPrivacyDisclosure();

