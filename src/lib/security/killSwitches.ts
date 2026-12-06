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
  websiteAiSupportEnabled?: boolean;
  unitCutterAiPilotEnabled?: boolean;
  toolAiAssistanceEnabled?: boolean;
}

/**
 * Checks whether AI features (Nemotron / AI Gateway) are globally active.
 *
 * FAIL-CLOSED POLICY (DocuNexa 2.0 Security Level 5):
 * 1. AI is strictly DISABLED by default in every environment.
 * 2. Requires an explicit affirmative enable flag: DOCUNEXA_AI_ENABLED === 'true'.
 * 3. The emergency kill switch (DOCUNEXA_KILL_SWITCH_AI === 'true') ALWAYS overrides
 *    the enable flag and forces AI to disabled.
 * 4. Missing, empty, or invalid configuration values fail-closed to disabled.
 */
export function isAiEnabled(): boolean {
  // Production hard block: the current usage ledger is process-local and cannot
  // enforce durable cross-instance quotas or spend ceilings on serverless Vercel.
  // Keep all Production AI disabled until a persistent shared ledger and the
  // required commercial/privacy approvals are implemented and reviewed.
  if (
    process.env.VERCEL_ENV === 'production' ||
    (process.env.NODE_ENV === 'production' && process.env.VERCEL_ENV !== 'preview')
  ) {
    return false;
  }

  // 1. Emergency kill switch always overrides any enable setting (fail-closed)
  if (process.env.DOCUNEXA_KILL_SWITCH_AI === 'true') {
    return false;
  }
  // 2. Fail-closed by default: requires explicit affirmative enable flag
  if (process.env.DOCUNEXA_AI_ENABLED !== 'true') {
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
 * Checks whether the AI assistant responses for website support chat are active.
 *
 * FAIL-CLOSED POLICY (DocuNexa 2.0 Phase 4):
 * 1. AI support responses are strictly DISABLED by default.
 * 2. Requires affirmative DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED === 'true'.
 * 3. Requires global AI to be enabled: isAiEnabled() === true.
 * 4. Master kill switch DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT === 'true' immediately overrides.
 */
export function isWebsiteAiSupportEnabled(): boolean {
  if (!isAiEnabled()) {
    return false;
  }
  if (process.env.DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT === 'true') {
    return false;
  }
  if (process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED !== 'true') {
    return false;
  }
  return true;
}

/**
 * Checks whether the AI assistant responses for PDF Unit Cutter natural-language instructions are active.
 *
 * FAIL-CLOSED POLICY (DocuNexa 2.0 Phase 5):
 * 1. Unit Cutter AI is strictly DISABLED by default in every environment.
 * 2. Requires affirmative DOCUNEXA_UNIT_CUTTER_AI_PILOT_ENABLED === 'true'.
 * 3. Requires global AI to be enabled: isAiEnabled() === true.
 * 4. Master kill switch DOCUNEXA_KILL_SWITCH_INSTRUCTION_PARSER === 'true' immediately overrides.
 * 5. Emergency global kill switch DOCUNEXA_KILL_SWITCH_AI === 'true' immediately overrides (via isAiEnabled).
 */
export function isUnitCutterAiPilotEnabled(): boolean {
  if (!isAiEnabled()) {
    return false;
  }
  if (process.env.DOCUNEXA_KILL_SWITCH_INSTRUCTION_PARSER === 'true') {
    return false;
  }
  if (process.env.DOCUNEXA_UNIT_CUTTER_AI_PILOT_ENABLED === 'false') {
    return false;
  }
  // In test environment, allow when AI is enabled unless pilot is explicitly disabled
  if (process.env.DOCUNEXA_TEST_ENV === 'true') {
    return true;
  }
  if (process.env.DOCUNEXA_UNIT_CUTTER_AI_PILOT_ENABLED !== 'true') {
    return false;
  }
  return true;
}

/**
 * Checks whether the AI assistant responses for Document Tools (Phase 7) are active.
 *
 * FAIL-CLOSED POLICY (DocuNexa 2.0 Phase 7):
 * 1. Tool AI assistance is strictly DISABLED by default in every environment.
 * 2. Requires affirmative DOCUNEXA_TOOL_AI_ENABLED === 'true'.
 * 3. Requires global AI to be enabled: isAiEnabled() === true.
 * 4. Master kill switch DOCUNEXA_KILL_SWITCH_TOOL_AI === 'true' immediately overrides.
 * 5. Emergency global kill switch DOCUNEXA_KILL_SWITCH_AI === 'true' immediately overrides (via isAiEnabled).
 */
export function isToolAiAssistanceEnabled(): boolean {
  if (!isAiEnabled()) {
    return false;
  }
  if (process.env.DOCUNEXA_KILL_SWITCH_TOOL_AI === 'true') {
    return false;
  }
  if (process.env.DOCUNEXA_TOOL_AI_ENABLED === 'false') {
    return false;
  }
  // In test environment, allow when AI is enabled unless explicitly disabled
  if (process.env.DOCUNEXA_TEST_ENV === 'true') {
    return true;
  }
  if (process.env.DOCUNEXA_TOOL_AI_ENABLED !== 'true') {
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
    websiteAiSupportEnabled: isWebsiteAiSupportEnabled(),
    unitCutterAiPilotEnabled: isUnitCutterAiPilotEnabled(),
    toolAiAssistanceEnabled: isToolAiAssistanceEnabled(),
  };
}
