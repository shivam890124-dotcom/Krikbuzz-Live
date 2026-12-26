import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Send, ShieldAlert } from 'lucide-react';
import type { AuthUser, ChatMessageRecord } from '../types/cricket.ts';
import { api, ApiError } from '../lib/api.ts';

interface FanChatViewProps {
  matchId: string;
  user: AuthUser | null;
  messages: ChatMessageRecord[];
  onMessageAccepted: (msg: ChatMessageRecord) => void;
  onRequestAuth: () => void;
}

export function FanChatView({
  matchId,
  user,
  messages,
  onMessageAccepted,
  onRequestAuth,
}: FanChatViewProps) {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [alert, setAlert] = useState<{ kind: 'rate' | 'mod' | 'err'; text: string } | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequestAuth();
      return;
    }
    const trimmed = input.trim();
    if (!trimmed) return;

    setSending(true);
    setAlert(null);
    try {
      const res = await api.sendChat(matchId, trimmed);
      onMessageAccepted(res.message);
      setInput('');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 429) {
          setAlert({ kind: 'rate', text: err.message });
        } else if (err.status === 422) {
          setAlert({ kind: 'mod', text: err.message });
        } else {
          setAlert({ kind: 'err', text: err.message });
        }
      } else {
        setAlert({ kind: 'err', text: 'Could not send message.' });
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display-athletic text-3xl font-bold text-white tracking-wide">
            Fan Chat
          </h2>
          <p className="text-sm text-slate-400 mt-0.5">
            Real-time match room · Automated moderation · Limit 5 messages per 10 seconds
          </p>
        </div>
        <div className="text-xs font-mono text-slate-400 tabular-nums">
          {messages.length} messages
        </div>
      </div>

      <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] flex flex-col h-[520px] overflow-hidden">
        {/* Message Feed */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center text-slate-400 text-sm">
              <p className="text-slate-200 font-medium">Match chat is quiet</p>
              <p className="text-xs text-slate-400 mt-1">
                Start the conversation with fellow fans watching live.
              </p>
            </div>
          ) : (
            messages.map((m) => {
              const isOwn = user?.id === m.userId;
              const time = new Date(m.createdAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              });
              return (
                <div
                  key={m.id}
                  className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}
                >
                  <div className="flex items-center gap-2 text-xs text-slate-400 mb-1">
                    <span className={m.userRole === 'admin' ? 'text-[#A3FF12] font-medium' : 'text-slate-300 font-medium'}>
                      {m.userDisplayName}
                    </span>
                    {m.userRole === 'admin' && (
                      <span className="text-[11px] text-[#A3FF12]/80">Admin</span>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{time}</span>
                  </div>
                  <div
                    className={`max-w-[82%] rounded-lg px-3.5 py-2.5 text-sm leading-relaxed border ${
                      isOwn
                        ? 'bg-[#A3FF12]/12 border-[#A3FF12]/35 text-white'
                        : 'bg-[#0F1728] border-[#1C2940] text-slate-100'
                    }`}
                  >
                    {m.message}
                  </div>
                </div>
              );
            })
          )}
          <div ref={bottomRef} />
        </div>

        {/* Error / Moderation Feedback */}
        {alert && (
          <div
            className={`mx-4 mb-3 flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-xs font-medium ${
              alert.kind === 'rate'
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
            }`}
          >
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>{alert.text}</span>
          </div>
        )}

        {/* Composer */}
        <form onSubmit={handleSubmit} className="border-t border-[#1C2940] p-4 bg-[#090F1A] flex items-center gap-3">
          {!user ? (
            <button
              type="button"
              onClick={onRequestAuth}
              className="w-full py-2.5 rounded-lg bg-[#A3FF12] text-[#060A12] text-sm font-semibold hover:bg-[#93EA0D] transition-colors cursor-pointer"
            >
              Sign In to Join Fan Chat
            </button>
          ) : (
            <>
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                maxLength={400}
                placeholder="Share your reaction to the last ball..."
                className="flex-1 rounded-lg border border-[#1C2940] bg-[#0F1728] px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-[#A3FF12]"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#A3FF12] text-[#060A12] text-sm font-semibold hover:bg-[#93EA0D] transition-colors disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Send className="h-4 w-4" />
                <span>Send</span>
              </button>
            </>
          )}
        </form>
      </div>
    </div>
  );
}
