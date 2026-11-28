/**
 * DOCUNEXA — EMAIL TEMPLATES SAFETY & SANITIZATION TEST SUITE
 * 
 * Verifies:
 * 1. HTML entity escaping on all user/external parameters (XSS resistance)
 * 2. URL sanitization (disallowing javascript: and data: URI schemes)
 * 3. Accurate privacy & security phrasing (zero unsupported superlatives)
 * 4. Structural integrity across all 10 transactional email generators
 * 5. Complete plain-text fallback content parity
 */

import {
  escapeHtml,
  sanitizeUrl,
  renderWelcomeEmail,
  renderEmailVerificationEmail,
  renderPasswordResetEmail,
  renderSecurityAlertEmail,
  renderPaymentOrderCreatedEmail,
  renderPaymentConfirmedEmail,
  renderSubscriptionActivatedEmail,
  renderSubscriptionExpiryReminderEmail,
  renderPaymentUnderReviewEmail,
  renderSupportResponseEmail,
  getProfessionalEmailSignature,
} from '../src/lib/email/templates';

let passed = 0;
let failed = 0;

function assert(condition: boolean, testName: string, detail?: string) {
  if (condition) {
    console.log(`  ✓ [PASS] ${testName}`);
    passed++;
  } else {
    console.error(`  ✗ [FAIL] ${testName}${detail ? ` — ${detail}` : ''}`);
    failed++;
  }
}

