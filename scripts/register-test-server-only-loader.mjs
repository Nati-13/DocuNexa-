import { register } from 'node:module';

// The production source keeps Next.js's server-only marker. Plain Node tests
// need a neutral test-only resolution for that marker; server.ts itself still
// enforces the runtime browser guard before exposing privileged credentials.
register(new URL('./server-only-empty-loader.mjs', import.meta.url), import.meta.url);
