# DocuNexa Supabase Auth confirmation email

Use `confirmation.html` as the **Confirm signup** email body in the Staging Supabase project's Auth email-template settings.

- Subject: `Confirm your DocuNexa email address`
- The confirmation button and fallback link intentionally use `{{ .ConfirmationURL }}`.
- Do not replace this with `{{ .SiteURL }}` or build a link from `{{ .TokenHash }}` and the root path. The app passes an environment-specific callback URL to Supabase Auth; `{{ .ConfirmationURL }}` preserves that redirect.
- The app's Preview callback resolves to the stable Vercel branch alias and then to `/auth/callback`.

## Staging project URL settings

In **Staging only** (`geohojaknkovgecxgroa`), set:

- Site URL: `https://docunexa-git-release-phase8-integratio-d44d2b-nati-13s-projects.vercel.app`
- Additional Redirect URL: `https://docunexa-git-release-phase8-integratio-d44d2b-nati-13s-projects.vercel.app/**`
- Keep local development URLs only if local signup testing is still required.

Do not apply these Staging values to Production. Production should retain its own canonical URL and Production Auth settings.

## Where to apply

Supabase Dashboard → **Staging project** → Authentication → URL Configuration and Email Templates → Confirm signup.

The repository can store and test this template, but it cannot push hosted Auth email-template or URL-configuration settings through the available Supabase project connector. Those two Dashboard changes are required before the next live mailbox test.
