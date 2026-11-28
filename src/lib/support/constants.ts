import type { SupportCategory, SupportPriority, SupportStatus } from '@/lib/supabase/types';
export { SLA_REMINDER_DISCLAIMER } from './sla';

export const SUPPORT_CATEGORIES: readonly SupportCategory[] = [
  'Account',
  'Payments',
  'PDF Tools',
  'Coupon',
  'Bug Report',
  'Other',
] as const;

export const SUPPORT_PRIORITIES: readonly SupportPriority[] = [
  'normal',
  'high',
  'urgent',
] as const;

export const SUPPORT_STATUSES: readonly SupportStatus[] = [
  'open',
  'in_progress',
  'waiting_customer',
  'resolved',
  'closed',
] as const;

export interface SupportTicketInput {
  name: string;
  email: string;
  category: SupportCategory;
  subject: string;
  message: string;
  priority?: SupportPriority;
  userId?: string | null;
  channel?: 'web' | 'widget' | 'telegram';
}

export interface SupportValidationResult {
  valid: boolean;
  error?: string;
  sanitized?: SupportTicketInput;
}

export interface SupportMessageInput {
  messageText: string;
  senderRole?: 'customer' | 'agent' | 'system';
  senderChannel?: 'web' | 'widget' | 'telegram';
}

export interface SupportMessageValidationResult {
  valid: boolean;
  error?: string;
  sanitized?: {
    messageText: string;
    senderRole: 'customer' | 'agent' | 'system';
    senderChannel: 'web' | 'widget' | 'telegram';
  };
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

/**
 * Validates and sanitizes a support ticket submission.
 */
export function validateSupportTicketInput(input: any): SupportValidationResult {
  if (!input || typeof input !== 'object') {
    return { valid: false, error: 'Invalid submission data.' };
  }

  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  const category = input.category as SupportCategory;
  const subject = typeof input.subject === 'string' ? input.subject.trim() : '';
  const message = typeof input.message === 'string' ? input.message.trim() : '';
  const userId = typeof input.userId === 'string' ? input.userId : null;
  
  let priority: SupportPriority = 'normal';
  if (input.priority && SUPPORT_PRIORITIES.includes(input.priority)) {
    priority = input.priority;
  }

  const channel: 'web' | 'widget' | 'telegram' =
    input.channel === 'telegram' ? 'telegram' : input.channel === 'widget' ? 'widget' : 'web';

  if (!name || name.length < 2 || name.length > 100) {
    return { valid: false, error: 'Please enter a name between 2 and 100 characters.' };
  }

  if (!email || !isValidEmail(email)) {
    return { valid: false, error: 'Please provide a valid email address so we can reply.' };
  }

  if (!SUPPORT_CATEGORIES.includes(category)) {
    return {
      valid: false,
      error: `Invalid category. Please select one of: ${SUPPORT_CATEGORIES.join(', ')}.`,
    };
  }

  if (!subject || subject.length < 3 || subject.length > 200) {
    return { valid: false, error: 'Please enter a subject between 3 and 200 characters.' };
  }

  if (!message || message.length < 10 || message.length > 5000) {
    return { valid: false, error: 'Message must be between 10 and 5,000 characters.' };
  }

  return {
    valid: true,
    sanitized: {
      name,
      email,
      category,
      subject,
      message,
      priority,
      userId,
      channel,
    },
  };
}

/**
 * Validates and sanitizes a support chat message.
 */
export function validateSupportMessageInput(input: any): SupportMessageValidationResult {
  if (!input || typeof input !== 'object') {
    return { valid: false, error: 'Invalid message payload.' };
  }

  const text = typeof input.messageText === 'string'
    ? input.messageText.trim()
    : typeof input.message === 'string'
    ? input.message.trim()
    : '';

  if (!text || text.length < 1 || text.length > 5000) {
    return { valid: false, error: 'Message must be between 1 and 5,000 characters.' };
  }

  const role = input.senderRole === 'agent' ? 'agent' : input.senderRole === 'system' ? 'system' : 'customer';
  const channel = input.senderChannel === 'telegram' ? 'telegram' : input.senderChannel === 'widget' ? 'widget' : 'web';

  return {
    valid: true,
    sanitized: {
      messageText: text,
      senderRole: role,
      senderChannel: channel,
    },
  };
}
