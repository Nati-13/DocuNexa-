import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

console.log('--- RUNNING PHASE 8 GROUP 4: ACCESSIBILITY (WCAG 2.1 AA) TESTS ---');

// Test 1: RootLayout provides visible-on-focus skip link and #main-content target without duplicate <main>
const layout = readRepoFile('src/app/layout.tsx');
assert.ok(layout.includes('href="#main-content"'), 'RootLayout must include skip link to #main-content');
assert.ok(layout.includes('id="main-content"'), 'RootLayout must include #main-content target');
assert.ok(!layout.includes('<main'), 'RootLayout must not render <main> directly to prevent duplicate main landmarks');
console.log('✓ Test 1 Passed: RootLayout has skip link + #main-content without duplicate <main>.');

// Test 2: All public pages render exactly one <main> (either directly or via LegalPageLayout / ToolLayout / TelegramAppClient)
const pagesRequiringMain = [
  'src/app/page.tsx',
  'src/app/about/page.tsx',
  'src/app/contact/page.tsx',
  'src/app/how-it-works/page.tsx',
  'src/app/legal/page.tsx',
  'src/app/security/page.tsx',
  'src/app/support/page.tsx',
  'src/app/tools/page.tsx',
];

for (const pagePath of pagesRequiringMain) {
  const content = readRepoFile(pagePath);
  const openCount = (content.match(/<main\b/g) || []).length;
  assert.equal(openCount, 1, `${pagePath} must contain exactly one <main> landmark (found ${openCount})`);
}
console.log('✓ Test 2 Passed: All public non-layout pages contain exactly one <main> landmark.');

// Test 3: Shared accessible dialog hook exists and handles focus trap, Escape, and focus restoration
const hook = readRepoFile('src/lib/a11y/useAccessibleDialog.ts');
assert.ok(hook.includes('useAccessibleDialog'), 'useAccessibleDialog hook must be exported');
assert.ok(hook.includes("event.key === 'Escape'"), 'useAccessibleDialog must handle Escape key');
assert.ok(hook.includes("event.key !== 'Tab'"), 'useAccessibleDialog must trap Tab navigation');
assert.ok(hook.includes('previousFocusRef'), 'useAccessibleDialog must restore focus on close');
assert.ok(hook.includes('isSuspended'), 'useAccessibleDialog must support isSuspended for nested dialogs');
console.log('✓ Test 3 Passed: Shared useAccessibleDialog hook implements focus trap, Escape, suspension, and restoration.');

// Test 4: All 11 modal/dialog/drawer components wire useAccessibleDialog + ARIA roles; MegaMenu is a non-trapping disclosure
const modalDialogComponents = [
  'src/components/account/DeleteAccountModal.tsx',
  'src/components/legal/CookieConsentBanner.tsx',
  'src/components/payments/BybitPaymentModal.tsx',
  'src/components/support/SupportChatWidget.tsx',
  'src/components/support/SupportHandoffDialog.tsx',
  'src/components/common/SearchModal.tsx',
  'src/components/CompletionModal.tsx',
  'src/components/CutConfirmationModal.tsx',
  'src/components/PdfPreviewModal.tsx',
  'src/components/ProgressModal.tsx',
  'src/components/layout/MobileDrawer.tsx',
];

for (const file of modalDialogComponents) {
  const content = readRepoFile(file);
  assert.ok(content.includes('useAccessibleDialog'), `${file} must use useAccessibleDialog`);
  assert.ok(content.includes('role="dialog"'), `${file} must declare role="dialog"`);
  assert.ok(content.includes('aria-modal="true"'), `${file} must declare aria-modal="true"`);
}

const megaMenu = readRepoFile('src/components/layout/MegaMenu.tsx');
assert.ok(!megaMenu.includes('useAccessibleDialog'), 'MegaMenu must NOT use modal focus trap (useAccessibleDialog)');
assert.ok(!megaMenu.includes('role="dialog"'), 'MegaMenu must NOT declare role="dialog"');
assert.ok(!megaMenu.includes('role="menu"'), 'MegaMenu must NOT declare role="menu" without full menu keyboard model');
assert.ok(megaMenu.includes('menuRef.current.contains(document.activeElement)'), 'MegaMenu Escape must restore trigger focus only when focus was inside menu');