async function runTests() {
  console.log('\n======================================================');
  console.log(' DOCUNEXA — EMAIL TEMPLATES SAFETY & AUDIT TEST SUITE ');
  console.log('======================================================\n');

  // --- SECTION 1: HTML ESCAPING & URL SANITIZATION PRIMITIVES ---
  console.log('--- 1. ESCAPING & SANITIZATION ENGINE ---');

  const dangerousPayload = '<script>alert("xss")</script>&"\'';
  const escaped = escapeHtml(dangerousPayload);
  assert(!escaped.includes('<script>'), 'Strips raw open script tag');
  assert(escaped.includes('&lt;script&gt;'), 'Encodes brackets to HTML entities');
  assert(escaped.includes('&amp;'), 'Encodes ampersands');
  assert(escaped.includes('&quot;'), 'Encodes double quotes');
  assert(escaped.includes('&#39;'), 'Encodes single quotes');

  assert(sanitizeUrl('https://docunexa.pro.et/verify?token=123') === 'https://docunexa.pro.et/verify?token=123', 'Allows valid HTTPS URLs');
  assert(sanitizeUrl('http://localhost:3000') === 'http://localhost:3000', 'Allows valid HTTP URLs');
  assert(sanitizeUrl('javascript:alert(1)') === '#', 'Rejects javascript: scheme and returns safe anchor');
  assert(sanitizeUrl('data:text/html,<script>alert(1)</script>') === '#', 'Rejects data: scheme and returns safe anchor');
  assert(sanitizeUrl('') === '#', 'Rejects empty URL');
  assert(sanitizeUrl(undefined as any) === '#', 'Rejects undefined URL');

  // --- SECTION 2: XSS RESISTANCE IN ALL 10 TEMPLATES ---
  console.log('\n--- 2. TEMPLATE-BY-TEMPLATE XSS AUDIT ---');

  const xssVector = '<img src=x onerror=alert(1)>';

  // Template 1: Welcome
  const t1 = renderWelcomeEmail({ name: xssVector, email: 'test@example.com' });
  assert(!t1.html.includes('<img src=x'), 'Template 1 (Welcome): escapes user input');

  // Template 2: Email Verification
  const t2 = renderEmailVerificationEmail({
    verificationLink: 'javascript:stealTokens()',
    code: xssVector,
  });
  assert(!t2.html.includes('href="javascript:'), 'Template 2 (Verification): sanitizes verification link');
  assert(!t2.html.includes('<img src=x'), 'Template 2 (Verification): escapes code parameter');

  // Template 3: Password Reset
  const t3 = renderPasswordResetEmail({ code: xssVector });
  assert(!t3.html.includes('<img src=x'), 'Template 3 (Password Reset): escapes recovery code parameter');

  // Template 4: Security Alert
  const t4 = renderSecurityAlertEmail({
    timestamp: '2026-11-09 20:00 UTC',
    ipAddress: '192.168.1.1' + xssVector,
    location: 'Addis Ababa' + xssVector,
    deviceInfo: 'Mozilla/5.0' + xssVector,
  });
  assert(!t4.html.includes('<img src=x'), 'Template 4 (Security Alert): escapes IP, location, and device headers');

  // Template 5: Payment Order Created
  const t5 = renderPaymentOrderCreatedEmail({
    orderId: 'PO-TEST' + xssVector,
    planName: 'Pro' + xssVector,
    amount: '10.00',
    currency: 'USDT',
    network: 'Polygon' + xssVector,
    bybitUid: '12345' + xssVector,
    destinationAddress: '0x123' + xssVector,
    expiresAt: '2026-11-09',
  });
  assert(!t5.html.includes('<img src=x'), 'Template 5 (Order Created): escapes order and financial metadata');

  // Template 6: Payment Confirmed
  const t6 = renderPaymentConfirmedEmail({
    orderId: 'PO-CONFIRM' + xssVector,
    planName: 'Pro',
    amount: '10.00',
    currency: 'USDT',
    confirmedAt: '2026-11-09',
    txId: '0xabc' + xssVector,
  });
  assert(!t6.html.includes('<img src=x'), 'Template 6 (Payment Confirmed): escapes transaction hash and order details');

  // Template 7: Subscription Activated
  const t7 = renderSubscriptionActivatedEmail({
    planName: 'Pro Pass' + xssVector,
    durationLabel: '1 Year' + xssVector,
    expiresAt: '2027-11-09' + xssVector,
  });
  assert(!t7.html.includes('<img src=x'), 'Template 7 (Subscription Activated): escapes plan and duration');

  // Template 8: Expiry Reminder
  const t8 = renderSubscriptionExpiryReminderEmail({
    planName: 'Pro' + xssVector,
    daysRemaining: 3,
    expirationDate: '2026-11-12' + xssVector,
  });
  assert(!t8.html.includes('<img src=x'), 'Template 8 (Expiry Reminder): escapes plan name and date');

  // Template 9: Payment Under Review
  const t9 = renderPaymentUnderReviewEmail({
    orderId: 'PO-REVIEW' + xssVector,
    planName: 'Pro' + xssVector,
  });
  assert(!t9.html.includes('<img src=x'), 'Template 9 (Under Review): escapes order ID and plan');

  // Template 10: Support Response
  const t10 = renderSupportResponseEmail({
    ticketId: 'TCK-1001' + xssVector,
    responseMessage: 'Hello,\n<script>bad()</script>\nLine 2',
    originalInquiry: '<style>body{display:none}</style>My question',
  });
  assert(!t10.html.includes('<script>'), 'Template 10 (Support Response): escapes response message markup');
  assert(!t10.html.includes('<style>body{display:none}</style>'), 'Template 10 (Support Response): escapes customer inquiry markup');
  assert(t10.html.includes('&lt;style&gt;body{display:none}&lt;/style&gt;'), 'Template 10 (Support Response): inquiry markup encoded as entities');
  assert(t10.html.includes('<br/>'), 'Template 10 (Support Response): converts newlines to safe <br/> tags');

  // --- SECTION 3: PRIVACY & ACCURACY CLAIMS AUDIT ---
  console.log('\n--- 3. PRIVACY & SUPERLATIVE CLAIMS AUDIT ---');

  const allRendered = [
    t1.html, t1.text,
    t2.html, t2.text,
    t3.html, t3.text,
    t4.html, t4.text,
    t5.html, t5.text,
    t6.html, t6.text,
    t7.html, t7.text,
    t8.html, t8.text,
    t9.html, t9.text,
    t10.html, t10.text,
    getProfessionalEmailSignature(),
  ].join('\n');

  assert(!/100%\s*privacy/i.test(allRendered), 'Contains zero "100% privacy" claims');
  assert(!/mathematical\s*guarantee/i.test(allRendered), 'Contains zero "mathematical guarantee" claims');
  assert(!/zero\s*uploads?\s*guaranteed/i.test(allRendered), 'Contains zero "zero uploads guaranteed" claims');
  assert(allRendered.includes('client-side document processing'), 'Preserves truthful client-side document processing descriptions');

  // --- SECTION 4: TEXT FALLBACK PARITY ---
  console.log('\n--- 4. PLAIN-TEXT FALLBACK PARITY ---');

  assert(t1.text.length > 50 && !t1.text.includes('<'), 'Template 1 provides clean text fallback');
  assert(t2.text.includes('javascript:stealTokens()'), 'Template 2 text includes verification link');
  assert(t3.text.includes(xssVector), 'Template 3 text includes unescaped plaintext code without entity corruption');
  assert(t5.text.includes('Payable Amount: 10.00 USDT'), 'Template 5 text contains payable amount');
  assert(t6.text.includes('PO-CONFIRM'), 'Template 6 text contains order ID');
  assert(t10.text.includes('TCK-1001'), 'Template 10 text contains ticket ID');

  console.log('\n======================================================');
  console.log(`TOTAL: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
  console.log('======================================================\n');

  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
