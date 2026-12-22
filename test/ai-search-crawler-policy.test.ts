import assert from 'node:assert/strict';
import robots from '../src/app/robots';

const config = robots();
assert.ok(Array.isArray(config.rules), 'Production robots policy must contain explicit crawler groups');

const groups = config.rules as Array<{
  userAgent?: string | string[];
  allow?: string | string[];
  disallow?: string | string[];
}>;

function values(value?: string | string[]): string[] {
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
}

const searchBots = [
  'OAI-SearchBot',
  'Googlebot',
  'bingbot',
  'Applebot',
  'PerplexityBot',
  'Claude-SearchBot',
  'MistralAI-Index',
  'meta-webindexer',
];

for (const bot of searchBots) {
  const group = groups.find((entry) => values(entry.userAgent).includes(bot));
  assert.ok(group, `Missing explicit search-crawler group for ${bot}`);
  assert.ok(values(group.allow).includes('/'), `${bot} must be allowed to crawl public pages`);
  assert.ok(!values(group.disallow).includes('/'), `${bot} must not be globally blocked`);
}

const googleGrounding = groups.find((entry) => values(entry.userAgent).includes('Google-Extended'));
assert.ok(googleGrounding, 'Google-Extended product-use control must be explicit');
assert.ok(values(googleGrounding.allow).includes('/'), 'Google-Extended must be allowed for public Gemini/Vertex grounding');
assert.ok(!values(googleGrounding.disallow).includes('/'), 'Google-Extended must not be globally blocked');

const trainingBots = [
  'GPTBot',
  'ClaudeBot',
  'Applebot-Extended',
  'MistralAI-Training',
  'meta-externalagent',
  'Amazonbot',
];

for (const bot of trainingBots) {
  const group = groups.find((entry) => values(entry.userAgent).includes(bot));
  assert.ok(group, `Missing explicit training-crawler group for ${bot}`);
  assert.ok(values(group.disallow).includes('/'), `${bot} must be denied site-wide`);
}

const wildcard = groups.find((entry) => values(entry.userAgent).includes('*'));
assert.ok(wildcard, 'Conventional search engines must retain the wildcard public-crawl group');
assert.ok(values(wildcard.allow).includes('/'), 'Wildcard group must allow public content');
for (const privatePath of ['/account', '/choose-plan', '/login', '/signup', '/api/', '/admin', '/admin/']) {
  assert.ok(values(wildcard.disallow).includes(privatePath), `Wildcard group must protect ${privatePath}`);
}

console.log('AI/search crawler policy: explicit search access, training-agent exclusion, and private-route protection passed.');
