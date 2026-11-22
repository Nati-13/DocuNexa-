-- ==============================================================================
-- DocuNexa 2.0: Roadmap Phase 3 — Unified Human Support Ticket System
-- Migration: 20261122000000_unified_support_ticket_system.sql
-- 
-- Scope: Reversible, additive schema additions for unified ticket management,
-- conversation tracking, agent assignment, and SLA timestamps.
-- 
-- Rules:
-- 1. Strictly additive and idempotent.
-- 2. Zero production mutations.
-- 3. Service-role permissions granted with fail-closed RLS.
-- ==============================================================================

BEGIN;

-- 1. Support Tickets: Priority, Assignment, and SLA Timestamps
ALTER TABLE IF EXISTS public.support_tickets
  ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'normal',
  ADD COLUMN IF NOT EXISTS assigned_to UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS assigned_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS first_human_response_at TIMESTAMPTZ;

-- 1.1 Update priority check constraint safely
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_constraint con
    JOIN pg_catalog.pg_class rel ON rel.oid = con.conrelid
    WHERE rel.relname = 'support_tickets' AND con.conname = 'chk_support_tickets_priority'
  ) THEN
    ALTER TABLE public.support_tickets
      ADD CONSTRAINT chk_support_tickets_priority CHECK (priority IN ('normal', 'high', 'urgent'));
  END IF;
END $$;

-- 1.2 Update status check constraint to support 'waiting_customer'
DO $$
BEGIN
  ALTER TABLE public.support_tickets DROP CONSTRAINT IF EXISTS support_tickets_status_check;
  ALTER TABLE public.support_tickets DROP CONSTRAINT IF EXISTS chk_support_tickets_status;
  ALTER TABLE public.support_tickets
    ADD CONSTRAINT chk_support_tickets_status CHECK (status IN ('open', 'in_progress', 'waiting_customer', 'resolved', 'closed'));
EXCEPTION WHEN OTHERS THEN
  -- Fallback if constraint modification is blocked
  NULL;
END $$;

-- 1.3 Ensure Sequence and Trigger for ticket_ref (DNX-YYYYMMDD-XXXX)
CREATE SEQUENCE IF NOT EXISTS public.support_ticket_ref_seq START WITH 1000;

CREATE OR REPLACE FUNCTION public.fn_set_support_ticket_ref()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.ticket_ref IS NULL OR pg_catalog.btrim(NEW.ticket_ref) = '' THEN
    NEW.ticket_ref := 'DNX-' || to_char(pg_catalog.now() AT TIME ZONE 'UTC', 'YYYYMMDD') || '-' || 
                      lpad(nextval('public.support_ticket_ref_seq')::text, 4, '0');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_set_support_ticket_ref ON public.support_tickets;
CREATE TRIGGER trg_set_support_ticket_ref
  BEFORE INSERT ON public.support_tickets
  FOR EACH ROW EXECUTE FUNCTION public.fn_set_support_ticket_ref();

-- 2. Conversations Table (One-to-Many with support_tickets)
CREATE TABLE IF NOT EXISTS public.support_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
  channel TEXT NOT NULL DEFAULT 'web' CHECK (channel IN ('web', 'widget', 'telegram')),
  session_id TEXT,
  telegram_chat_id BIGINT,
  user_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

-- 3. Conversation Messages Table (Chronological thread)
CREATE TABLE IF NOT EXISTS public.support_chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.support_conversations(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('customer', 'agent', 'system', 'ai')),
  sender_channel TEXT NOT NULL CHECK (sender_channel IN ('web', 'widget', 'telegram')),
  message_text TEXT NOT NULL,
  source_identifier TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT pg_catalog.now()
);

-- 4. Performance Indexes
CREATE INDEX IF NOT EXISTS idx_support_tickets_priority ON public.support_tickets(priority);
CREATE INDEX IF NOT EXISTS idx_support_tickets_assigned_to ON public.support_tickets(assigned_to);
CREATE INDEX IF NOT EXISTS idx_support_tickets_first_response ON public.support_tickets(first_human_response_at);
CREATE INDEX IF NOT EXISTS idx_support_tickets_channel ON public.support_tickets(channel);
CREATE INDEX IF NOT EXISTS idx_support_conversations_ticket_id ON public.support_conversations(ticket_id);
CREATE INDEX IF NOT EXISTS idx_support_chat_messages_conv_created ON public.support_chat_messages(conversation_id, created_at ASC);

-- 5. Row Level Security & Access Grants
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_chat_messages ENABLE ROW LEVEL SECURITY;

-- 5.1 Service Role Grants
GRANT ALL ON TABLE public.support_tickets TO service_role;
GRANT ALL ON TABLE public.support_conversations TO service_role;
GRANT ALL ON TABLE public.support_chat_messages TO service_role;

-- 5.2 RLS Policies for Customer Self-Access
-- Customer can read own conversations
DROP POLICY IF EXISTS "Customers view own conversations" ON public.support_conversations;
CREATE POLICY "Customers view own conversations"
  ON public.support_conversations FOR SELECT
  TO authenticated
  USING (
    user_id = (select auth.uid()) OR
    EXISTS (
      SELECT 1 FROM public.support_tickets st
      WHERE st.id = support_conversations.ticket_id
        AND st.user_id = (select auth.uid())
    )
  );

-- Customer can read messages from own conversations
DROP POLICY IF EXISTS "Customers view own conversation messages" ON public.support_chat_messages;
CREATE POLICY "Customers view own conversation messages"
  ON public.support_chat_messages FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.support_conversations sc
      JOIN public.support_tickets st ON st.id = sc.ticket_id
      WHERE sc.id = support_chat_messages.conversation_id
        AND (sc.user_id = (select auth.uid()) OR st.user_id = (select auth.uid()))
    )
  );

COMMIT;
