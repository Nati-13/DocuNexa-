'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import {
  LifeBuoy,
  X,
  RotateCcw,
  Send,
  MessageSquare,
  ExternalLink,
  ChevronDown,
  Sparkles,
  Info,
  ShieldCheck,
} from 'lucide-react';
import { TELEGRAM_BOT_HANDLE, TELEGRAM_BOT_URL } from '@/lib/telegram/constants';
import {
  StartingQuestion,
  resolveSupportToolRecommendations,
  VerifiedToolSummary,
  buildOfflineSupportAnswer,
} from '@/lib/knowledge/supportKnowledge';
import { SupportChatMessage, ChatMessageData } from './SupportChatMessage';
import { SupportChatSuggestions } from './SupportChatSuggestions';
import { SupportChatInput } from './SupportChatInput';
import { SupportHandoffDialog } from './SupportHandoffDialog';
import { useAccessibleDialog } from '@/lib/a11y/useAccessibleDialog';

interface SupportChatWidgetProps {
  isOpen: boolean;
  onClose: () => void;
}

const INITIAL_WELCOME_MESSAGE: ChatMessageData = {
  id: 'welcome-msg',
  role: 'assistant',
  content:
    "Hi! I'm the DocuNexa verified support guide. I can help you find a PDF tool, understand common workflows, and connect you with human support. How can I help?",
  timestamp: 'Just now',
};

