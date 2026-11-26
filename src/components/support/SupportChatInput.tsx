'use client';

import React, { useState, useRef, useEffect } from 'react';
import { Send, Loader2 } from 'lucide-react';

interface SupportChatInputProps {
  onSendMessage: (text: string) => void;
  isLoading: boolean;
  disabled?: boolean;
}

export const SupportChatInput: React.FC<SupportChatInputProps> = ({
  onSendMessage,
  isLoading,
  disabled = false,
}) => {
  const [input, setInput] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const maxChars = 500;

  useEffect(() => {
    if (!isLoading && !disabled && textareaRef.current) {
      textareaRef.current.focus();
    }
  }, [isLoading, disabled]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanText = input.trim();
    if (!cleanText || isLoading || disabled || cleanText.length > maxChars) return;

    onSendMessage(cleanText);
    setInput('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit(e);
    }
  };

  const remainingChars = maxChars - input.length;
  const isOverLimit = remainingChars < 0;

  return (
    <form onSubmit={handleSubmit} className="p-3 border-t border-border bg-surface">
      <div className="relative flex items-end gap-2 rounded-lg border border-border focus-within:border-brand focus-within:ring-1 focus-within:ring-brand bg-paper p-2 transition-all">
        <textarea
          ref={textareaRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Ask a question about DocuNexa PDF tools..."
          disabled={isLoading || disabled}
          rows={2}
          maxLength={maxChars + 10}
          className="w-full bg-transparent text-xs text-ink placeholder:text-muted focus:outline-hidden resize-none leading-relaxed disabled:opacity-50"
          aria-label="Ask DocuNexa support assistant"
        />

        <div className="flex flex-col items-end gap-1 shrink-0">
          <button
            type="submit"
            disabled={!input.trim() || isLoading || disabled || isOverLimit}
            aria-label="Send message"
            className="w-8 h-8 rounded-md bg-brand hover:bg-brand/90 disabled:bg-slate-200 dark:disabled:bg-slate-800 text-brand-fg disabled:text-slate-400 flex items-center justify-center transition-colors cursor-pointer disabled:cursor-not-allowed shadow-xs"
          >
            {isLoading ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Send size={14} />
            )}
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between mt-1 px-1 text-[10px] text-muted">
        <span>Press Enter to send (Shift+Enter for newline)</span>
        <span className={isOverLimit ? 'text-red-500 font-bold' : ''}>
          {input.length}/{maxChars}
        </span>
      </div>
    </form>
  );
};
