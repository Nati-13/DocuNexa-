import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const instrumentationPath = resolve(process.cwd(), 'src/instrumentation.ts');
const source = readFileSync(instrumentationPath, 'utf8');

assert.match(source, /export const onRequestError: Instrumentation\.onRequestError/);
assert.match(source, /process\.env\.NEXT_RUNTIME !== 'nodejs'/,
  'The database-backed error tracker must run only in the Node.js runtime');
assert.match(source, /await import\('@\/lib\/monitoring\/errorTracker'\)/,
  'The server hook must load the existing Admin error tracker');
assert.match(source, /await recordSystemError\(/,
  'Uncaught server request errors must be persisted');
assert.match(source, /source: 'server'/);
assert.match(source, /severity: 'critical'/);
assert.match(source, /context\.routePath/,
  'Monitoring must use the framework route template rather than a concrete request URL');
assert.match(source, /ALLOWED_ROUTE_TYPES/);
assert.match(source, /ALLOWED_ROUTER_KINDS/);
assert.match(source, /ALLOWED_METHODS/);
assert.doesNotMatch(source, /request\.path|request\.headers|error\.message/,
  'Private request paths, headers, and raw exception text must not be copied to monitoring events');
assert.match(source, /Unable to persist server error event/,
  'The monitoring hook must fail safely without interrupting request error handling');

console.log('PASS: uncaught Node.js Next.js request errors are sent to Admin monitoring with allowlisted, privacy-minimized context.');
