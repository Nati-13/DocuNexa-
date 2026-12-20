import { MetadataRoute } from 'next';
import { isDocuNexaPublicBetaMode } from '@/lib/security/deploymentContext';

const PRIVATE_PATHS = [
  '/account',
  '/choose-plan',
  '/login',
  '/signup',
  '/api/',
  '/admin',
  '/admin/',
];

const PUBLIC_PATHS = ['/', '/tools', '/tools/', '/guides/'];

const SEARCH_CRAWLERS = [
  'OAI-SearchBot',
  'Googlebot',
  'bingbot',
  'Applebot',
  'PerplexityBot',
  'Claude-SearchBot',
  'MistralAI-Index',
  'meta-webindexer',
];

// Google-Extended is a product-use control token, not a crawler. It can
// permit Gemini/Vertex grounding outside Google Search, so keep it independent
// from Googlebot and the training-only crawler exclusions below.
const GOOGLE_AI_GROUNDING = ['Google-Extended'];

const TRAINING_CRAWLERS = [
  'GPTBot',
  'ClaudeBot',
  'Applebot-Extended',
  'MistralAI-Training',
  'meta-externalagent',
  'Amazonbot',
];

export default function robots(): MetadataRoute.Robots {
  // Preview remains completely noindex. Do not expose Beta URLs to any crawler.
  if (isDocuNexaPublicBetaMode()) {
    return { rules: [{ userAgent: '*', disallow: '/' }] };
  }

  return {
    rules: [
      // Search/index crawlers are explicitly allowed for public product, guide,
      // FAQ, pricing, and trust pages. Private account/admin/API routes stay closed.
      ...SEARCH_CRAWLERS.map((userAgent) => ({
        userAgent,
        allow: PUBLIC_PATHS,
        disallow: PRIVATE_PATHS,
      })),
      // Allow Gemini/Vertex AI product grounding on public content. Google
      // Search and Search AI features have independent controls in Search Console.
      ...GOOGLE_AI_GROUNDING.map((userAgent) => ({
        userAgent,
        allow: PUBLIC_PATHS,
        disallow: PRIVATE_PATHS,
      })),
      // Training-only crawlers are separate from search crawlers. Their access is
      // denied without blocking the independent search/index agents above.
      ...TRAINING_CRAWLERS.map((userAgent) => ({
        userAgent,
        disallow: '/',
      })),
      // Other conventional search engines can crawl public content.
      {
        userAgent: '*',
        allow: '/',
        disallow: PRIVATE_PATHS,
      },
    ],
    sitemap: 'https://docunexa.pro.et/sitemap.xml',
  };
}
