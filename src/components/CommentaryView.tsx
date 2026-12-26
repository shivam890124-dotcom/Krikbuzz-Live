import { useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { BallRecord } from '../types/cricket.ts';
import { BallBadge } from './BallBadge.tsx';

interface CommentaryViewProps {
  balls: BallRecord[];
  wsConnected: boolean;
  lastReplayInfo: string | null;
  onManualSync: () => void;
}

type FilterMode = 'all' | 'boundaries' | 'wickets' | 'extras';

export function CommentaryView({
  balls,
  wsConnected,
  lastReplayInfo,
  onManualSync,
}: CommentaryViewProps) {
  const [filter, setFilter] = useState<FilterMode>('all');

  const filtered = balls.filter((b) => {
    if (filter === 'boundaries') return b.isFour || b.isSix;
    if (filter === 'wickets') return b.isWicket;
    if (filter === 'extras') return b.extras > 0;
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display-athletic text-3xl font-bold text-white tracking-wide">
            Ball-by-Ball Commentary
          </h2>
          <p className="text-sm text-slate-400 mt-0.5">
            {wsConnected ? 'Streaming live via WebSocket' : 'Reconnecting to live stream'}
            {lastReplayInfo ? ` · ${lastReplayInfo}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0F1728] border border-[#1C2940]">
            {(
              [
                ['all', 'All'],
                ['boundaries', '4s & 6s'],
                ['wickets', 'Wickets'],
                ['extras', 'Extras'],
              ] as Array<[FilterMode, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFilter(id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === id
                    ? 'bg-[#A3FF12] text-[#060A12]'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onManualSync}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#1C2940] bg-[#0F1728] text-xs font-medium text-slate-200 hover:bg-[#141F35] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Sync Missed
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] divide-y divide-[#152033]">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400">
            No deliveries match this filter yet.
          </div>
        ) : (
          filtered.map((ball) => (
            <div
              key={ball.seq}
              className="flex items-start gap-4 p-4 hover:bg-[#0F1728]/60 transition-colors"
            >
              <div className="flex flex-col items-center shrink-0 w-14">
                <span className="font-mono text-xs font-semibold text-white tabular-nums">
                  {ball.overNumber}.{ball.ballInOver}
                </span>
                <div className="mt-1.5">
                  <BallBadge label={ball.eventLabel} size="sm" />
                </div>
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400 mb-1">
                  <span className="font-medium text-slate-200">
                    {ball.bowlerName} to {ball.batterName}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">Seq #{ball.seq}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">Inn {ball.inningsNumber}</span>
                  {ball.commentarySource === 'gemini' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#A3FF12]">AI Commentary</span>
                    </>
                  )}
                </div>
                <p className="text-sm text-slate-100 leading-relaxed">{ball.commentary}</p>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
