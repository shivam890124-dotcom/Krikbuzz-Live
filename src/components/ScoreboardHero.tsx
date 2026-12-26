import { useState } from 'react';
import { Radio, RefreshCw } from 'lucide-react';
import type { BallRecord, MatchDetailResponse } from '../types/cricket.ts';
import { BallBadge } from './BallBadge.tsx';

interface ScoreboardHeroProps {
  detail: MatchDetailResponse;
  wsConnected: boolean;
  latestBall: BallRecord | null;
  ballFlashKey: number;
  onSelectTab: (tab: 'scorecard' | 'commentary' | 'predictions' | 'ask') => void;
}

const HERO_STADIUM_URL = '/src/assets/images/hero_stadium_night_1798217735450.jpg';

export function ScoreboardHero({
  detail,
  wsConnected,
  latestBall,
  ballFlashKey,
  onSelectTab,
}: ScoreboardHeroProps) {
  const [imgError, setImgError] = useState(false);
  const { match, activeInnings } = detail;

  const isChasing = activeInnings?.target !== null && activeInnings?.target !== undefined;
  const runsNeeded =
    isChasing && activeInnings ? Math.max(0, activeInnings.target! - activeInnings.runs) : 0;
  const ballsRemaining = activeInnings ? Math.max(0, match.oversLimit * 6 - activeInnings.legalBalls) : 0;

  return (
    <section className="relative overflow-hidden rounded-xl border border-[#1C2940] bg-[#0B111E]">
      {/* Stadium Background Layer with Measured Contrast Scrim */}
      <div className="relative min-h-[260px] md:min-h-[300px] flex flex-col justify-between p-6 md:p-8">
        {!imgError ? (
          <img
            src={HERO_STADIUM_URL}
            alt="Floodlit cricket stadium at night"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="absolute inset-0 h-full w-full object-cover object-center opacity-35"
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-to-br from-[#0F1E36] via-[#0B111E] to-[#060A12]" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#060A12] via-[#060A12]/80 to-[#060A12]/45" />

        {/* Top Row: Match Context & Live Stream Indicator */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
            <span className="font-medium text-white">{match.series}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>{match.venue}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>{match.format}</span>
          </div>

          <div className="flex items-center gap-3 text-xs font-medium">
            <span
              className={`inline-flex items-center gap-1.5 whitespace-nowrap ${
                wsConnected ? 'text-[#A3FF12]' : 'text-amber-300'
              }`}
            >
              {wsConnected ? (
                <Radio className="h-3.5 w-3.5" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              )}
              <span>{wsConnected ? 'Live Stream' : 'Reconnecting'}</span>
            </span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="font-mono tabular-nums text-slate-400">Seq {match.latestSeq}</span>
          </div>
        </div>

        {/* Center Main Scoreboard Anchor */}
        <div className="relative z-10 mt-6 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div>
            <p className="text-sm font-medium text-slate-300 mb-1">
              {match.teamA} vs {match.teamB}
            </p>
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h1 className="font-display-athletic text-5xl sm:text-6xl md:text-7xl font-bold tracking-tight text-white leading-none tabular-nums">
                {activeInnings ? `${activeInnings.runs}/${activeInnings.wickets}` : '0/0'}
              </h1>
              <span className="font-mono text-xl sm:text-2xl text-[#A3FF12] tabular-nums">
                {activeInnings ? `${activeInnings.overs}` : '0.0'}
                <span className="text-slate-400 text-base"> / {match.oversLimit}.0 ov</span>
              </span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-300">
              <span className="font-semibold text-white">
                {activeInnings?.battingTeam ?? match.teamA}
              </span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span className="font-mono tabular-nums">
                CRR {activeInnings ? activeInnings.runRate.toFixed(2) : '0.00'}
              </span>
              {isChasing && activeInnings && (
                <>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span className="font-mono tabular-nums text-[#A3FF12]">
                    Target {activeInnings.target} (Need {runsNeeded} off {ballsRemaining}b)
                  </span>
                </>
              )}
              {match.resultText && (
                <>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span className="font-semibold text-[#A3FF12]">{match.resultText}</span>
                </>
              )}
            </div>
          </div>

          {/* Latest Delivery Spotlight */}
          <div
            key={ballFlashKey}
            className="flex items-center gap-4 rounded-lg border border-[#24344E] bg-[#0B1220]/90 px-4 py-3 backdrop-blur-sm max-w-md w-full lg:w-auto"
          >
            <BallBadge label={latestBall?.eventLabel ?? '—'} size="lg" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <span className="font-mono tabular-nums">
                  {latestBall ? `Over ${latestBall.overNumber}.${latestBall.ballInOver}` : 'Waiting'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{latestBall?.bowlerName ?? 'Match Start'}</span>
              </div>
              <p className="text-sm text-slate-100 leading-snug mt-0.5 line-clamp-2">
                {latestBall?.commentary ?? 'Waiting for the next live delivery from the stadium.'}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Broadcast Strip: Crease Batters, Bowler & This Over */}
      <div className="grid grid-cols-1 lg:grid-cols-12 border-t border-[#1C2940] bg-[#090F1A]">
        <div className="lg:col-span-5 grid grid-cols-2 divide-x divide-[#1C2940] border-b lg:border-b-0 lg:border-r border-[#1C2940]">
          <div className="p-4">
            <div className="text-xs text-slate-400 mb-1">On Strike</div>
            <div className="text-sm font-semibold text-white truncate">
              {activeInnings?.striker?.name ?? '—'}*
            </div>
            <div className="font-mono text-sm text-[#A3FF12] tabular-nums mt-0.5">
              {activeInnings?.striker
                ? `${activeInnings.striker.runs} (${activeInnings.striker.balls})`
                : '0 (0)'}
            </div>
          </div>
          <div className="p-4">
            <div className="text-xs text-slate-400 mb-1">Non-Striker</div>
            <div className="text-sm font-semibold text-slate-200 truncate">
              {activeInnings?.nonStriker?.name ?? '—'}
            </div>
            <div className="font-mono text-sm text-slate-300 tabular-nums mt-0.5">
              {activeInnings?.nonStriker
                ? `${activeInnings.nonStriker.runs} (${activeInnings.nonStriker.balls})`
                : '0 (0)'}
            </div>
          </div>
        </div>

        <div className="lg:col-span-3 p-4 border-b lg:border-b-0 lg:border-r border-[#1C2940]">
          <div className="text-xs text-slate-400 mb-1">Current Bowler</div>
          <div className="text-sm font-semibold text-white truncate">
            {activeInnings?.currentBowler?.name ?? '—'}
          </div>
          <div className="font-mono text-sm text-slate-300 tabular-nums mt-0.5">
            {activeInnings?.currentBowler
              ? `${activeInnings.currentBowler.wickets}/${activeInnings.currentBowler.runsConceded} (${activeInnings.currentBowler.overs})`
              : '0/0 (0.0)'}
          </div>
        </div>

        <div className="lg:col-span-4 p-4 flex flex-col justify-center">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-xs text-slate-400">
              This Over ({activeInnings ? Math.floor(activeInnings.legalBalls / 6) + 1 : 1})
            </span>
            <button
              type="button"
              onClick={() => onSelectTab('commentary')}
              className="text-xs font-medium text-[#A3FF12] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Full Commentary
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {activeInnings && activeInnings.currentOverBalls.length > 0 ? (
              activeInnings.currentOverBalls.map((b) => (
                <BallBadge key={b.seq} label={b.eventLabel} size="sm" />
              ))
            ) : (
              <span className="text-xs text-slate-500">New over starting shortly</span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
