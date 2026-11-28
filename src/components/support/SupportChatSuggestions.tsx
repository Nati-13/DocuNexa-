'use client';

import React from 'react';
import { Sparkles, ArrowRight } from 'lucide-react';
import { SUPPORT_STARTING_QUESTIONS, StartingQuestion } from '@/lib/knowledge/supportKnowledge';

interface SupportChatSuggestionsProps {
  onSelectQuestion: (question: StartingQuestion) => void;
  disabled?: boolean;
}

export const SupportChatSuggestions: React.FC<SupportChatSuggestionsProps> = ({
  onSelectQuestion,
  disabled = false,
}) => {
  return (
    <div className="space-y-2 p-3 rounded-lg bg-surface/80 border border-border">
      <div className="flex items-center gap-1.5 text-[11px] font-bold text-muted uppercase tracking-wider">
        <Sparkles size={12} className="text-brand" />
        <span>Suggested Questions</span>
      </div>

      <div className="grid grid-cols-1 gap-1.5">
        {SUPPORT_STARTING_QUESTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            disabled={disabled}
            onClick={() => onSelectQuestion(item)}
            className="w-full text-left p-2 rounded-md bg-paper hover:bg-brand-50 dark:hover:bg-brand-950/40 border border-border hover:border-brand/30 transition-all text-[11px] font-medium text-ink flex items-center justify-between group disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <span className="line-clamp-1">{item.question}</span>
            <ArrowRight
              size={11}
              className="text-muted group-hover:text-brand group-hover:translate-x-0.5 transition-all shrink-0 ml-2"
            />
          </button>
        ))}
      </div>
    </div>
  );
};
