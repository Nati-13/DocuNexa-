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

// Multiple reduced-motion blocks exist because the base design system also
// includes a global opt-out. Inspect the final motion-specific block, not the
// first nested rule matched by a non-greedy brace regex.
const reducedMotionStart = css.lastIndexOf('@media (prefers-reduced-motion: reduce)');
assert.ok(reducedMotionStart >= 0, 'Reduced-motion media query must exist');
const reducedMotion = css.slice(reducedMotionStart);
for (const selector of [
  'body::before',
  '.dnx-logo-mark::before',
  'button[class*="bg-brand"]',
  '.dnx-tool-card',
]) {
  assert.ok(reducedMotion.includes(selector), 'Reduced-motion rules must cover ' + selector);
}
assert.match(reducedMotion, /animation:\s*none\s*!important/);
assert.match(logo, /dnx-logo-mark/);
assert.match(home, /dnx-tool-card/);
assert.match(tools, /dnx-tool-card/);

console.log('PASS: ambient layer, logo shader, interaction-triggered CTA sweep, tool-card motion and reduced-motion coverage are present.');
