/**
 * DocuNexa — Client-Side Tool Execution Guard
 *
 * Enforces that tool processing actions verify authentication before execution
 * if that tool is configured with access_mode = 'signup_required'.
 *
 * Verifies directly against /api/tools/[slug]/verify-access.
 */

export interface ToolAccessVerificationResult {
  allowed: boolean;
  code?: string;
  error?: string;
  toolId?: string;
}

export async function assertToolExecutionAccess(
  toolIdOrSlug: string
): Promise<ToolAccessVerificationResult> {
  const normalized = (toolIdOrSlug || '').toLowerCase().trim();
  if (!normalized) {
    return { allowed: true };
  }

  try {
    const res = await fetch(`/api/tools/${encodeURIComponent(normalized)}/verify-access`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
    });

    const data = await res.json();

    if (!res.ok || !data.allowed) {
      return {
        allowed: false,
        code: data.code || 'SIGNUP_REQUIRED',
        error: data.error || 'Authentication required to process documents with this tool.',
        toolId: normalized,
      };
    }

    return {
      allowed: true,
      toolId: normalized,
    };
  } catch (err: any) {
    // If network check fails, fail closed with error
    return {
      allowed: false,
      code: 'VERIFICATION_FAILED',
      error: 'Unable to verify tool access. Please refresh the page and try again.',
      toolId: normalized,
    };
  }
}

