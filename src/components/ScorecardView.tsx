import { useState } from 'react';
import type { MatchDetailResponse } from '../types/cricket.ts';

interface ScorecardViewProps {
  detail: MatchDetailResponse;
}

export function ScorecardView({ detail }: ScorecardViewProps) {
  const [selectedInnings, setSelectedInnings] = useState<number>(detail.match.currentInnings);

  const inningsData =
    detail.innings.find((i) => i.inningsNumber === selectedInnings) ?? detail.innings[0];

  if (!inningsData) {
    return (
      <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] p-8 text-center text-slate-400">
        Scorecard data is not available yet.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display-athletic text-3xl font-bold text-white tracking-wide">
            Match Scorecard
          </h2>
          <p className="text-sm text-slate-400 mt-0.5">
            Calculated strictly from verified stored deliveries · {detail.match.venue}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0F1728] border border-[#1C2940]">
          {detail.innings.map((inn) => (
            <button
              key={inn.inningsNumber}
              type="button"
              onClick={() => setSelectedInnings(inn.inningsNumber)}
              className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedInnings === inn.inningsNumber
                  ? 'bg-[#A3FF12] text-[#060A12]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              Innings {inn.inningsNumber} · {inn.battingTeam.split(' ')[0]}
            </button>
          ))}
        </div>
      </div>

      {/* Summary Banner */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 rounded-xl border border-[#1C2940] bg-[#0B111E] p-5">
        <div>
          <div className="text-xs text-slate-400">Total Score</div>
          <div className="font-mono text-2xl font-semibold text-white tabular-nums mt-1">
            {inningsData.runs}/{inningsData.wickets}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-400">Overs</div>
          <div className="font-mono text-2xl font-semibold text-white tabular-nums mt-1">
            {inningsData.overs}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-400">Run Rate</div>
          <div className="font-mono text-2xl font-semibold text-[#A3FF12] tabular-nums mt-1">
            {inningsData.runRate.toFixed(2)}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-400">Extras</div>
          <div className="font-mono text-2xl font-semibold text-white tabular-nums mt-1">
            {inningsData.extras.total}
            <span className="text-xs font-normal text-slate-400 ml-2">
              wd {inningsData.extras.wides} · nb {inningsData.extras.noBalls}
            </span>
          </div>
        </div>
      </div>

      {/* Batting Table */}
      <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1C2940] flex items-center justify-between">
          <h3 className="font-display-athletic text-xl font-bold text-white tracking-wide">
            Batting · {inningsData.battingTeam}
          </h3>
          <span className="text-xs text-slate-400 font-mono tabular-nums">
            {inningsData.legalBalls} legal balls
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#1C2940] text-xs text-slate-400">
                <th className="text-left font-medium px-5 py-3">Batter</th>
                <th className="text-left font-medium px-3 py-3 hidden sm:table-cell">Dismissal</th>
                <th className="text-right font-medium px-3 py-3">R</th>
                <th className="text-right font-medium px-3 py-3">B</th>
                <th className="text-right font-medium px-3 py-3">4s</th>
                <th className="text-right font-medium px-3 py-3">6s</th>
                <th className="text-right font-medium px-5 py-3">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#152033]">
              {inningsData.batting.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-6 text-center text-slate-500">
                    No batting entries yet for this innings.
                  </td>
                </tr>
              ) : (
                inningsData.batting.map((b) => (
                  <tr key={b.name} className="hover:bg-[#0F1728]/70 transition-colors">
                    <td className="px-5 py-3 font-medium text-white whitespace-nowrap">
                      {b.name}
                      {b.isOnStrike ? <span className="text-[#A3FF12] ml-1">*</span> : null}
                      <div className="text-xs text-slate-400 font-normal sm:hidden">
                        {b.dismissal}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-slate-400 hidden sm:table-cell">{b.dismissal}</td>
                    <td className="px-3 py-3 text-right font-mono font-semibold text-white tabular-nums">
                      {b.runs}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-slate-300 tabular-nums">
                      {b.balls}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-slate-300 tabular-nums">
                      {b.fours}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-slate-300 tabular-nums">
                      {b.sixes}
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-slate-300 tabular-nums">
                      {b.strikeRate.toFixed(1)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-5 py-3 border-t border-[#1C2940] text-xs text-slate-400 flex flex-wrap items-center justify-between gap-2">
          <span>
            Extras: <strong className="text-white font-mono">{inningsData.extras.total}</strong>{' '}
            (w {inningsData.extras.wides}, nb {inningsData.extras.noBalls}, b{' '}
            {inningsData.extras.byes}, lb {inningsData.extras.legByes})
          </span>
          <span className="font-mono text-slate-300 tabular-nums">
            Total: {inningsData.runs}/{inningsData.wickets} ({inningsData.overs} ov)
          </span>
        </div>
      </div>

      {/* Bowling Table */}
      <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1C2940]">
          <h3 className="font-display-athletic text-xl font-bold text-white tracking-wide">
            Bowling · {inningsData.bowlingTeam}
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#1C2940] text-xs text-slate-400">
                <th className="text-left font-medium px-5 py-3">Bowler</th>
                <th className="text-right font-medium px-3 py-3">O</th>
                <th className="text-right font-medium px-3 py-3">M</th>
                <th className="text-right font-medium px-3 py-3">R</th>
                <th className="text-right font-medium px-3 py-3">W</th>
                <th className="text-right font-medium px-3 py-3 hidden sm:table-cell">WD</th>
                <th className="text-right font-medium px-3 py-3 hidden sm:table-cell">NB</th>
                <th className="text-right font-medium px-5 py-3">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#152033]">
              {inningsData.bowling.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-6 text-center text-slate-500">
                    No bowling spells recorded yet.
                  </td>
                </tr>
              ) : (
                inningsData.bowling.map((bw) => (
                  <tr key={bw.name} className="hover:bg-[#0F1728]/70 transition-colors">
                    <td className="px-5 py-3 font-medium text-white whitespace-nowrap">
                      {bw.name}
                      {bw.isCurrentBowler ? <span className="text-[#A3FF12] ml-1">*</span> : null}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-slate-300 tabular-nums">
                      {bw.overs}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-slate-300 tabular-nums">
                      {bw.maidens}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-slate-300 tabular-nums">
                      {bw.runsConceded}
                    </td>
                    <td className="px-3 py-3 text-right font-mono font-semibold text-[#A3FF12] tabular-nums">
                      {bw.wickets}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-slate-400 tabular-nums hidden sm:table-cell">
                      {bw.wides}
                    </td>
                    <td className="px-3 py-3 text-right font-mono text-slate-400 tabular-nums hidden sm:table-cell">
                      {bw.noBalls}
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-slate-300 tabular-nums">
                      {bw.economy.toFixed(2)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Fall of Wickets */}
      {inningsData.fallOfWickets.length > 0 && (
        <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] p-5">
          <h3 className="font-display-athletic text-xl font-bold text-white tracking-wide mb-3">
            Fall of Wickets
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2 text-sm">
            {inningsData.fallOfWickets.map((fow) => (
              <div
                key={fow.wicketNumber}
                className="flex items-baseline justify-between gap-2 py-1.5 border-b border-[#152033]"
              >
                <span className="text-slate-200 truncate">
                  <span className="font-mono text-rose-300 mr-1.5">
                    {fow.runs}-{fow.wicketNumber}
                  </span>
                  {fow.player}
                </span>
                <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0">
                  {fow.overs} ov
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
