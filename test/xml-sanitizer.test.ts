import assert from 'node:assert/strict';
import { sanitizeXml10Text } from '../src/lib/xmlSanitizer';

// 1. Exact failing character U+001F
assert.equal(sanitizeXml10Text('Hello\u001FWorld'), 'HelloWorld');

// 2. Null and other invalid C0 control characters
assert.equal(sanitizeXml10Text('A\u0000B\u0001C\u0008D\u000BE\u000CF\u000EG\u001EH'), 'ABCDEFGH');

// 3. Invalid unpaired surrogates and U+FFFE / U+FFFF
assert.equal(sanitizeXml10Text('X\uD800Y\uDC00Z\uFFFEW\uFFFF!'), 'XYZW!');

// 4. Preserve valid tabs, LF, CR, Amharic, and supplementary emoji
const validSample = 'Line1\tCol2\nLine2\r\nሰላም ዓለም 🚀📄';
assert.equal(sanitizeXml10Text(validSample), validSample);

// 5. Large text block (1 MB) with embedded invalid characters
const chunk = 'Physics\u001FUnit\t1\n';
const large = chunk.repeat(50000);
const cleaned = sanitizeXml10Text(large);
assert.equal(cleaned.includes('\u001F'), false);
assert.equal(cleaned.length, large.length - 50000);

console.log('✅ xml-sanitizer.test.ts PASSED');
