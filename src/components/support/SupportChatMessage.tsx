'use client';

import React from 'react';
import Link from 'next/link';
import { Bot, User, Wrench, ExternalLink, LifeBuoy } from 'lucide-react';
import { VerifiedToolSummary } from '@/lib/knowledge/supportKnowledge';

export interface ChatMessageData {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  recommendedTools?: VerifiedToolSummary[];
  suggestsHumanHandoff?: boolean;
  timestamp?: string;
  isError?: boolean;
}

interface SupportChatMessageProps {
  message: ChatMessageData;
  onOfferHandoff?: () => void;
  onCloseWidget?: () => void;
}

export const SupportChatMessage: React.FC<SupportChatMessageProps> = ({
  message,
  onOfferHandoff,
  onCloseWidget,
}) => {
  const isUser = message.role === 'user';
  const isSystem = message.role === 'system';

  if (isSystem) {
    return (
      <div className="py-2 text-center text-[11px] text-muted font-medium">
        <span className="px-3 py-1 rounded-full bg-surface border border-border">
          {message.content}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`flex items-start gap-2.5 ${
        isUser ? 'flex-row-reverse' : 'flex-row'
      } animate-in fade-in duration-150`}
    >
      {/* Avatar */}
      <div
        className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-xs shadow-xs ${
          isUser
            ? 'bg-brand text-brand-fg'
            : message.isError
            ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
            : 'bg-brand-50 dark:bg-brand-950/60 text-brand border border-border'
        }`}
        aria-hidden="true"
      >
        {isUser ? <User size={14} /> : <Bot size={14} />}
      </div>

      {/* Bubble */}
      <div className={`max-w-[82%] space-y-2`}>
        <div
          className={`p-3 text-xs leading-relaxed rounded-lg ${
            isUser
              ? 'bg-brand text-brand-fg rounded-tr-none'
              : message.isError
              ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800/60 rounded-tl-none'
              : 'bg-surface text-ink border border-border shadow-xs rounded-tl-none'
          }`}
        >
          {/* Format content paragraphs */}
          <div className="whitespace-pre-wrap break-words">{message.content}</div>

          {/* Recommended Tool Cards */}
          {message.recommendedTools && message.recommendedTools.length > 0 && (
            <div className="mt-3 pt-2.5 border-t border-border/80 space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted flex items-center gap-1">
                <Wrench size={11} className="text-brand" /> Recommended Tool:
              </span>
              <div className="space-y-1">
                {message.recommendedTools.map((tool) => (
                  <Link
                    key={tool.id}
                    href={tool.relativeUrl}
                    onClick={() => onCloseWidget && onCloseWidget()}
                    className="group flex items-center justify-between p-2 rounded-md bg-paper hover:bg-brand-50 dark:hover:bg-brand-950/40 border border-border hover:border-brand/40 transition-colors text-ink cursor-pointer"
                  >
                    <div>
                      <div className="font-bold text-[11px] group-hover:text-brand flex items-center gap-1">
                        {tool.name} <ExternalLink size={10} className="text-muted group-hover:text-brand" />
                      </div>
                      <p className="text-[10px] text-muted line-clamp-1">
                        {tool.description}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Human Handoff Quick Action Button */}
          {message.suggestsHumanHandoff && onOfferHandoff && (
            <div className="mt-3 pt-2 border-t border-border/80">
              <button
                type="button"
                onClick={onOfferHandoff}
                className="w-full py-1.5 px-2.5 rounded-md bg-brand-50 hover:bg-brand-100 dark:bg-brand-950/60 dark:hover:bg-brand-900/60 text-brand font-semibold text-[11px] border border-border flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <LifeBuoy size={12} />
                <span>Connect with Human Support</span>
              </button>
            </div>
          )}
        </div>

        {/* Timestamp */}
        {message.timestamp && (
          <span
            className={`block text-[9px] text-muted px-1 ${
              isUser ? 'text-right' : 'text-left'
            }`}
          >
            {message.timestamp}
          </span>
        )}
      </div>
    </div>
  );
};
