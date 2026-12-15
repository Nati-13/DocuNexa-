# DocuNexa confirmation email and sending setup

## Confirmation email template

Use `confirmation.html` as the **Confirm signup** body in the **Staging Supabase project**. Set the subject from `confirmation-subject.txt`.

The template deliberately contains one action link and uses only Supabase's `{{ .ConfirmationURL }}` value. It has no external image, marketing tagline, promotional links, or personalized email-address interpolation.

The repository copy does not automatically update the hosted Supabase Auth template. Apply it in the Staging Dashboard under Authentication → Email Templates → Confirm signup. Do not edit Production while testing.

## Staging callback routing

In Authentication → URL Configuration for Staging project `geohojaknkovgecxgroa`, the Site URL should be the stable release Preview branch URL:

`https://docunexa-git-release-phase8-integratio-d44d2b-nati-13s-projects.vercel.app`

Add this exact pattern to Additional Redirect URLs:

`https://docunexa-git-release-phase8-integratio-d44d2b-nati-13s-projects.vercel.app/**`

The application uses that stable branch host for Preview confirmation callbacks. Keep Production's Site URL and redirect allow-list separate.

## Spam and sender authentication

The HTML template alone cannot guarantee Inbox placement. The visible sender in the supplied message is `docunexa.security@gmail.com`; this repository cannot inspect or change the hosted Supabase Auth SMTP sender configuration.

Before changing the sender address:

1. Confirm which SMTP provider Supabase Auth is using. The sender address must be one the provider authorizes; do not set a `@docunexa.pro.et` From address while authenticating as a different Gmail sender.
2. If using Gmail SMTP, keep the From address aligned to the authenticated Gmail account and use the provider's supported secure SMTP/app-password setup.
3. For a branded domain sender, use a transactional SMTP provider that verifies `docunexa.pro.et` or a dedicated subdomain such as `auth.docunexa.pro.et`. Publish the provider's exact SPF and DKIM DNS records and a DMARC record for that same sending domain. Do not invent DNS values or publish a second SPF record; copy the values supplied by the selected provider.
4. Start DMARC monitoring with the provider's recommended reporting address and a non-enforcing policy, then review reports before considering stricter enforcement.
5. Keep authentication email separate from promotional mail and send at a steady, low rate while the domain/provider establishes reputation.

Google's sender rules require authentication for Gmail delivery; bulk senders have additional SPF, DKIM, DMARC, alignment and unsubscribe requirements. Authentication is necessary but does not guarantee that a message lands in the Inbox. Check **Show original** on a delivered message and verify SPF, DKIM and DMARC results. For a spam-placement investigation, retain the full message headers and the Gmail spam explanation; the screenshot alone does not show why Gmail classified it as spam.

This repository does not have access to the active DNS zone or hosted Supabase Auth SMTP settings, so it cannot apply those provider-specific records/settings on your behalf.
