import assert from 'node:assert/strict';
import { ALL_TOOLS } from '../src/config/tools';
import { GET as getFullAiReference } from '../src/app/llms-full.txt/route';

const originalEnv = {
  betaMode: process.env.DOCUNEXA_PUBLIC_BETA_MODE,
  vercelEnv: process.env.VERCEL_ENV,
  vercelBranch: process.env.VERCEL_GIT_COMMIT_REF,
};

async function run() {
  let response: Response | undefined;
  try {
    delete process.env.DOCUNEXA_PUBLIC_BETA_MODE;
    delete process.env.VERCEL_ENV;
    delete process.env.VERCEL_GIT_COMMIT_REF;
    response = getFullAiReference();
  } finally {
    if (originalEnv.betaMode === undefined) delete process.env.DOCUNEXA_PUBLIC_BETA_MODE;
    else process.env.DOCUNEXA_PUBLIC_BETA_MODE = originalEnv.betaMode;
    if (originalEnv.vercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = originalEnv.vercelEnv;
    if (originalEnv.vercelBranch === undefined) delete process.env.VERCEL_GIT_COMMIT_REF;
    else process.env.VERCEL_GIT_COMMIT_REF = originalEnv.vercelBranch;
  }

  assert.ok(response, 'Production response should be created');
  assert.equal(response.status, 200, 'Full AI reference must be served in Production mode');
  assert.match(response.headers.get('content-type') || '', /text\/plain/, 'AI reference must be plain text');

  const body = await response.text();
  const publicTools = ALL_TOOLS.filter((tool) => !tool.isHidden && tool.status !== 'hidden');

  for (const tool of publicTools) {
    assert.ok(body.includes(`/tools/${tool.slug}`), `AI reference must include ${tool.slug}`);
  }

  assert.ok(body.includes('### Capabilities'), 'Reference must include tool capabilities');
  assert.ok(body.includes('### Limitations and conditions'), 'Reference must include limitations');
  assert.ok(body.includes('### How to use it'), 'Reference must include answer-ready instructions');
  assert.ok(body.includes('### Related search phrases'), 'Reference must include search-intent language');
  assert.ok(body.includes('Hosted AI inference for PDF Intelligence is currently paused'), 'AI availability must be truthful');
  assert.ok(!body.includes('/tools/redact-pdf'), 'Hidden tools must not be promoted in the public AI reference');
  for (const hiddenSlug of ['translate-pdf', 'ai-pdf-translator']) {
    assert.ok(!body.includes(`/tools/${hiddenSlug}`), hiddenSlug + ' must stay out of the public AI reference');
  }

  const beforeBeta = process.env.DOCUNEXA_PUBLIC_BETA_MODE;
  try {
    process.env.DOCUNEXA_PUBLIC_BETA_MODE = 'true';
    assert.equal(getFullAiReference().status, 404, 'AI reference must stay hidden from noindex Beta Preview');
  } finally {
    if (beforeBeta === undefined) delete process.env.DOCUNEXA_PUBLIC_BETA_MODE;
    else process.env.DOCUNEXA_PUBLIC_BETA_MODE = beforeBeta;
  }

  console.log(`Full AI reference: ${publicTools.length} public tool records, formats, limitations, steps, hidden-tool exclusion, and Beta noindex passed.`);
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
