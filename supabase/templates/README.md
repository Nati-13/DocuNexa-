# DocuNexa email verification and transactional email

## Signup email verification

DocuNexa signup now uses an eight-character alphanumeric verification code sent through the application's existing SMTP mailer. It no longer relies on Supabase Auth confirmation links or a Resend account.

- Sender: the authenticated SMTP account configured by the existing server-only `SMTP_USER`, `SMTP_PASS`, `SMTP_HOST`, `SMTP_PORT`, and optional `SMTP_SECURE` variables.
- Gmail default: `smtp.gmail.com`, port `465`, SSL/TLS.
- The verification message From address is aligned to the authenticated SMTP username. For the current Gmail sender, this should remain `docunexa.security@gmail.com`.
- The sender uses a short plain-text alternative and a small inline HTML layout. It has no remote images, tracking pixels, promotional links, or confirmation URL.
- The code is exactly 8 uppercase letters and digits. Ambiguous characters 0, 1, I and O are excluded. It expires after 10 minutes, can be used once, and allows at most five incorrect attempts.
- The raw code is never written to the database. Only a server-keyed HMAC-SHA256 digest is stored in `public.email_verification_codes`.
- Resends retire older pending codes and have a 60-second per-email cooldown. API requests also have rate limits.
- Supabase Auth's `email_confirm` state is set to true only after the server verifies the code. Users cannot sign in before then.
- The existing welcome message is still sent only after successful email verification, using the existing Production-only Gmail mailer.

## Staging database

Apply migration `20261216164649_email_verification_codes.sql` to Supabase Staging project `geohojaknkovgecxgroa` only. It creates a service-role-only table and two SECURITY INVOKER functions. RLS is enabled, and browser roles receive no table or RPC privileges. Do not apply this migration to Production until all release gates pass.

The application's current sender intentionally blocks real SMTP delivery in Preview and local environments. This keeps SMTP credentials server-side and Production-only. Staging can validate the database and UI without sending real email. A live delivery test must be performed through the approved Production release process after release checks are complete; do not copy SMTP secrets into Preview.

## Inbox placement and spam prevention

The code email is deliberately transactional, concise, text-first, and free of tracking images and marketing links. Its From address is aligned with the authenticated Gmail SMTP account to avoid a sender mismatch.

No application can guarantee that Gmail or another mailbox provider will always place a message in the Inbox. Placement also depends on the sender account's health and reputation, authentication, recipient feedback, sending patterns, and mailbox-provider filtering. Keep the sender account secure, use its supported Google App Password, avoid sudden volume spikes, and monitor bounces and spam complaints. Never send promotional campaigns from this security mailbox.

## Old link-based setup

Resend DNS setup, Supabase confirmation-link templates, and the public Preview callback hostname are no longer required for signup verification. The old Supabase confirmation-link HTML template and `/auth/callback` link-exchange route have been removed from this release branch. The existing separate welcome and password-reset email flows continue to use the same SMTP configuration.
