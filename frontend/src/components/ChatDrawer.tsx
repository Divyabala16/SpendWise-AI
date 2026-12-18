import React, { useEffect, useState } from 'react';
import { Bot, ExternalLink, Send, ShieldAlert, X } from 'lucide-react';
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
    <div className="fixed inset-0 z-50 flex justify-end bg-[#0B1F3A]/40">
      <div className="flex h-full w-full max-w-lg flex-col border-l border-[#DCE3EE] bg-[#FFFFFF] shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#DCE3EE] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0F7A55] text-white">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#0B1F3A]">Ask SpendWise AI</h2>
              <p className="text-xs text-[#0B1F3A]/70">
                {geminiConfigured
                  ? 'Gemini AI + Verified Backend Calculations'
                  : 'Deterministic Mode (Gemini API key not configured)'}
              </p>
              {activeSession && (
                <p className="text-[11px] font-medium text-[#0F7A55]">
                  Dataset: {activeSession.session_name} ({activeSession.data_source})
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#0B1F3A]/70 hover:bg-[#F7F9FC]"
            aria-label="Close SpendWise AI assistant"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Safety Notice */}
        <div className="border-b border-[#DCE3EE] bg-[#F7F9FC] px-5 py-2.5 text-xs text-[#0B1F3A]/80">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0 text-[#0F7A55]" />
            <span>
              Do not share Aadhaar, PAN, OTPs, UPI PINs, or passwords. Calculations run on verified backend formulas.
            </span>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {messages.length === 0 && (
            <div className="space-y-3">
              <p className="text-sm text-[#0B1F3A]/80">
                Ask simple questions about your household cash flow, goals, purchase affordability, or official Indian
                savings schemes.
              </p>
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-[#0B1F3A]/60">Suggested questions</p>
                {SUGGESTED_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => handleSend(q)}
                    className="block w-full rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] px-3 py-2 text-left text-xs font-medium text-[#0B1F3A] hover:border-[#0F7A55]"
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
              className={`rounded-xl border p-3.5 text-sm ${
                msg.role === 'user'
                  ? 'ml-8 border-[#0F7A55]/30 bg-[#F7F9FC] text-[#0B1F3A]'
                  : 'mr-4 border-[#DCE3EE] bg-[#FFFFFF] text-[#0B1F3A]'
              }`}
            >
              <div className="mb-1 flex items-center justify-between text-xs font-semibold text-[#0B1F3A]/60">
                <span>
                  {msg.role === 'user'
                    ? 'You'
                    : msg.geminiActive
                    ? `SpendWise AI (${msg.modelUsed || 'Gemini'})`
                    : 'SpendWise AI (Deterministic Fallback)'}
                </span>
                {msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0 && (
                  <span>Tools: {msg.toolCalls.join(', ')}</span>
                )}
              </div>
              {msg.role === 'assistant' ? (
                <SafeMarkdown content={msg.content} />
              ) : (
                <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
              )}

              {msg.citations && msg.citations.length > 0 && (
                <div className="mt-3 border-t border-[#DCE3EE] pt-2.5">
                  <p className="mb-1.5 text-xs font-semibold text-[#0B1F3A]/70">Official Sources & Check Dates</p>
                  <ul className="space-y-1.5">
                    {msg.citations.map((c) => (
                      <li key={c.slug} className="text-xs text-[#0B1F3A]/80">
                        <a
                          href={c.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-[#0F7A55] underline"
                        >
                          {c.title}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                        <span className="ml-1.5 text-[#0B1F3A]/60">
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
            <div className="rounded-xl border border-[#DCE3EE] bg-[#F7F9FC] p-3 text-xs text-[#0B1F3A]/70">
              Checking household ledger and official sources...
            </div>
          )}

          {error && (
            <div className="space-y-2 rounded-lg border border-[#B91C1C] bg-[#FFFFFF] p-3 text-xs text-[#B91C1C]">
              <p>{error}</p>
              {lastFailedPrompt && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => handleSend(lastFailedPrompt)}
                    className="btn-secondary px-2.5 py-1 text-[11px] text-[#0B1F3A]"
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
                    className="text-[11px] font-semibold text-[#0F7A55] underline"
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
          className="border-t border-[#DCE3EE] p-4"
        >
          <div className="flex gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about your cash flow, EMIs, goals, or schemes..."
              className="input-field flex-1"
              disabled={!householdId || sending}
            />
            <button type="submit" disabled={!householdId || sending || !input.trim()} className="btn-primary px-4 py-2">
              <Send className="h-4 w-4" />
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
