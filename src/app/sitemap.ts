import { MetadataRoute } from 'next';
import { ALL_TOOLS } from '@/config/tools';
import { isDocuNexaPublicBetaMode } from '@/lib/security/deploymentContext';

const CANONICAL_BASE = 'https://docunexa.pro.et';

// Stable release timestamp reflecting authentic content updates (Google Search Central best practice)
const RELEASE_DATE = new Date('2026-12-04T00:00:00.000Z');
const HOMEPAGE_LAST_MODIFIED = new Date('2026-12-20T00:00:00.000Z');
const TOOL_CONTENT_LAST_MODIFIED = new Date('2026-12-20T00:00:00.000Z');
const CATALOG_LAST_MODIFIED = new Date('2026-12-30T00:00:00.000Z');
const UNIT_CUTTER_LAST_MODIFIED = new Date('2026-12-30T00:00:00.000Z');
const MANUAL_LAST_MODIFIED = new Date('2026-12-31T00:00:00.000Z');
const TEXTBOOK_GUIDE_LAST_MODIFIED = new Date('2026-12-30T00:00:00.000Z');
const SCANNED_OCR_GUIDE_LAST_MODIFIED = new Date('2026-12-31T00:00:00.000Z');
const FAQ_LAST_MODIFIED = new Date('2026-12-28T00:00:00.000Z');

export default function sitemap(): MetadataRoute.Sitemap {
  if (isDocuNexaPublicBetaMode()) return [];

  const lastModified = RELEASE_DATE;

  const corePages: MetadataRoute.Sitemap = [
    {
      url: CANONICAL_BASE,
      lastModified: HOMEPAGE_LAST_MODIFIED,
      changeFrequency: 'weekly',
      priority: 1.0,
    },
    {
      url: `${CANONICAL_BASE}/tools`,
      lastModified: CATALOG_LAST_MODIFIED,
      changeFrequency: 'weekly',
      priority: 0.9,
    },
    {
      url: `${CANONICAL_BASE}/faq`,
      lastModified: FAQ_LAST_MODIFIED,
      changeFrequency: 'monthly',
      priority: 0.8,
    },
    {
      url: `${CANONICAL_BASE}/manual`,
      lastModified: MANUAL_LAST_MODIFIED,
      changeFrequency: 'monthly',
      priority: 0.75,
    },
    {
      url: `${CANONICAL_BASE}/guides/split-textbook-pdf-into-chapters`,
      lastModified: TEXTBOOK_GUIDE_LAST_MODIFIED,
      changeFrequency: 'monthly',
      priority: 0.85,
    },
    {
      url: `${CANONICAL_BASE}/guides`,
      lastModified: new Date('2026-12-20T00:00:00.000Z'),
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    {
      url: `${CANONICAL_BASE}/guides/ocr-scanned-pdf-extract-text`,
      lastModified: new Date('2026-12-30T00:00:00.000Z'),
      changeFrequency: 'monthly',
      priority: 0.85,
    },
    {
      url: `${CANONICAL_BASE}/guides/convert-pdf-to-word-excel-powerpoint`,
      lastModified: new Date('2026-12-20T00:00:00.000Z'),
      changeFrequency: 'monthly',
      priority: 0.85,
    },
    {
      url: `${CANONICAL_BASE}/guides/unlock-pdf-with-password`,
      lastModified: new Date('2026-12-20T00:00:00.000Z'),
      changeFrequency: 'monthly',
      priority: 0.85,
    },
    {
      url: `${CANONICAL_BASE}/how-it-works`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.8,
    },
    {
      url: `${CANONICAL_BASE}/about`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.7,
    },
    {
      url: `${CANONICAL_BASE}/contact`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.7,
    },
    {
      url: `${CANONICAL_BASE}/support`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.7,
    },
    {
      url: `${CANONICAL_BASE}/pricing`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.8,
    },
  ];

  const legalPages: MetadataRoute.Sitemap = [
    {
      url: `${CANONICAL_BASE}/legal`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.7,
    },
    {
      url: `${CANONICAL_BASE}/terms-of-service`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.6,
    },
    {
      url: `${CANONICAL_BASE}/privacy-policy`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.6,
    },
    {
      url: `${CANONICAL_BASE}/refund-policy`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.6,
    },
    {
      url: `${CANONICAL_BASE}/acceptable-use`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.6,
    },
    {
      url: `${CANONICAL_BASE}/payment-policy`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.6,
    },
    {
      url: `${CANONICAL_BASE}/cookie-policy`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.5,
    },
    {
      url: `${CANONICAL_BASE}/copyright-policy`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.5,
    },
    {
      url: `${CANONICAL_BASE}/security-policy`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.7,
    },
    {
      url: `${CANONICAL_BASE}/accessibility`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.5,
    },
    {
      url: `${CANONICAL_BASE}/subprocessors`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.5,
    },
    {
      url: `${CANONICAL_BASE}/security`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.5,
    },
  ];

  const toolPages: MetadataRoute.Sitemap = ALL_TOOLS.filter((tool) => !tool.isHidden && tool.status !== 'hidden').map((tool) => ({
    url: `${CANONICAL_BASE}/tools/${tool.slug}`,
    lastModified: tool.slug === 'pdf-unit-cutter' ? UNIT_CUTTER_LAST_MODIFIED : TOOL_CONTENT_LAST_MODIFIED,
    changeFrequency: 'weekly',
    priority: tool.slug === 'pdf-unit-cutter' ? 0.95 : 0.8,
  }));

  return [...corePages, ...legalPages, ...toolPages];
}
