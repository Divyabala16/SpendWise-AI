import { forwardRef } from 'react';
import { Bot } from 'lucide-react';

interface FloatingAIAssistantProps {
  isOpen: boolean;
  onOpen: () => void;
}

/**
 * Global floating AI assistant trigger (50px circular Bank Navy launcher).
 * Mounted once in App.tsx so it stays accessible across all six main tabs,
 * sits cleanly above mobile bottom navigation, and opens the existing ChatDrawer.
 */
export const FloatingAIAssistant = forwardRef<HTMLButtonElement, FloatingAIAssistantProps>(
  ({ isOpen, onOpen }, ref) => {
    if (isOpen) return null;

    return (
      <div
        className="group fixed bottom-20 right-4 z-40 sm:bottom-6 sm:right-6"
        style={{ marginBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        {/* Accessible hover/focus tooltip without permanent side clutter */}
        <span
          role="tooltip"
          className="pointer-events-none absolute right-14 top-1/2 -translate-y-1/2 whitespace-nowrap rounded-lg border border-[#24372E] bg-[#121E19] px-2.5 py-1 text-xs font-medium text-[#E7F0EA] opacity-0 shadow-lg transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
        >
          Ask SpendWise
        </span>

        <button
          ref={ref}
          type="button"
          onClick={onOpen}
          aria-label="Ask SpendWise"
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          title="Ask SpendWise"
          className="flex h-[50px] w-[50px] items-center justify-center rounded-full border border-[#16C79A]/50 bg-[#121E19] text-[#16C79A] shadow-xl transition-colors hover:border-[#16C79A] hover:bg-[#172720] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#16C79A]"
        >
          <Bot className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
    );
  }
);

FloatingAIAssistant.displayName = 'FloatingAIAssistant';