export const SupportChatWidget: React.FC<SupportChatWidgetProps> = ({ isOpen, onClose }) => {
  const [messages, setMessages] = useState<ChatMessageData[]>([INITIAL_WELCOME_MESSAGE]);
  const [isLoading, setIsLoading] = useState(false);
  const [isHandoffOpen, setIsHandoffOpen] = useState(false);
  const [activeLanguage, setActiveLanguage] = useState<'en' | 'am' | 'om' | 'ti'>('en');

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const dialogRef = useAccessibleDialog<HTMLDivElement>({
    isOpen,
    isSuspended: isHandoffOpen,
    onClose,
    lockScroll: false,
  });

  // Auto-scroll message list on new messages
  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
    }
  }, [messages, isLoading]);

  // Handle Escape key to close panel
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen && !isHandoffOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isHandoffOpen, onClose]);

  if (!isOpen) return null;

  const handleResetConversation = () => {
    setMessages([
      {
        ...INITIAL_WELCOME_MESSAGE,
        id: `welcome-${Date.now()}`,
      },
    ]);
  };

  const handleSendMessage = async (text: string) => {
    const userMsg: ChatMessageData = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setIsLoading(true);

    // Extract recent conversational history (max 4 turns)
    const recentHistory = messages
      .filter((m) => m.role === 'user' || m.role === 'assistant')
      .slice(-4)
      .map((m) => ({
        role: m.role as 'user' | 'assistant',
        content: m.content,
      }));

    let preserveApiErrorMessage = false;
    try {
      const res = await fetch('/api/ai/support-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          history: recentHistory,
          language: activeLanguage,
        }),
      });

      const data = await res.json().catch(() => null);

      if (!res.ok) {
        // Keep the service's explicit validation errors visible. For temporary
        // outages or disabled AI, fall back to the offline, source-checked guide.
        if (res.status === 503 || res.status === 429 || res.status >= 500 ||
            data?.error === 'AI_SUPPORT_UNAVAILABLE') {
          const offline = buildOfflineSupportAnswer(text, activeLanguage);
          const fallbackMsg: ChatMessageData = {
            id: `assistant-${Date.now()}`,
            role: 'assistant',
            content: `Online support is temporarily unavailable. Here is the verified offline guide:\n\n${offline.reply}`,
            recommendedTools: offline.recommendedTools.slice(0, 2),
            suggestsHumanHandoff: offline.suggestsHumanHandoff,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          };
          setMessages((prev) => [...prev, fallbackMsg]);
          return;
        }

        preserveApiErrorMessage = true;
        throw new Error(data?.message || data?.error || 'Failed to receive support answer.');
      }

      if (typeof data?.reply !== 'string' || !data.reply.trim()) {
        throw new Error('The support service returned an empty response.');
      }

      // Use only exact, published tool slugs returned by the server-side validator.
      const tools: VerifiedToolSummary[] = resolveSupportToolRecommendations(data.recommendedTools, text);

      const assistantMsg: ChatMessageData = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        content: data.reply,
        recommendedTools: tools.slice(0, 2),
        suggestsHumanHandoff: Boolean(data.suggestsHumanHandoff),
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) => [...prev, assistantMsg]);
    } catch (error: unknown) {
      if (preserveApiErrorMessage) {
        const errorMsg: ChatMessageData = {
          id: `error-${Date.now()}`,
          role: 'assistant',
          content: error instanceof Error ? error.message : 'The support request could not be completed.',
          isError: true,
          suggestsHumanHandoff: true,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        };
        setMessages((prev) => [...prev, errorMsg]);
        return;
      }

      // Fetch/network/response failures should not strand visitors with a raw
      // browser error. Offer the deterministic offline guide and its escalation.
      const offline = buildOfflineSupportAnswer(text, activeLanguage);
      const fallbackMsg: ChatMessageData = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        content: `Online support could not be reached. Here is the verified offline guide:\n\n${offline.reply}`,
        recommendedTools: offline.recommendedTools.slice(0, 2),
        suggestsHumanHandoff: offline.suggestsHumanHandoff,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, fallbackMsg]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSelectStartingQuestion = (item: StartingQuestion) => {
    handleSendMessage(item.question);
  };

  const getRecentTranscript = (): string => {
    return messages
      .slice(-6)
      .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
      .join('\n');
  };

  const handleTicketCreated = (ticketRef: string) => {
    const confirmationMsg: ChatMessageData = {
      id: `sys-${Date.now()}`,
      role: 'system',
      content: `Human support ticket created: #${ticketRef}`,
    };
    setMessages((prev) => [...prev, confirmationMsg]);
  };

  return (
    <>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="DocuNexa Verified Support Guide"
        className="fixed bottom-6 right-6 z-40 w-[calc(100vw-3rem)] sm:w-96 max-h-[85vh] h-[540px] flex flex-col rounded-xl bg-surface border border-border shadow-2xl overflow-hidden print:hidden animate-in fade-in slide-in-from-bottom-4 duration-200"
      >
        {/* Panel Header */}
        <div className="p-3.5 bg-paper border-b border-border flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-brand-50 dark:bg-brand-950/60 text-brand flex items-center justify-center border border-border">
              <LifeBuoy size={16} />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-xs text-ink">DocuNexa Support</span>
                <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-semibold bg-brand-50 dark:bg-brand-950/80 text-brand border border-border">
                  Verified Guide
                </span>
              </div>
              <p className="text-[10px] text-muted leading-tight">Verified help with human handoff</p>
            </div>
          </div>

          {/* Header Controls */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleResetConversation}
              className="p-1 rounded-md text-muted hover:text-ink hover:bg-surface transition-colors cursor-pointer"
              title="Reset conversation"
              aria-label="Reset conversation"
            >
              <RotateCcw size={13} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded-md text-muted hover:text-ink hover:bg-surface transition-colors cursor-pointer"
              title="Close support chat"
              aria-label="Close support chat"
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Channel Navigation Links */}
        <div className="px-3 py-1.5 bg-surface border-b border-border text-[10px] flex items-center justify-between text-muted">
          <div className="flex items-center gap-3">
            <Link
              href="/support"
              onClick={onClose}
              className="hover:text-brand flex items-center gap-1 transition-colors"
            >
              <MessageSquare size={11} />
              <span>Web Ticket</span>
            </Link>
            <a
              href={TELEGRAM_BOT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-sky-600 flex items-center gap-1 transition-colors"
            >
              <ExternalLink size={10} />
              <span>{TELEGRAM_BOT_HANDLE}</span>
            </a>
          </div>

          <button
            type="button"
            onClick={() => setIsHandoffOpen(true)}
            className="font-semibold text-brand hover:underline cursor-pointer"
          >
            Talk to Human
          </button>
        </div>

        {/* Message Stream */}
        <div
          ref={scrollContainerRef}
          role="log"
          aria-live="polite"
          className="flex-1 overflow-y-auto p-3 space-y-3 bg-paper/50"
        >
          {messages.map((msg) => (
            <SupportChatMessage
              key={msg.id}
              message={msg}
              onOfferHandoff={() => setIsHandoffOpen(true)}
              onCloseWidget={onClose}
            />
          ))}

          {/* Show Starting Questions on initial step */}
          {messages.length === 1 && (
            <div className="pt-1">
              <SupportChatSuggestions
                onSelectQuestion={handleSelectStartingQuestion}
                disabled={isLoading}
              />
            </div>
          )}

          {/* Loading Indicator */}
          {isLoading && (
            <div className="flex items-center gap-2 text-xs text-muted p-2 animate-pulse">
              <div className="w-2 h-2 rounded-full bg-brand" />
              <div className="w-2 h-2 rounded-full bg-brand/70" />
              <div className="w-2 h-2 rounded-full bg-brand/40" />
              <span className="text-[11px] ml-1">Checking verified help...</span>
            </div>
          )}
        </div>

        {/* Input Form */}
        <SupportChatInput onSendMessage={handleSendMessage} isLoading={isLoading} />
      </div>

      {/* Human Support Handoff Modal */}
      <SupportHandoffDialog
        isOpen={isHandoffOpen}
        onClose={() => setIsHandoffOpen(false)}
        recentConversationTranscript={getRecentTranscript()}
        onTicketCreated={handleTicketCreated}
      />
    </>
  );
};
