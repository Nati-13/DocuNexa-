import type { NextConfig } from "next";
import path from "path";
import { buildContentSecurityPolicy } from "./src/lib/security/csp";
import { isDocuNexaPublicBetaMode } from "./src/lib/security/deploymentContext";

const isPublicBetaBuild = isDocuNexaPublicBetaMode();

const isStagingBuild = process.env.DOCUNEXA_ACTIVE_ENV === 'staging';

const nextConfig: NextConfig = {
  distDir: isStagingBuild ? '.next-staging' : '.next',
  // Keep Next.js build-time ESLint and TypeScript validation enabled.
  // Do not bypass either check in Preview or Production builds.
  webpack: (config: any, { webpack }: any) => {
    config.resolve.alias.canvas = false;
    config.resolve.alias.encoding = false;
    config.resolve.alias["pdf-lib"] = path.resolve(__dirname, "node_modules/pdf-lib/dist/pdf-lib.esm.js");
    config.resolve.alias["pptxgenjs"] = path.resolve(__dirname, "node_modules/pptxgenjs/dist/pptxgen.es.js");
    config.resolve.fallback = {
      ...config.resolve.fallback,
      fs: false,
      https: false,
      http: false,
      path: false,
      stream: false,
      crypto: false,
      os: false,
    };

    config.plugins.push(
      new webpack.NormalModuleReplacementPlugin(/^node:/, (resource: any) => {
        resource.request = resource.request.replace(/^node:/, "");
      })
    );

    return config;
  },
  turbopack: {
    resolveAlias: {
      canvas: "./empty-module.ts",
      "pdf-lib": "./node_modules/pdf-lib/dist/pdf-lib.esm.js",
      pptxgenjs: "./node_modules/pptxgenjs/dist/pptxgen.es.js",
    },
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=63072000; includeSubDomains; preload',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
          {
            key: 'Content-Security-Policy',
            value: buildContentSecurityPolicy(process.env.NEXT_PUBLIC_SUPABASE_URL),
          },
          ...(isPublicBetaBuild
            ? [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }]
            : []),
        ],
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: '/admin/setup',
        destination: '/admin-setup',
      },
    ];
  },
  async redirects() {
    return [
      {
        source: '/privacy',
        destination: '/privacy-policy',
        permanent: true,
      },
      {
        source: '/terms',
        destination: '/terms-of-service',
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
