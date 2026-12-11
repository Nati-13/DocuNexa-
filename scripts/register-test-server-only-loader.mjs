import Module from 'node:module';
import { register } from 'node:module';
import { fileURLToPath } from 'node:url';

// Production code retains Next.js's server-only marker. The isolated offline
// tests need a neutral test-only resolution for both ESM and CommonJS.
// tsx executes several TypeScript suites through CommonJS, so the ESM loader
// hook alone is insufficient. This CJS shim is only loaded in this test child.
const serverOnlyCjsShim = fileURLToPath(
  new URL('./server-only-empty-loader.cjs', import.meta.url)
);
const originalResolveFilename = Module._resolveFilename;

Module._resolveFilename = function resolveFilename(request, parent, isMain, options) {
  if (request === 'server-only') return serverOnlyCjsShim;
  return originalResolveFilename.call(this, request, parent, isMain, options);
};

register(new URL('./server-only-empty-loader.mjs', import.meta.url), import.meta.url);
