import assert from 'node:assert/strict';
import robots from '../src/app/robots';
import sitemap from '../src/app/sitemap';

const previousBeta = process.env.DOCUNEXA_PUBLIC_BETA_MODE;
const previousVercelEnv = process.env.VERCEL_ENV;
const previousBranch = process.env.VERCEL_GIT_COMMIT_REF;

try {
  process.env.DOCUNEXA_PUBLIC_BETA_MODE = 'true';
  delete process.env.VERCEL_ENV;
  delete process.env.VERCEL_GIT_COMMIT_REF;
  const betaRobots = robots();
  const betaRules = Array.isArray(betaRobots.rules) ? betaRobots.rules : [betaRobots.rules];
  const betaRule = betaRules.find((rule) => rule.userAgent === '*');
  const betaDisallow = betaRule?.disallow;
  assert.ok(
    betaDisallow === '/' || (Array.isArray(betaDisallow) && betaDisallow.includes('/')),
    'Beta robots.txt must disallow all crawlers regardless of Next.js string/array representation.',
  );
  assert.deepEqual(sitemap(), []);

  process.env.DOCUNEXA_PUBLIC_BETA_MODE = 'false';
  process.env.VERCEL_ENV = 'production';
  process.env.VERCEL_GIT_COMMIT_REF = 'main';
  const productionRobots = robots();
  assert.ok(JSON.stringify(productionRobots.rules).includes('"/tools"'));
  assert.ok(sitemap().length > 0);
} finally {
  if (previousBeta === undefined) delete process.env.DOCUNEXA_PUBLIC_BETA_MODE;
  else process.env.DOCUNEXA_PUBLIC_BETA_MODE = previousBeta;
  if (previousVercelEnv === undefined) delete process.env.VERCEL_ENV;
  else process.env.VERCEL_ENV = previousVercelEnv;
  if (previousBranch === undefined) delete process.env.VERCEL_GIT_COMMIT_REF;
  else process.env.VERCEL_GIT_COMMIT_REF = previousBranch;
}
console.log('PASS: Beta is excluded from indexing while Production robots/sitemap remain intact.');
