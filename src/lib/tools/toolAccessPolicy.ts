export type ToolAccessMode = 'public' | 'signup_required';

export interface ToolAccessLookup {
  data: { access_mode?: unknown } | null;
  error: unknown | null;
}

/**
 * Converts a persisted tool access lookup into an effective policy.
 *
 * - No row is the intentional public default for an unconfigured tool.
 * - Query errors and unknown stored values fail closed as signup_required.
 * - A valid persisted policy is returned unchanged.
 */
export function resolveToolAccessMode(lookup: ToolAccessLookup): ToolAccessMode {
  if (lookup.error !== null && lookup.error !== undefined) {
    return 'signup_required';
  }

  if (lookup.data === null) {
    return 'public';
  }

  if (lookup.data.access_mode === 'public') {
    return 'public';
  }

  if (lookup.data.access_mode === 'signup_required') {
    return 'signup_required';
  }

  return 'signup_required';
}
