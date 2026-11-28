/**
 * DocuNexa 2.0 — Support Ticket SLA Calculator
 * 
 * Rules:
 * - Target: First human contact within 24 hours (target, not a guaranteed contract).
 * - Warning Threshold: Configurable, defaults to 18 hours.
 * - Calculated dynamically from timestamps.
 * - Explicit Disclosure: Automated background reminders are NOT active unless an external scheduler is verified.
 */

export type SlaStatus = 'within_target' | 'approaching_target' | 'overdue' | 'responded' | 'closed';

export interface SlaCalculationOptions {
  warningHours?: number; // Defaults to 18
  targetHours?: number;  // Defaults to 24
  now?: Date;            // For deterministic testing
}

export interface TicketSlaResult {
  status: SlaStatus;
  elapsedHours: number;
  remainingHours: number;
  warningThresholdHours: number;
  targetHours: number;
  hasResponded: boolean;
  isOverdue: boolean;
  isApproaching: boolean;
  firstHumanResponseAt: string | null;
  createdAt: string;
  isAutomatedReminderActive: boolean;
  disclaimer: string;
}

export const DEFAULT_SLA_TARGET_HOURS = 24;
export const DEFAULT_SLA_WARNING_HOURS = 18;
export const SLA_REMINDER_DISCLAIMER =
  'Calculated dynamically from database timestamps. Automated background reminders are not active (no background scheduler configured).';

/**
 * Calculates the SLA status for a given support ticket based on its creation timestamp
 * and first human response timestamp.
 */
export function calculateTicketSla(
  ticket: {
    created_at: string;
    first_human_response_at?: string | null;
    status?: string | null;
  },
  options?: SlaCalculationOptions
): TicketSlaResult {
  const warningHours = options?.warningHours ?? DEFAULT_SLA_WARNING_HOURS;
  const targetHours = options?.targetHours ?? DEFAULT_SLA_TARGET_HOURS;
  const now = options?.now ?? new Date();

  const currentTime = now.getTime();
  const parsedCreated = ticket?.created_at ? new Date(ticket.created_at).getTime() : NaN;
  const createdTime = isNaN(parsedCreated) ? currentTime : parsedCreated;
  const diffMs = Math.max(0, currentTime - createdTime);
  const elapsedHours = Math.round((diffMs / (1000 * 60 * 60)) * 10) / 10;
  const remainingHours = Math.round((targetHours - elapsedHours) * 10) / 10;

  const validFirstResponse = ticket?.first_human_response_at && !isNaN(new Date(ticket.first_human_response_at).getTime());
  const firstResponse = validFirstResponse ? (ticket.first_human_response_at || null) : null;
  const isClosed = ticket?.status === 'resolved' || ticket?.status === 'closed';

  let status: SlaStatus;
  if (firstResponse) {
    status = 'responded';
  } else if (isClosed) {
    status = 'closed';
  } else if (elapsedHours >= targetHours) {
    status = 'overdue';
  } else if (elapsedHours >= warningHours) {
    status = 'approaching_target';
  } else {
    status = 'within_target';
  }

  return {
    status,
    elapsedHours,
    remainingHours,
    warningThresholdHours: warningHours,
    targetHours,
    hasResponded: !!firstResponse,
    isOverdue: status === 'overdue',
    isApproaching: status === 'approaching_target',
    firstHumanResponseAt: firstResponse,
    createdAt: ticket.created_at,
    isAutomatedReminderActive: false,
    disclaimer: 'Calculated dynamically from database timestamps. Automated background reminders are not active (no background scheduler configured).',
  };
}
