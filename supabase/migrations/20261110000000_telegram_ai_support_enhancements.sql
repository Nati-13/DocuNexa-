-- ==============================================================================
-- DocuNexa Migration: Telegram AI Assistant & Structured Support Ticket Enhancements
-- Migration: 20261110000000_telegram_ai_support_enhancements.sql
-- ==============================================================================

-- 1. Safely add category, ticket_status, metadata, and resolved_at to telegram_support_tickets
ALTER TABLE IF EXISTS public.telegram_support_tickets
  ADD COLUMN IF NOT EXISTS category TEXT,
  ADD COLUMN IF NOT EXISTS ticket_status TEXT DEFAULT 'open' CHECK (ticket_status IN ('open', 'in_progress', 'resolved', 'closed')),
  ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;

-- 2. Indexes for efficient lookup and admin inbox filtering
CREATE INDEX IF NOT EXISTS idx_tg_tickets_category ON public.telegram_support_tickets(category);
CREATE INDEX IF NOT EXISTS idx_tg_tickets_ticket_status ON public.telegram_support_tickets(ticket_status);

-- 3. Ensure service_role has full management permissions
GRANT ALL ON TABLE public.telegram_support_tickets TO service_role;

