/**
 * Shared deployment-context policy for the public DocuNexa Beta.
 * The dedicated flag is used on non-Vercel hosts such as Netlify.
 * The exact Vercel branch check preserves the existing Preview behavior.
 */
export const DOCUNEXA_RELEASE_PREVIEW_BRANCH = 'release/phase8-integration-preview';

export function isDocuNexaPublicBetaMode(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return (
    env.DOCUNEXA_PUBLIC_BETA_MODE === 'true' ||
    (
      env.VERCEL_ENV === 'preview' &&
      env.VERCEL_GIT_COMMIT_REF === DOCUNEXA_RELEASE_PREVIEW_BRANCH
    )
  );
}
