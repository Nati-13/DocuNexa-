import { MetadataRoute } from 'next';
import { isDocuNexaPublicBetaMode } from '@/lib/security/deploymentContext';

export default function robots(): MetadataRoute.Robots {
  if (isDocuNexaPublicBetaMode()) {
    return { rules: [{ userAgent: '*', disallow: '/' }] };
  }

  return {
    rules: [
      {
        // OpenAI uses OAI-SearchBot to discover public pages for ChatGPT Search.
        // Keep public tool and guide content crawlable while protecting private routes.
        userAgent: 'OAI-SearchBot',
        allow: ['/', '/tools/', '/guides/'],
        disallow: ['/account', '/choose-plan', '/login', '/signup', '/api/', '/admin', '/admin/'],
      },
      {
        userAgent: '*',
        allow: ['/', '/tools', '/tools/', '/guides/'],
        disallow: ['/account', '/choose-plan', '/login', '/signup', '/api/', '/admin', '/admin/'],
      },
    ],
    sitemap: 'https://docunexa.pro.et/sitemap.xml',
  };
}
