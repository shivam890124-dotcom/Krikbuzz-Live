import { useState } from 'react';
import { CheckCircle2, Lock } from 'lucide-react';
import type {
  AuthUser,
  MatchDetailResponse,
  PredictionBucket,
  PredictionRecord,
} from '../types/cricket.ts';
import { api, ApiError } from '../lib/api.ts';

interface PredictionsViewProps {
  matchId: string;
  detail: MatchDetailResponse;
  user: AuthUser | null;
  myPredictions: PredictionRecord[];
  onRefreshPredictions: () => void;
  onRequestAuth: () => void;
}

const BUCKETS: Array<{ value: PredictionBucket; label: string; desc: string }> = [
  { value: '0-5', label: '0–5 runs', desc: 'Quiet over or wicket pressure' },
  { value: '6-10', label: '6–10 runs', desc: 'Balanced rotation and a boundary' },
  { value: '11+', label: '11+ runs', desc: 'Big attacking over' },
];

export function PredictionsView({
  matchId,
  detail,
  user,
  myPredictions,
  onRefreshPredictions,
  onRequestAuth,
}: PredictionsViewProps) {
  const [selectedBucket, setSelectedBucket] = useState<PredictionBucket>('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const win = detail.predictionWindow;
  const alreadyPredictedForWindow = myPredictions.some(
    (p) =>
      p.inningsNumber === win.inningsNumber && p.overNumber === win.targetOverNumber,
  );

  const handleSubmit = async () => {
    if (!user) {
      onRequestAuth();
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await api.placePrediction(
        matchId,
        selectedBucket,
        win.inningsNumber,
        win.targetOverNumber,
      );
      setFeedback({
        type: 'ok',
        text: `Prediction saved: ${selectedBucket} runs for Over ${win.displayOver} (Innings ${win.inningsNumber}).`,
      });
      onRefreshPredictions();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to submit prediction.';
      setFeedback({ type: 'err', text: msg });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display-athletic text-3xl font-bold text-white tracking-wide">
            Next-Over Predictions
          </h2>
          <p className="text-sm text-slate-400 mt-0.5">
            Predict total runs scored in Over {win.displayOver} · Exact 10 pts · Adjacent 3 pts · Miss 0 pts
          </p>
        </div>
        <div className="text-xs font-mono text-slate-300 tabular-nums">
          Current: Over {win.currentOverNumber + 1}.{win.ballsInCurrentOver}
        </div>
      </div>

      {/* Prediction Card */}
      <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h3 className="text-base font-semibold text-white">
              Innings {win.inningsNumber} · Over {win.displayOver}
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">{win.note}</p>
          </div>

          {win.isLocked ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300">
              <Lock className="h-3.5 w-3.5" />
              Locked
            </span>
          ) : alreadyPredictedForWindow ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A3FF12]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Submitted
            </span>
          ) : (
            <span className="text-xs font-medium text-[#A3FF12]">Window Open</span>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {BUCKETS.map((b) => {
            const active = selectedBucket === b.value;
            return (
              <button
                key={b.value}
                type="button"
                disabled={win.isLocked || alreadyPredictedForWindow}
                onClick={() => setSelectedBucket(b.value)}
                className={`text-left rounded-lg border p-4 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  active
                    ? 'border-[#A3FF12] bg-[#A3FF12]/10'
                    : 'border-[#1C2940] bg-[#0F1728] hover:border-[#2C4062]'
                }`}
              >
                <div className="font-mono text-xl font-semibold text-white tabular-nums">
                  {b.label}
                </div>
                <div className="text-xs text-slate-400 mt-1">{b.desc}</div>
              </button>
            );
          })}
        </div>

        {feedback && (
          <div
            className={`mt-4 rounded-lg border px-4 py-2.5 text-sm ${
              feedback.type === 'ok'
                ? 'border-[#A3FF12]/40 bg-[#A3FF12]/10 text-[#A3FF12]'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-400">
            One prediction per user per innings per over. Settled automatically when the over ends.
          </div>

          {!user ? (
            <button
              type="button"
              onClick={onRequestAuth}
              className="px-5 py-2.5 rounded-lg bg-[#A3FF12] text-[#060A12] text-sm font-semibold hover:bg-[#93EA0D] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In to Predict
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSubmit}
              disabled={submitting || win.isLocked || alreadyPredictedForWindow}
              className="px-5 py-2.5 rounded-lg bg-[#A3FF12] text-[#060A12] text-sm font-semibold hover:bg-[#93EA0D] transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
            >
              {submitting
                ? 'Saving...'
                : alreadyPredictedForWindow
                  ? 'Already Submitted'
                  : `Lock ${selectedBucket} for Over ${win.displayOver}`}
            </button>
          )}
        </div>
      </div>

      {/* Personal History */}
      <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1C2940] flex items-center justify-between">
          <h3 className="font-display-athletic text-xl font-bold text-white tracking-wide">
            Your Prediction History
          </h3>
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            {myPredictions.length} entries
          </span>
        </div>

        {!user ? (
          <div className="p-8 text-center text-sm text-slate-400">
            Sign in to view your prediction history and earned points.
          </div>
        ) : myPredictions.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-400">
            You haven&apos;t made a prediction in this match yet. Pick a bucket for Over {win.displayOver} above.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#1C2940] text-xs text-slate-400">
                  <th className="text-left font-medium px-5 py-3">Innings / Over</th>
                  <th className="text-left font-medium px-3 py-3">Your Pick</th>
                  <th className="text-left font-medium px-3 py-3">Actual</th>
                  <th className="text-left font-medium px-3 py-3">Status</th>
                  <th className="text-right font-medium px-5 py-3">Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#152033]">
                {myPredictions.map((p) => (
                  <tr key={p.id} className="hover:bg-[#0F1728]/60">
                    <td className="px-5 py-3 font-mono text-slate-200 tabular-nums">
                      Inn {p.inningsNumber} · Ov {p.displayOver}
                    </td>
                    <td className="px-3 py-3 font-mono font-semibold text-white">
                      {p.bucket}
                    </td>
                    <td className="px-3 py-3 font-mono text-slate-300 tabular-nums">
                      {p.result
                        ? `${p.result.actualRuns} (${p.result.actualBucket})`
                        : 'Pending'}
                    </td>
                    <td className="px-3 py-3 text-xs">
                      {p.result ? (
                        <span
                          className={
                            p.result.outcome === 'exact'
                              ? 'text-[#A3FF12] font-medium'
                              : p.result.outcome === 'adjacent'
                                ? 'text-amber-300 font-medium'
                                : 'text-slate-400'
                          }
                        >
                          {p.result.outcome === 'exact'
                            ? 'Exact match'
                            : p.result.outcome === 'adjacent'
                              ? 'Adjacent'
                              : 'Missed'}
                        </span>
                      ) : (
                        <span className="text-slate-400 capitalize">{p.status}</span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-right font-mono font-semibold tabular-nums text-white">
                      {p.result ? `+${p.result.points}` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
