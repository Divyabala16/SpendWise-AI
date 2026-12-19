import React, { useEffect, useRef, useState } from 'react';
import { Bot, ExternalLink, Send, ShieldAlert, X } from 'lucide-react';
import { api } from '../lib/api';
import type {
  AnalysisSessionSummary,
  MainTab,
  ProactiveSuggestion,
  RulebookDecisionMetadata,
  SourceCitation,
} from '../types/finance';
import { SafeMarkdown } from './SafeMarkdown';

interface ChatItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: SourceCitation[];
  toolCalls?: string[];
  safetyNotices?: string[];
  geminiActive?: boolean;
  modelUsed?: string | null;
  decisionMetadata?: RulebookDecisionMetadata | null;
  proactiveSuggestions?: ProactiveSuggestion[];
}

interface ChatDrawerProps {
  open: boolean;
  onClose: () => void;
  householdId: string | null;
  activeSession?: AnalysisSessionSummary | null;
  geminiConfigured: boolean;
  activePage?: MainTab;
}

const SUGGESTED_QUESTIONS = [
  'I am new to family finances. Where should we start?',
  'How much money is left this month after my expenses, EMIs, and bills?',
  'What is an emergency fund and how much should we keep?',
  'What are my expenses for the last 5 months?',
  'How are my savings goals progressing right now?',
  'Which Indian government schemes might our household qualify for?',
];

