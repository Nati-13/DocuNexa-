/**
 * DocuNexa — Level 5 Security: Operational Kill Switches & Feature Flags
 *
 * Provides instant, zero-downtime operational kill switches to neutralize threats
 * or mitigate downstream provider outages without breaking basic PDF tools.
 *
 * Governed Capabilities:
 * 1. AI Features: When disabled, tools operate in purely algorithmic/local mode.
 * 2. Telegram Support: When disabled, bot webhooks and outbox dispatch pause safely.
 * 3. File Uploads / Server Conversions: When disabled, protects against zero-day parser attacks.
 * 4. Website Support Chat: When disabled, routes users to email support.
 *
 * Invariant: Core client-side PDF tools (Unit Cutter, Split, Merge, Rotate, etc.)
 * NEVER crash or halt when any kill switch is activated.
 */

export interface KillSwitchStatus {
  aiEnabled: boolean;
  telegramEnabled: boolean;
  uploadsEnabled: boolean;
  supportChatEnabled: boolean;
}

/**
 * Checks whether AI features (Nemotron / AI Gateway) are globally active.
 */
export function isAiEnabled(): boolean {
  if (process.env.DOCUNEXA_KILL_SWITCH_AI === 'true') {
    return false;
  }
  return true;
}

/**
 * Checks whether the Telegram support bot and webhook integration are active.
 */
export function isTelegramEnabled(): boolean {
  if (process.env.DOCUNEXA_KILL_SWITCH_TELEGRAM === 'true') {
    return false;
  }
  return true;
}

/**
 * Checks whether server-side file uploads and conversions are active.
 */
export function isUploadsEnabled(): boolean {
  if (process.env.DOCUNEXA_KILL_SWITCH_UPLOADS === 'true') {
    return false;
  }
  return true;
}

/**
 * Checks whether the interactive website support chat is active.
 */
export function isSupportChatEnabled(): boolean {
  if (process.env.DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT === 'true') {
    return false;
  }
  return true;
}

/**
 * Returns the consolidated snapshot of all operational kill switches.
 */
export function getKillSwitchStatus(): KillSwitchStatus {
  return {
    aiEnabled: isAiEnabled(),
    telegramEnabled: isTelegramEnabled(),
    uploadsEnabled: isUploadsEnabled(),
    supportChatEnabled: isSupportChatEnabled(),
  };
}
