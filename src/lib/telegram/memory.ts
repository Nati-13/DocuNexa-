/**
 * DocuNexa — Telegram User Conversation Memory & Interactive Flow Manager
 * Features: User isolation, strict retention limits, TTL expiration, sensitive data redaction,
 * interactive support ticket wizard state, and sliding-window rate limiting.
 */

export interface ConversationTurn {
  role: 'user' | 'assistant';
  content: string;
  timestamp: number;
}

export interface ComplaintFlowState {
  step: 'awaiting_category' | 'awaiting_description' | 'awaiting_tool_selection' | 'ready_to_submit';
  category?: string;
  toolSlug?: string;
  description?: string;
  errorMessage?: string;
  contactPreference?: string;
  startedAt: number;
}

interface UserSession {
  history: ConversationTurn[];
  activeFlow?: ComplaintFlowState;
  rateLimitTimestamps: number[];
  lastActive: number;
}

// In-memory isolated storage keyed by Telegram Chat ID
const userSessions = new Map<string, UserSession>();

const SESSION_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_TURNS = 6; // Maximum 6 user turns (12 messages total)
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minute
const MAX_REQUESTS_PER_MINUTE = 20; // 20 requests per minute per user

/**
 * Sanitizes input to redact credit cards, passwords, seed phrases, or private keys
 */
export function sanitizeTextForAi(input: string): string {
  if (!input) return '';
  return input
    // Credit card patterns
    .replace(/\b(?:\d[ -]*?){13,16}\b/g, '[REDACTED_PAYMENT_CARD]')
    // Private keys / seed phrases / high-entropy tokens
    .replace(/\b(0x[a-fA-F0-9]{64}|5[HJK][1-9A-Za-z]{49,50}|[KL][1-9A-Za-z]{51})\b/g, '[REDACTED_PRIVATE_KEY]')
    // Password mentions
    .replace(/(password\s*[:=]\s*)([^\s]+)/gi, '$1[REDACTED_PASSWORD]');
}

/**
 * Cleans up expired sessions to prevent memory leaks
 */
function cleanupExpiredSessions(): void {
  const now = Date.now();
  for (const [key, session] of userSessions.entries()) {
    if (now - session.lastActive > SESSION_TTL_MS) {
      userSessions.delete(key);
    }
  }
}

/**
 * Retrieves or initializes an isolated user session
 */
function getSession(userId: string | number): UserSession {
  cleanupExpiredSessions();
  const key = String(userId);
  let session = userSessions.get(key);
  if (!session) {
    session = {
      history: [],
      rateLimitTimestamps: [],
      lastActive: Date.now(),
    };
    userSessions.set(key, session);
  }
  session.lastActive = Date.now();
  return session;
}

/**
 * Sliding-window rate limiter per Telegram user
 */
export function checkUserRateLimit(userId: string | number): {
  allowed: boolean;
  retryAfterSeconds?: number;
} {
  const session = getSession(userId);
  const now = Date.now();

  // Filter timestamps within window
  session.rateLimitTimestamps = session.rateLimitTimestamps.filter(
    (t) => now - t < RATE_LIMIT_WINDOW_MS
  );

  if (session.rateLimitTimestamps.length >= MAX_REQUESTS_PER_MINUTE) {
    const oldest = session.rateLimitTimestamps[0];
    const retryAfter = Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000);
    return { allowed: false, retryAfterSeconds: Math.max(1, retryAfter) };
  }

  session.rateLimitTimestamps.push(now);
  return { allowed: true };
}

/**
 * Appends a message to the user's isolated conversation memory
 */
export function appendUserMessage(
  userId: string | number,
  role: 'user' | 'assistant',
  content: string
): void {
  const session = getSession(userId);
  const sanitized = sanitizeTextForAi(content);

  session.history.push({
    role,
    content: sanitized,
    timestamp: Date.now(),
  });

  // Keep at most MAX_TURNS * 2 messages
  if (session.history.length > MAX_TURNS * 2) {
    session.history = session.history.slice(-MAX_TURNS * 2);
  }
}

/**
 * Retrieves the recent conversation history for a user
 */
export function getUserHistory(userId: string | number): Array<{ role: 'user' | 'assistant'; content: string }> {
  const session = getSession(userId);
  return session.history.map((turn) => ({
    role: turn.role,
    content: turn.content,
  }));
}

/**
 * Clears conversation memory for a user (/cancel or /clear)
 */
export function clearUserMemory(userId: string | number): void {
  const key = String(userId);
  const session = userSessions.get(key);
  if (session) {
    session.history = [];
    session.activeFlow = undefined;
  }
}

/**
 * Begins an interactive multi-step complaint ticket wizard
 */
export function startComplaintFlow(userId: string | number): ComplaintFlowState {
  const session = getSession(userId);
  session.activeFlow = {
    step: 'awaiting_category',
    startedAt: Date.now(),
  };
  return session.activeFlow;
}

/**
 * Retrieves the active interactive flow state
 */
export function getActiveFlow(userId: string | number): ComplaintFlowState | undefined {
  const session = getSession(userId);
  if (!session.activeFlow) return undefined;

  // Flow timeout after 15 minutes
  if (Date.now() - session.activeFlow.startedAt > 15 * 60 * 1000) {
    session.activeFlow = undefined;
    return undefined;
  }

  return session.activeFlow;
}

/**
 * Updates interactive flow data
 */
export function updateActiveFlow(
  userId: string | number,
  updates: Partial<ComplaintFlowState>
): ComplaintFlowState | undefined {
  const session = getSession(userId);
  if (!session.activeFlow) return undefined;
  Object.assign(session.activeFlow, updates);
  return session.activeFlow;
}

/**
 * Clears the active flow once completed or cancelled
 */
export function clearActiveFlow(userId: string | number): void {
  const session = getSession(userId);
  session.activeFlow = undefined;
}

