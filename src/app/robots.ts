import { MetadataRoute } from 'next';
import { isDocuNexaPublicBetaMode } from '@/lib/security/deploymentContext';

export default function robots(): MetadataRoute.Robots {
  if (isDocuNexaPublicBetaMode()) {
    return { rules: [{ userAgent: '*', disallow: '/' }] };
  }

  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/tools', '/tools/'],
        disallow: ['/account', '/choose-plan', '/login', '/signup', '/api/', '/admin', '/admin/'],
      },
    ],
    sitemap: 'https://docunexa.pro.et/sitemap.xml',
  };
}
