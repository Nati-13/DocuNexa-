import { NextRequest } from 'next/server';
import { requireOwner } from '@/lib/admin/auth';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import {
  NvidiaSyntheticEvaluationError,
  isNvidiaSyntheticEvaluationEnabled,
  runNvidiaSyntheticEvaluation,
} from '@/lib/ai/nvidiaSyntheticEvaluation';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Owner-only provider connectivity check.
 *
 * The request body is never read or forwarded. The helper sends one fixed
 * synthetic marker only, and refuses Production or any non-release Preview.
 */
export async function POST(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: 1024,
    rateLimitAction: 'admin-nvidia-synthetic-eval',
    maxRequests: 1,
    windowSeconds: 900,
    failClosedOnUnavailable: true,
  });
  if (errorResponse) return errorResponse;

  try {
    await requireOwner();

    // Do not consume or forward caller-provided content to NVIDIA.
    if (req.body !== null || Number(req.headers.get('content-length') || '0') > 0) {
      return secureJsonResponse(
        { success: false, error: 'This synthetic check does not accept request content.' },
        { status: 400 },
        requestId,
      );
    }

    if (!isNvidiaSyntheticEvaluationEnabled()) {
      return secureJsonResponse(
        { success: false, error: 'NVIDIA synthetic evaluation is disabled for this Preview environment.' },
        { status: 404 },
        requestId,
      );
    }

    const result = await runNvidiaSyntheticEvaluation();
    return secureJsonResponse(
      { success: true, evaluation: result },
      { status: 200, headers: { 'Cache-Control': 'no-store, max-age=0' } },
      requestId,
    );
  } catch (error: unknown) {
    if (error instanceof NvidiaSyntheticEvaluationError) {
      return secureJsonResponse(
        { success: false, error: error.message },
        { status: error.statusCode },
        requestId,
      );
    }

    const status = typeof error === 'object' && error && 'statusCode' in error
      ? Number((error as { statusCode?: unknown }).statusCode) || 500
      : 500;
    return secureJsonResponse(
      {
        success: false,
        error: status === 401 || status === 403
          ? 'Owner authorization is required.'
          : 'NVIDIA synthetic evaluation could not be completed.',
      },
      { status },
      requestId,
    );
  }
}
