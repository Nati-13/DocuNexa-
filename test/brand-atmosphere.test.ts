import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../src/app/globals.css');
const logo = read('../src/components/common/DocuNexaLogo.tsx');
const home = read('../src/app/page.tsx');
const tools = read('../src/app/tools/page.tsx');

assert.match(css, /body::before[\s\S]*?animation:\s*dnx-ambient-drift/);
assert.match(css, /@keyframes dnx-ambient-drift[\s\S]*?translate3d/);
assert.match(css, /dnx-logo-shader/);
assert.match(css, /dnx-logo-mark::before[\s\S]*?will-change:\s*transform/);
assert.match(css, /dnx-action-sweep/);
assert.match(css, /button\[class\*="bg-brand"\]:hover[\s\S]*?animation:\s*dnx-action-sweep/);
assert.match(css, /\.dnx-tool-card:hover/);

// Assert the complete Phase 2 reduced-motion rule directly. The stylesheet
// also has a base opt-out and a later Phase 4 opt-out, so parsing one block
// with a simple brace regex is ambiguous because CSS rules are nested.
assert.match(
  css,
  /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*body::before\s*\{\s*animation:\s*none\s*!important;\s*transform:\s*none\s*!important;\s*will-change:\s*auto;\s*\}\s*\.dnx-logo-mark::before,\s*button\[class\*="bg-brand"\],\s*a\[class\*="bg-brand"\],\s*button\.btn-primary,\s*a\.btn-primary,\s*\.dnx-tool-card\s*\{\s*animation:\s*none\s*!important;\s*transition-duration:\s*\.01ms\s*!important;/,
  'Phase 2 ambient, logo, CTA and card motion must all honor reduced-motion',
);
assert.match(logo, /dnx-logo-mark/);
assert.match(home, /dnx-tool-card/);
assert.match(tools, /dnx-tool-card/);

console.log('PASS: ambient layer, logo shader, interaction-triggered CTA sweep, tool-card motion and reduced-motion coverage are present.');