const supportWidget = readRepoFile('src/components/support/SupportChatWidget.tsx');
assert.ok(supportWidget.includes('isSuspended: isHandoffOpen'), 'SupportChatWidget must suspend parent dialog when SupportHandoffDialog is open');
console.log('✓ Test 4 Passed: 11 modal/drawer dialogs, MegaMenu disclosure, and nested support dialog contracts verified.');

// Test 5: Navbar, SearchModal, DeleteAccountModal, Auth forms, and globals.css accessibility invariants
const navbar = readRepoFile('src/components/layout/Navbar.tsx');
assert.ok(navbar.includes('aria-label="Main navigation"'), 'Navbar must label main navigation landmark');
assert.ok(navbar.includes('aria-expanded={isMobileDrawerOpen}'), 'Navbar mobile button must expose aria-expanded');
assert.ok(navbar.includes('aria-controls="tools-mega-menu"'), 'Navbar Tools trigger must reference tools-mega-menu');
assert.ok(!navbar.includes('aria-haspopup="true"'), 'Navbar Tools disclosure must not claim aria-haspopup="true" without menu semantics');

const searchModal = readRepoFile('src/components/common/SearchModal.tsx');
assert.ok(searchModal.includes('type="button"') && searchModal.includes('onClick={() => handleSelect(tool)}'), 'SearchModal result items must be native buttons');
assert.ok(!searchModal.includes('role="listbox"'), 'SearchModal must not add partial listbox semantics');

const deleteModal = readRepoFile('src/components/account/DeleteAccountModal.tsx');
assert.ok(deleteModal.includes('id="delete-account-error"'), 'DeleteAccountModal error alert must have stable ID');
assert.ok(deleteModal.includes('aria-live="assertive"'), 'DeleteAccountModal error alert must announce via aria-live');
assert.ok(deleteModal.includes('aria-describedby={error ? \'delete-account-error\' : undefined}'), 'DeleteAccountModal inputs must bind aria-describedby to error alert');
assert.ok(deleteModal.includes('aria-invalid={Boolean(error)}'), 'DeleteAccountModal inputs must expose aria-invalid');
assert.ok(deleteModal.includes('aria-busy={loading}'), 'DeleteAccountModal form and submit button must expose aria-busy');

const loginForm = readRepoFile('src/app/login/LoginForm.tsx');
assert.ok(loginForm.includes('aria-invalid={Boolean(error)}'), 'LoginForm must expose aria-invalid on error');
assert.ok(loginForm.includes('aria-describedby={error ? \'login-error\' : undefined}'), 'LoginForm must associate error message via aria-describedby');
assert.ok(loginForm.includes('aria-busy={loading}'), 'LoginForm submit button must expose aria-busy');

const signupForm = readRepoFile('src/app/signup/SignupForm.tsx');
assert.ok(signupForm.includes('aria-invalid={Boolean(error)}'), 'SignupForm must expose aria-invalid on error');
assert.ok(signupForm.includes('signup-password-hint'), 'SignupForm must associate password hint via aria-describedby');
assert.ok(signupForm.includes('aria-busy={loading}'), 'SignupForm submit button must expose aria-busy');

const globalsCss = readRepoFile('src/app/globals.css');
assert.ok(globalsCss.includes(':focus-visible'), 'globals.css must define :focus-visible styling');
assert.ok(globalsCss.includes('prefers-reduced-motion: reduce'), 'globals.css must honor prefers-reduced-motion');
console.log('✓ Test 5 Passed: Navigation, Auth forms, and CSS motion/focus invariants verified.');

// Test 6: Accessibility statement updated truthfully without certification claims
const a11yPage = readRepoFile('src/app/accessibility/page.tsx');
assert.ok(a11yPage.includes('November 25, 2026'), 'accessibility/page.tsx must reflect updated date');
assert.ok(
  a11yPage.includes('formal third-party screen-reader certification has not been completed') ||
    a11yPage.includes('not a third-party certification'),
  'accessibility/page.tsx must not claim formal third-party WCAG certification'
);
console.log('✓ Test 6 Passed: src/app/accessibility/page.tsx updated truthfully.');

console.log('--- ALL PHASE 8 GROUP 4 TESTS PASSED ---');
