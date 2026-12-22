import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const toolLayout = readFileSync('src/app/tools/[slug]/layout.tsx', 'utf8');
const visibleToolContent = readFileSync('src/components/tools/ToolSeoSection.tsx', 'utf8');

assert.equal(
  (toolLayout.match(/'@type': 'HowTo'/g) || []).length,
  2,
  'Both the public Pro-tool landing and normal tool page must emit HowTo structured data',
);
assert.ok(toolLayout.includes('seo.howToSteps.map'), 'HowTo steps must come from the SEO inventory');
assert.ok(toolLayout.includes('featureList: seo.capabilities'), 'SoftwareApplication featureList must use documented capabilities');
assert.ok(
  visibleToolContent.includes('seo.howToSteps.map') && visibleToolContent.includes('<ol'),
  'Structured HowTo steps must match a visible ordered instruction list',
);
assert.ok(
  visibleToolContent.includes("'@type': 'FAQPage'") && visibleToolContent.includes('seo.limitations.join'),
  'Tool-specific FAQ structured data must disclose real limitations',
);

console.log('Tool-page AEO schema: visible HowTo steps, documented feature lists, and limitation-aware FAQ schema passed.');
