import { NextResponse } from 'next/server';
import { createServerSupabaseClient, createAdminSupabaseClient } from '@/lib/supabase/server';
import { sanitizeReturnTo } from '@/lib/security/redirect';
import { recordSystemError } from '@/lib/monitoring/errorTracker';
import { sendWelcomeEmail } from '@/lib/auth/email';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get('code');
  const next = sanitizeReturnTo(searchParams.get('next'), '/choose-plan');

  if (code) {
    try {
      const supabase = await createServerSupabaseClient();
      const { data, error } = await supabase.auth.exchangeCodeForSession(code);

      if (!error && data?.user) {
        // Ensure profile row exists in public.profiles without duplicate creation
        try {
          const admin = createAdminSupabaseClient();
          const { error: profileUpsertError } = await admin.from('profiles').upsert(
            {
              id: data.user.id,
              email: data.user.email || '',
              plan: 'free',
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'id' }
          );
          if (profileUpsertError) {
            await recordSystemError({
              source: 'database',
              severity: 'error',
              code: 'AUTH_CALLBACK_PROFILE_UPSERT_FAILED',
              message: 'The authentication callback could not ensure the user profile exists.',
              route: '/auth/callback',
              userId: data.user.id,
              details: { databaseCode: profileUpsertError.code || 'PROFILE_UPSERT_FAILED' },
            });
          }
        } catch (profileError: unknown) {
          await recordSystemError({
            source: 'api',
            severity: 'error',
            code: 'AUTH_CALLBACK_PROFILE_UPSERT_EXCEPTION',
            message: 'The authentication callback profile upsert threw an exception.',
            route: '/auth/callback',
            userId: data.user.id,
            details: { errorType: profileError instanceof Error ? profileError.name : 'UNKNOWN' },
          });
        }

        // Send the non-critical welcome message only after confirmation succeeds.
        // Preview and local SMTP remain disabled by the email dispatcher.
        if (
          process.env.VERCEL_ENV === 'production' &&
          data.user.email &&
          !data.user.app_metadata?.welcome_email_sent
        ) {
          try {
            const welcomeResult = await sendWelcomeEmail({ to: data.user.email });
            if (welcomeResult.success) {
              const admin = createAdminSupabaseClient();
              const { error: metadataError } = await admin.auth.admin.updateUserById(data.user.id, {
                app_metadata: {
                  ...(data.user.app_metadata || {}),
                  welcome_email_sent: true,
                },
              });

              if (metadataError) {
                await recordSystemError({
                  source: 'api',
                  severity: 'warning',
                  code: 'AUTH_CALLBACK_WELCOME_FLAG_UPDATE_FAILED',
                  message: 'The welcome email was sent after confirmation, but its delivery marker could not be saved.',
                  route: '/auth/callback',
                  userId: data.user.id,
                  details: { authCode: metadataError.code || 'APP_METADATA_UPDATE_FAILED' },
                });
              }
            } else {
              await recordSystemError({
                source: 'api',
                severity: 'warning',
                code: 'AUTH_CALLBACK_WELCOME_EMAIL_NOT_CONFIRMED',
                message: 'The account was confirmed, but welcome email delivery was not confirmed.',
                route: '/auth/callback',
                userId: data.user.id,
                details: { deliveryStatus: 'UNCONFIRMED' },
              });
            }
          } catch (welcomeError: unknown) {
            await recordSystemError({
              source: 'api',
              severity: 'warning',
              code: 'AUTH_CALLBACK_WELCOME_EMAIL_FAILED',
              message: 'The account was confirmed, but the welcome email operation failed.',
              route: '/auth/callback',
              userId: data.user.id,
              details: { errorType: welcomeError instanceof Error ? welcomeError.name : 'UNKNOWN' },
            });
          }
        }

        return NextResponse.redirect(new URL(next, origin));
      }
    } catch {
      // Fallback redirect
    }
  }

  // If code exchange failed or no code provided
  return NextResponse.redirect(`${origin}/login?confirmed=error`);
}
