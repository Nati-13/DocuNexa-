import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ALL_TOOLS, getPublicTools } from '../src/config/tools';
import {
  DEFAULT_TOOL_VERSION,
  getToolVersion,
  isToolVersion,
  TOOL_VERSION_OVERRIDES,
} from '../src/config/toolVersions';

console.log('--- DOCUNEXA TOOL VERSIONING BASELINE ---');

assert.equal(DEFAULT_TOOL_VERSION, '2.01.01', 'All tools must begin at version 2.01.01');
assert.equal(ALL_TOOLS.length, 44, 'All 44 registered tools, including three hidden or safety-held tools, must be versioned');
assert.equal(getPublicTools().length, 41, 'Only 41 validated public tools may appear in the public registry');

for (const slug of ['translate-pdf', 'ai-pdf-translator']) {
  const tool = ALL_TOOLS.find((item) => item.slug === slug);
  assert.ok(tool, `${slug} must remain registered for controlled internal validation`);
  assert.equal(tool.isHidden, true, `${slug} must remain hidden until its output is validated`);
  assert.equal(tool.status, 'hidden', `${slug} must not be promoted as a public Beta tool`);
  assert.ok(!getPublicTools().some((item) => item.slug === slug), `${slug} must not be counted as a public tool`);
}

for (const tool of ALL_TOOLS) {
  const version = getToolVersion(tool.slug);
  assert.ok(isToolVersion(version), `${tool.slug} must have a display version in MAJOR.MINOR.PATCH form`);
  assert.ok(version.length > 0, `${tool.slug} must not have an empty version`);
}

for (const slug of Object.keys(TOOL_VERSION_OVERRIDES)) {
  assert.ok(ALL_TOOLS.some((tool) => tool.slug === slug), `Version override ${slug} must reference a registered tool`);
  assert.ok(isToolVersion(TOOL_VERSION_OVERRIDES[slug]!), `Version override ${slug} must follow the padded version format`);
}

assert.equal(getToolVersion('pdf-unit-cutter'), '2.01.22');
assert.equal(getToolVersion('excel-to-pdf'), '2.01.02');
assert.equal(getToolVersion('ocr-pdf'), '2.01.02');
assert.equal(getToolVersion('pdf-to-excel'), '2.01.02');
assert.equal(getToolVersion('pdf-to-powerpoint'), '2.01.02');
assert.equal(getToolVersion('pdf-metadata-editor'), '2.01.02');
assert.equal(getToolVersion('merge-pdf'), DEFAULT_TOOL_VERSION);
assert.equal(getToolVersion('not-a-real-tool'), DEFAULT_TOOL_VERSION);

const toolSeoSection = readFileSync('src/components/tools/ToolSeoSection.tsx', 'utf8');
assert.ok(toolSeoSection.includes('getToolVersion(tool.slug)'), 'Every tool SEO/specification page must show its current tool version');

const runner = readFileSync('scripts/run-tests.mjs', 'utf8');
assert.ok(runner.includes("'test/tool-versioning.test.ts'"), 'The tool versioning contract must run in the standard offline suite');

const policy = readFileSync('docs/TOOL-VERSIONING.md', 'utf8');
assert.ok(policy.includes('2.01.01'), 'The version policy must define the initial baseline');
assert.ok(policy.includes('shared engine'), 'The version policy must explain shared-engine version bumps');

console.log(`✓ Tool versioning baseline validated for ${ALL_TOOLS.length} registered tools (${getPublicTools().length} public).`);
