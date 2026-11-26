'use client';

import React, { useState } from 'react';
import { usePathname } from 'next/navigation';
import { LifeBuoy, MessageSquare, ChevronUp } from 'lucide-react';
import { SupportChatWidget } from './SupportChatWidget';

export const FloatingSupportButton: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const pathname = usePathname();

  // Hide on admin portal to keep admin space distraction-free
  if (pathname.startsWith('/admin')) {
    return null;
  }

  return (
    <>
      {/* Support Chat Widget Panel */}
      <SupportChatWidget isOpen={isOpen} onClose={() => setIsOpen(false)} />

      {/* Floating Action Launcher Button */}
      {!isOpen && (
        <div className="fixed bottom-6 right-6 z-40 print:hidden">
          <button
            onClick={() => setIsOpen(true)}
            aria-label="DocuNexa Support Chat"
            aria-expanded={isOpen}
            className="group relative flex items-center gap-2 px-4 py-3 rounded-full bg-brand hover:bg-brand/90 active:bg-brand text-brand-fg shadow-lg shadow-brand/20 hover:shadow-brand/30 transition-all hover:scale-105 cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-brand focus:ring-offset-2 border border-border"
          >
            <span className="flex items-center justify-center">
              <LifeBuoy size={18} className="animate-pulse" />
            </span>
            <span className="text-xs font-bold tracking-wide hidden sm:inline">
              Support
            </span>
            <span className="w-2 h-2 rounded-full bg-emerald-400 absolute top-2 right-2 ring-2 ring-brand" />
          </button>
        </div>
      )}
    </>
  );
};
