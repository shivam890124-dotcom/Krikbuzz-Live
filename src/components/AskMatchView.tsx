import { useState, type FormEvent } from 'react';
import { Send } from 'lucide-react';
import type { AskMatchResponse } from '../types/cricket.ts';
import { api, ApiError } from '../lib/api.ts';

interface AskMatchViewProps {
  matchId: string;
}

const SUGGESTED_QUESTIONS = [
  'What is the current score?',
  'Who is the top scorer?',
  'Which bowler has taken the most wickets?',
  'What happened in the last over?',
  'How many wickets have fallen?',
  'How many extras have been conceded?',
];

export function AskMatchView({ matchId }: AskMatchViewProps) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<AskMatchResponse[]>([]);

  const submitQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.askMatch(matchId, trimmed);
      setHistory((prev) => [res, ...prev]);
      setQuestion('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to reach match analytics.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitQuestion(question);
  };

  const latestFacts = history[0]?.verifiedFacts ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display-athletic text-3xl font-bold text-white tracking-wide">
          Ask the Match AI
        </h2>
        <p className="text-sm text-slate-400 mt-0.5">
          Every number is verified from PostgreSQL deliveries first — Gemini explains only verified facts and refuses unanswerable questions.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main Q&A Column */}
        <div className="lg:col-span-8 space-y-5">
          <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] p-5">
            <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                maxLength={300}
                placeholder="Ask about score, top scorer, wickets, last over..."
                className="flex-1 rounded-lg border border-[#1C2940] bg-[#0F1728] px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-[#A3FF12]"
              />
              <button
                type="submit"
                disabled={loading || !question.trim()}
                className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#A3FF12] text-[#060A12] text-sm font-semibold hover:bg-[#93EA0D] transition-colors disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Send className="h-4 w-4" />
                <span>{loading ? 'Checking...' : 'Ask'}</span>
              </button>
            </form>

            <div className="mt-4 flex flex-wrap gap-2">
              {SUGGESTED_QUESTIONS.map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={loading}
                  onClick={() => void submitQuestion(q)}
                  className="px-3 py-1.5 rounded-md border border-[#1C2940] bg-[#0F1728] text-xs text-slate-300 hover:text-white hover:border-[#2F4364] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {q}
                </button>
              ))}
            </div>

            {error && (
              <div className="mt-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
                {error}
              </div>
            )}
          </div>

          <div className="space-y-4">
            {history.length === 0 ? (
              <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] p-8 text-center text-sm text-slate-400">
                Select a quick question above or type your own to query the live verified scoreboard.
              </div>
            ) : (
              history.map((item, idx) => (
                <article
                  key={`${item.question}-${idx}`}
                  className="rounded-xl border border-[#1C2940] bg-[#0B111E] p-5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-white">{item.question}</h3>
                    <span
                      className={`text-xs font-medium ${
                        item.refused ? 'text-amber-300' : 'text-[#A3FF12]'
                      }`}
                    >
                      {item.refused
                        ? 'Refused · Out of scope'
                        : item.source === 'gemini'
                          ? 'Grounded · Gemini'
                          : 'Verified Stats'}
                    </span>
                  </div>
                  <p className="text-sm text-slate-200 leading-relaxed">{item.answer}</p>
                </article>
              ))
            )}
          </div>
        </div>

        {/* Verified Facts Panel */}
        <aside className="lg:col-span-4 rounded-xl border border-[#1C2940] bg-[#0B111E] p-5">
          <h3 className="font-display-athletic text-xl font-bold text-white tracking-wide mb-3">
            Verified Source Facts
          </h3>
          {latestFacts.length === 0 ? (
            <p className="text-xs text-slate-400 leading-relaxed">
              When you ask a question, the exact database-computed statistics supplied to Gemini appear here so every figure can be cross-checked.
            </p>
          ) : (
            <dl className="divide-y divide-[#152033] text-xs">
              {latestFacts.map((fact) => (
                <div key={fact.label} className="py-2.5 flex flex-col gap-0.5">
                  <dt className="text-slate-400">{fact.label}</dt>
                  <dd className="font-mono text-slate-100 tabular-nums">{fact.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </aside>
      </div>
    </div>
  );
}