export const ChatDrawer: React.FC<ChatDrawerProps> = ({
  open,
  onClose,
  householdId,
  activeSession,
  geminiConfigured,
  activePage,
}) => {
  const [messages, setMessages] = useState<ChatItem[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setMessages([]);
    setSessionId(null);
    setError(null);
    setLastFailedPrompt(null);
  }, [activeSession?.session_id]);

  // Accessible Escape close & initial input focus when opening
  useEffect(() => {
    if (!open) return;
    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 50);
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const handleSend = async (promptText?: string) => {
    const text = (promptText ?? input).trim();
    if (!text || !householdId || sending) return;

    setError(null);
    setLastFailedPrompt(null);
    const tempUserId = `u-${Date.now()}`;
    setMessages((prev) => {
      const lastMsg = prev[prev.length - 1];
      if (lastMsg && lastMsg.role === 'user' && lastMsg.content === text) {
        return prev;
      }
      return [...prev, { id: tempUserId, role: 'user', content: text }];
    });
    if (!promptText) setInput('');
    setSending(true);

    try {
      const res = await api.sendChatMessage(householdId, {
        session_id: sessionId,
        analysis_session_id: activeSession?.session_id || null,
        message: text,
      });
      setSessionId(res.session_id);
      setMessages((prev) => [
        ...prev,
        {
          id: res.assistant_message_id,
          role: 'assistant',
          content: res.reply,
          citations: res.citations,
          toolCalls: res.tool_calls_used,
          safetyNotices: res.safety_notices,
          geminiActive: res.gemini_active,
          modelUsed: res.model_used,
          decisionMetadata: res.decision_metadata ?? null,
          proactiveSuggestions: res.proactive_suggestions ?? [],
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send message. Please retry.');
      setLastFailedPrompt(text);
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#0F172A]/40 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="SpendWise AI Assistant"
        className="flex h-full w-full max-w-lg flex-col border-l border-[#24372E] bg-[#0B1411] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#24372E] bg-[#0B1411] px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#16C79A]/40 bg-[#16C79A]/15 text-[#16C79A]">
              <Bot className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#E7F0EA]">SpendWise AI</h2>
              <p className="text-xs text-[#91A49A]">
                {geminiConfigured
                  ? 'Rulebook First + Gemini AI Fallback & Verified Calculations'
                  : 'Rulebook Verified Mode (Deterministic Calculations)'}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {activeSession && (
                  <span className="inline-flex items-center rounded-full border border-[#1F3D31] bg-[#142921] px-2.5 py-0.5 text-[11px] font-semibold text-[#16C79A]">
                    Dataset: {activeSession.session_name}
                  </span>
                )}
                {activePage && (
                  <span className="inline-flex items-center rounded-full border border-[#24372E] bg-[#172720] px-2.5 py-0.5 text-[11px] text-[#91A49A]">
                    {activePage}
                  </span>
                )}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#91A49A] hover:bg-[#172720] hover:text-[#E7F0EA]"
            aria-label="Close SpendWise AI assistant"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Safety Notice */}
        <div className="border-b border-[#24372E] bg-[#121E19] px-5 py-2.5 text-xs text-[#91A49A]">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0 text-[#16C79A]" aria-hidden="true" />
            <span>
              Never share Aadhaar, PAN, OTPs, UPI PINs, or passwords.
            </span>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 space-y-4 overflow-y-auto bg-[#080F0D] p-5">
          {messages.length === 0 && (
            <div className="space-y-3">
              <div className="card-surface p-4">
                <p className="text-sm font-semibold text-[#E7F0EA]">Ask in plain words</p>
                <p className="mt-1 text-xs leading-relaxed text-[#91A49A]">
                  Ask about money left, expenses, bills, goals, forecasts, or official schemes.
                </p>
              </div>
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#66796F]">Suggested questions</p>
                {SUGGESTED_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => handleSend(q)}
                    className="block min-h-[40px] w-full rounded-lg border border-[#24372E] bg-[#121E19] px-3.5 py-2.5 text-left text-xs font-medium text-[#E7F0EA] transition-colors hover:border-[#16C79A]/50 hover:bg-[#172720]"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`rounded-xl border p-4 text-sm ${
                msg.role === 'user'
                  ? 'ml-8 border-[#16C79A]/35 bg-[#142921] text-[#E7F0EA]'
                  : 'mr-4 border-[#24372E] bg-[#121E19] text-[#E7F0EA]'
              }`}
            >
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-[#91A49A]">
                <span className={msg.role === 'user' ? 'text-[#16C79A]' : 'text-[#E7F0EA]'}>
                  {msg.role === 'user'
                    ? 'You'
                    : msg.geminiActive
                    ? `SpendWise AI (${msg.decisionMetadata?.decision === 'C' ? 'Gemini Fallback' : msg.modelUsed || 'Gemini'})`
                    : msg.decisionMetadata
                    ? `SpendWise AI (Rulebook ${msg.decisionMetadata.matched_rule_ids.join(', ') || msg.decisionMetadata.decision})`
                    : 'SpendWise AI (Rulebook Verified)'}
                </span>
                {msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0 && (
                  <span className="rounded-full border border-[#24372E] bg-[#172720] px-2 py-0.5 text-[10px] font-medium text-[#91A49A]">
                    Tools: {msg.toolCalls.join(', ')}
                  </span>
                )}
              </div>
              {msg.role === 'assistant' ? (
                <SafeMarkdown content={msg.content} />
              ) : (
                <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
              )}

              {msg.role === 'assistant' &&
                msg.proactiveSuggestions &&
                msg.proactiveSuggestions.length > 0 && (
                  <div className="mt-3 border-t border-[#24372E] pt-2.5">
                    <p className="mb-1.5 text-[11px] font-semibold text-[#91A49A]">
                      Helpful Next Topics
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {msg.proactiveSuggestions.map((s) => (
                        <button
                          key={s.opportunity_id}
                          type="button"
                          onClick={() => handleSend(s.prompt)}
                          disabled={sending}
                          title={s.reason}
                          className="rounded-full border border-[#24372E] bg-[#172720] px-2.5 py-1 text-[11px] font-medium text-[#16C79A] transition-colors hover:border-[#16C79A]/50 hover:bg-[#142921] disabled:opacity-50"
                        >
                          {s.title}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

              {msg.citations && msg.citations.length > 0 && (
                <div className="mt-3 border-t border-[#24372E] pt-2.5">
                  <p className="mb-1.5 text-xs font-semibold text-[#91A49A]">Official Sources &amp; Check Dates</p>
                  <ul className="space-y-1.5">
                    {msg.citations.map((c) => (
                      <li key={c.slug} className="text-xs text-[#E7F0EA]">
                        <a
                          href={c.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-[#16C79A] underline"
                        >
                          {c.title}
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>
                        <span className="ml-1.5 text-[#66796F]">
                          ({c.authority} · Checked: {c.last_checked_at})
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ))}

          {sending && (
            <div role="status" className="card-surface p-3 text-xs text-[#91A49A]">
              Checking household records and official sources...
            </div>
          )}

          {error && (
            <div role="alert" className="space-y-2.5 rounded-lg border border-[#E47777]/40 bg-[#E47777]/10 p-3.5 text-xs text-[#E47777]">
              <p className="font-medium">{error}</p>
              {lastFailedPrompt && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => handleSend(lastFailedPrompt)}
                    className="btn-secondary px-3 py-2 text-xs"
                  >
                    Retry Request
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInput(lastFailedPrompt);
                      setError(null);
                      setLastFailedPrompt(null);
                    }}
                    className="min-h-[38px] px-2 text-xs font-semibold text-[#16C79A] underline"
                  >
                    Edit Question
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="border-t border-[#24372E] bg-[#0B1411] p-4"
          style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 0px))' }}
        >
          <div className="flex gap-2">
            <label htmlFor="spendwise-chat-input" className="sr-only">
              Ask SpendWise AI a question
            </label>
            <input
              ref={inputRef}
              id="spendwise-chat-input"
              type="text"
              className="input-field flex-1"
              placeholder="Ask about expenses, money left, goals, or schemes..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={sending || !householdId}
            />
            <button
              type="submit"
              disabled={sending || !input.trim() || !householdId}
              className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-sm"
              aria-label="Send message"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              <span>Send</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
