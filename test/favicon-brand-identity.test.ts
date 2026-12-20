import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(path, 'utf8');
const pngSize = (path: string) => {
  const bytes = readFileSync(path);
  assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${path} must be a PNG`);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
};

const layout = read('src/app/layout.tsx');
const manifest = JSON.parse(read('public/manifest.json'));
const businessLogo = read('public/images/docunexa-business-logo.svg');

assert.match(
  layout,
  /url: '\/images\/docunexa-brandmark\.png', sizes: '512x512', type: 'image\/png'/,
  'Homepage must advertise the square 512x512 brand artwork as a search/browser icon',
);
assert.match(
  layout,
  /url: '\/favicon\.ico'/,
  'Homepage must retain a root favicon.ico for traditional crawler/browser discovery',
);
assert.match(
  layout,
  /https:\/\/docunexa\.pro\.et\/images\/docunexa-business-logo\.svg/,
  'Organization JSON-LD must use the square high-resolution business logo',
);

const brand = pngSize('public/images/docunexa-brandmark.png');
assert.deepEqual(brand, { width: 512, height: 512 }, 'Brandmark PNG must remain square and 512px');
assert.deepEqual(pngSize('public/favicon-48x48.png'), { width: 48, height: 48 }, 'Search favicon must include the recommended 48px square');
assert.deepEqual(pngSize('public/favicon-96x96.png'), { width: 96, height: 96 }, 'Search favicon must include a larger 96px square');
const appleIcon = pngSize('public/apple-icon.png');
assert.deepEqual(appleIcon, { width: 180, height: 180 }, 'Existing Apple touch icon must remain square and 180px');

const manifestIcons = manifest.icons as Array<{ src: string; sizes: string; type: string }>;
assert.ok(
  manifestIcons.some((icon) => icon.src === '/favicon-48x48.png' && icon.sizes === '48x48'),
  'PWA manifest must expose the 48px search favicon',
);
assert.ok(
  manifestIcons.some((icon) => icon.src === '/favicon-96x96.png' && icon.sizes === '96x96'),
  'PWA manifest must expose the 96px search favicon',
);
assert.ok(
  manifestIcons.some((icon) => icon.src === '/images/docunexa-brandmark.png' && icon.sizes === '512x512'),
  'PWA manifest must reuse the square DocuNexa logo',
);

assert.match(businessLogo, /<svg[^>]*width="1024"[^>]*height="1024"/);
assert.match(businessLogo, /viewBox="0 0 32 32"/);
assert.ok(!/<(script|style|image|foreignObject|use)\b/i.test(businessLogo), 'Business SVG must remain self-contained and script-free');

console.log('Brand identity regression: homepage favicon, PWA icon, 512px PNG, Apple touch icon, and 1024px vector Organization logo passed.');
