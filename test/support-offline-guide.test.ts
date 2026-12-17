import assert from 'node:assert/strict';
import { buildOfflineSupportAnswer, findRecommendedTools } from '../src/lib/knowledge/supportKnowledge';

const privacy = buildOfflineSupportAnswer('Are my PDFs private?');
assert.match(privacy.reply, /depends on the tool/i);
assert.doesNotMatch(privacy.reply, /never uploaded|all.*locally/i);

const pricing = buildOfflineSupportAnswer('Is DocuNexa free and what are the prices?');
assert.match(pricing.reply, /Free tier/i);
assert.match(pricing.reply, /vary by tool workload and plan/i);
assert.match(pricing.reply, /\/pricing/);

const split = buildOfflineSupportAnswer('I need to split a PDF into separate files.');
assert.ok(split.recommendedTools.some((tool) => tool.slug === 'split-pdf') ||
  findRecommendedTools('split a PDF', 5).some((tool) => tool.slug === 'split-pdf'));

const payment = buildOfflineSupportAnswer('My payment is missing.');
assert.equal(payment.suggestsHumanHandoff, true);
assert.match(payment.reply, /\/support/);

const bug = buildOfflineSupportAnswer('The PDF tool is broken and gives an error.');
assert.equal(bug.suggestsHumanHandoff, true);

const amharic = buildOfflineSupportAnswer('ሰላም፣ እርዳታ እፈልጋለሁ');
assert.equal(amharic.suggestsHumanHandoff, true);
assert.match(amharic.reply, /English/);

assert.equal(buildOfflineSupportAnswer('Can you help?', 'om').suggestsHumanHandoff, true);

const unitCutter = buildOfflineSupportAnswer('How can I extract chapters from a textbook?');
assert.match(unitCutter.reply, /\/tools\/pdf-unit-cutter/);

console.log('PASS: offline support guide uses approved facts, verified tool links, and human escalation.');
