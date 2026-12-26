import { Trophy } from 'lucide-react';
import type { AuthUser, LeaderboardEntry } from '../types/cricket.ts';

interface LeaderboardViewProps {
  leaderboard: LeaderboardEntry[];
  currentUser: AuthUser | null;
}

export function LeaderboardView({ leaderboard, currentUser }: LeaderboardViewProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display-athletic text-3xl font-bold text-white tracking-wide">
            Prediction Leaderboard
          </h2>
          <p className="text-sm text-slate-400 mt-0.5">
            Live rankings updated automatically after every settled over
          </p>
        </div>
        <div className="text-xs text-slate-400 font-mono tabular-nums">
          Exact +10 · Adjacent +3 · Miss 0
        </div>
      </div>

      <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] overflow-hidden">
        {leaderboard.length === 0 ? (
          <div className="p-12 text-center">
            <Trophy className="h-8 w-8 text-slate-600 mx-auto mb-3" />
            <div className="text-sm font-medium text-slate-200">No settled predictions yet</div>
            <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
              Submit a prediction for the upcoming over. Rankings appear here as soon as an over finishes.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#1C2940] text-xs text-slate-400">
                  <th className="text-left font-medium px-5 py-3 w-16">Rank</th>
                  <th className="text-left font-medium px-3 py-3">Fan</th>
                  <th className="text-right font-medium px-3 py-3">Predictions</th>
                  <th className="text-right font-medium px-3 py-3">Exact</th>
                  <th className="text-right font-medium px-3 py-3">Adjacent</th>
                  <th className="text-right font-medium px-3 py-3 hidden sm:table-cell">Accuracy</th>
                  <th className="text-right font-medium px-5 py-3">Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#152033]">
                {leaderboard.map((entry) => {
                  const isMe = currentUser?.id === entry.userId;
                  return (
                    <tr
                      key={entry.userId}
                      className={
                        isMe
                          ? 'bg-[#A3FF12]/8 hover:bg-[#A3FF12]/12 transition-colors'
                          : 'hover:bg-[#0F1728]/70 transition-colors'
                      }
                    >
                      <td className="px-5 py-3.5 font-mono font-semibold tabular-nums text-white">
                        {entry.rank === 1 ? (
                          <span className="text-[#A3FF12]">#1</span>
                        ) : (
                          `#${entry.rank}`
                        )}
                      </td>
                      <td className="px-3 py-3.5 font-medium text-white">
                        {entry.displayName}
                        {isMe ? (
                          <span className="text-xs text-[#A3FF12] ml-2 font-normal">You</span>
                        ) : null}
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono text-slate-300 tabular-nums">
                        {entry.predictionsCount}
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono text-[#A3FF12] tabular-nums">
                        {entry.exactHits}
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono text-amber-300 tabular-nums">
                        {entry.adjacentHits}
                      </td>
                      <td className="px-3 py-3.5 text-right font-mono text-slate-300 tabular-nums hidden sm:table-cell">
                        {entry.accuracyPercent.toFixed(0)}%
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono font-bold text-white tabular-nums">
                        {entry.totalPoints}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
