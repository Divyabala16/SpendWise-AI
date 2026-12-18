import React, { useEffect, useState } from 'react';
import { Bot, ExternalLink, Send, ShieldAlert, Sparkles, X } from 'lucide-react';
import { api } from '../lib/api';
import type { AnalysisSessionSummary, SourceCitation } from '../types/finance';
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
}

interface ChatDrawerProps {
  open: boolean;
  onClose: () => void;
  householdId: string | null;
  activeSession?: AnalysisSessionSummary | null;
  geminiConfigured: boolean;
  queuedPrompt?: string | null;
  onConsumeQueuedPrompt?: () => void;
}

const SUGGESTED_QUESTIONS = [
  'What is my total monthly income and available balance after commitments?',
  'Why is my financial stability assessment at its current score, and what can improve it?',
  'What are my future 12-month expense and savings projections?',
  'Which official portals list government schemes for senior citizens?',
];

export const ChatDrawer: React.FC<ChatDrawerProps> = ({
  open,
  onClose,
  householdId,
  activeSession,
  geminiConfigured,
  queuedPrompt,
  onConsumeQueuedPrompt,
}) => {
  const [messages, setMessages] = useState<ChatItem[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);

  useEffect(() => {
    setMessages([]);
    setSessionId(null);
    setError(null);
    setLastFailedPrompt(null);
  }, [activeSession?.session_id]);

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
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send message. Please retry.');
      setLastFailedPrompt(text);
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    if (open && queuedPrompt && householdId && !sending) {
      const q = queuedPrompt.trim();
      onConsumeQueuedPrompt?.();
      if (q) {
        void handleSend(q);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, queuedPrompt, householdId]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#0F172A]/40 backdrop-blur-[1px]">
      <div className="flex h-full w-full max-w-xl flex-col border-l border-[#E2E8F0] bg-[#FFFFFF] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] bg-gradient-to-r from-[#FFFFFF] to-[#F5F7FF] px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#4F46E5] text-white shadow-sm">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-[#0F172A]">Ask SpendWise AI</h2>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF2FF] px-2 py-0.5 text-[10px] font-semibold text-[#3730A3]">
                  <Sparkles className="h-3 w-3" />
                  {geminiConfigured ? 'Gemini + Verified Tools' : 'Deterministic Mode'}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#475569]">
                {geminiConfigured
                  ? 'Gemini AI + Verified Backend Calculations'
                  : 'Deterministic Mode (Gemini API key not configured)'}
              </p>
              {activeSession && (
                <p className="mt-1 inline-flex items-center rounded-full bg-[#ECFDF5] px-2.5 py-0.5 text-[11px] font-semibold text-[#059669]">
                  Dataset: {activeSession.session_name} ({activeSession.data_source})
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
            aria-label="Close SpendWise AI assistant"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Safety Notice */}
        <div className="border-b border-[#E2E8F0] bg-[#F8FAFC] px-5 py-2.5 text-xs text-[#475569]">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0 text-[#059669]" />
            <span>
              Do not share Aadhaar, PAN, OTPs, UPI PINs, or passwords. Calculations run on verified backend formulas.
            </span>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 space-y-4 overflow-y-auto bg-[#F5F7FB]/50 p-5">
          {messages.length === 0 && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-4">
                <p className="text-sm font-semibold text-[#0F172A]">How can I help with your household finances?</p>
                <p className="mt-1 text-xs leading-relaxed text-[#475569]">
                  Ask plain-language questions about your active cash flow, monthly expenses, savings goals, purchase
                  affordability, Chronos-Bolt projections, or official Indian savings schemes.
                </p>
              </div>
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">Suggested Questions</p>
                {SUGGESTED_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => handleSend(q)}
                    className="block w-full rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] px-3.5 py-2.5 text-left text-xs font-medium text-[#0F172A] transition hover:border-[#4F46E5] hover:bg-[#F8FAFF]"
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
              className={`rounded-2xl p-4 text-sm shadow-sm ${
                msg.role === 'user'
                  ? 'ml-10 border border-[#C7D2FE] bg-[#EEF2FF] text-[#0F172A]'
                  : 'mr-4 border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A]'
              }`}
            >
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-[#64748B]">
                <span className={msg.role === 'user' ? 'text-[#3730A3]' : 'text-[#0F172A]'}>
                  {msg.role === 'user'
                    ? 'You'
                    : msg.geminiActive
                    ? `SpendWise AI (${msg.modelUsed || 'Gemini'})`
                    : 'SpendWise AI (Deterministic Fallback)'}
                </span>
                {msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0 && (
                  <span className="rounded-full bg-[#F8FAFC] px-2 py-0.5 text-[10px] font-medium text-[#475569] ring-1 ring-[#E2E8F0]">
                    Tools: {msg.toolCalls.join(', ')}
                  </span>
                )}
              </div>
              {msg.role === 'assistant' ? (
                <SafeMarkdown content={msg.content} />
              ) : (
                <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
              )}

              {msg.citations && msg.citations.length > 0 && (
                <div className="mt-3 border-t border-[#E2E8F0] pt-2.5">
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">
                    Official Sources &amp; Check Dates
                  </p>
                  <ul className="space-y-1.5">
                    {msg.citations.map((c) => (
                      <li key={c.slug} className="text-xs text-[#475569]">
                        <a
                          href={c.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-[#4F46E5] underline"
                        >
                          {c.title}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                        <span className="ml-1.5 text-[#64748B]">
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
            <div className="flex items-center gap-2 rounded-xl border border-[#DDE5F4] bg-[#FFFFFF] px-4 py-3 text-xs text-[#475569]">
              <span className="h-2 w-2 animate-pulse rounded-full bg-[#4F46E5]" />
              <span>Analyzing verified household data and official sources...</span>
            </div>
          )}

          {error && (
            <div className="space-y-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-xs text-[#B91C1C]">
              <p className="font-medium">{error}</p>
              {lastFailedPrompt && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => handleSend(lastFailedPrompt)}
                    className="btn-secondary px-3 py-1 text-[11px] text-[#0F172A]"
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
                    className="text-[11px] font-semibold text-[#4F46E5] underline"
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
          className="border-t border-[#E2E8F0] bg-[#FFFFFF] p-4"
        >
          <div className="flex gap-2">
            <input
              type="text"
              className="input-field flex-1"
              placeholder="Ask about your cash flow, EMIs, goals, or forecasts..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={sending || !householdId}
            />
            <button
              type="submit"
              disabled={sending || !input.trim() || !householdId}
              className="btn-indigo inline-flex items-center gap-1.5 px-4 py-2 text-sm"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
