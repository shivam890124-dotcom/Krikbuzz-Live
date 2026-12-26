import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Play, Plus, RefreshCw, RotateCcw, Square, StepForward } from 'lucide-react';
import type {
  AdminMonitoringData,
  AuthUser,
  BallRecord,
  MatchSummaryItem,
} from '../types/cricket.ts';
import { api, ApiError } from '../lib/api.ts';
import { BallBadge } from './BallBadge.tsx';

interface AdminViewProps {
  user: AuthUser | null;
  matchId: string;
  matches: MatchSummaryItem[];
  recentBalls: BallRecord[];
  onRefreshMatches: () => void;
  onSelectMatch: (id: string) => void;
  onRequestAuth: () => void;
}

export function AdminView({
  user,
  matchId,
  matches,
  recentBalls,
  onRefreshMatches,
  onSelectMatch,
  onRequestAuth,
}: AdminViewProps) {
  const [monitoring, setMonitoring] = useState<AdminMonitoringData | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [intervalMs, setIntervalMs] = useState(3000);

  // Create Match form
  const [newId, setNewId] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newVenue, setNewVenue] = useState('Eden Gardens, Kolkata');
  const [teamA, setTeamA] = useState('Bengal Royals');
  const [teamAShort, setTeamAShort] = useState('BEN');
  const [teamB, setTeamB] = useState('Chennai Warriors');
  const [teamBShort, setTeamBShort] = useState('CHE');
  const [oversLimit, setOversLimit] = useState(20);

  const loadMonitoring = useCallback(async () => {
    if (user?.role !== 'admin') return;
    try {
      const data = await api.getAdminMonitoring();
      setMonitoring(data);
    } catch (err) {
      console.error('Failed to load admin monitoring:', err);
    }
  }, [user?.role]);

  useEffect(() => {
    void loadMonitoring();
    if (user?.role !== 'admin') return;
    const t = setInterval(() => void loadMonitoring(), 5000);
    return () => clearInterval(t);
  }, [loadMonitoring, user?.role]);

  if (!user || user.role !== 'admin') {
    return (
      <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] p-10 text-center max-w-lg mx-auto">
        <h2 className="font-display-athletic text-2xl font-bold text-white">
          Admin Console Restricted
        </h2>
        <p className="text-sm text-slate-400 mt-2">
          Sign in with an authorized administrator account to control the ball simulator, manage matches, monitor WebSocket connections, and inspect chat moderation.
        </p>
        <button
          type="button"
          onClick={onRequestAuth}
          className="mt-5 px-5 py-2.5 rounded-lg bg-[#A3FF12] text-[#060A12] text-sm font-semibold hover:bg-[#93EA0D] transition-colors cursor-pointer"
        >
          {user ? 'Open Account Settings' : 'Sign In'}
        </button>
      </div>
    );
  }

  const runSim = async (action: 'step' | 'start' | 'stop' | 'reset' | 'set_interval', ms?: number) => {
    setBusy(true);
    setNotice(null);
    try {
      await api.simulate(matchId, { action, intervalMs: ms });
      setNotice({ ok: true, text: `Executed "${action}" on match "${matchId}".` });
      onRefreshMatches();
      void loadMonitoring();
    } catch (err) {
      setNotice({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Simulator command failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateMatch = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      await api.createMatch({
        id: newId.trim(),
        title: newTitle.trim() || `${teamA} vs ${teamB}`,
        venue: newVenue.trim(),
        teamA: teamA.trim(),
        teamAShort: teamAShort.trim(),
        teamB: teamB.trim(),
        teamBShort: teamBShort.trim(),
        oversLimit,
        startSimulator: true,
      });
      setNotice({ ok: true, text: `Match "${newId}" created and live simulator started.` });
      const createdId = newId.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-');
      setNewId('');
      setNewTitle('');
      onRefreshMatches();
      onSelectMatch(createdId);
      void loadMonitoring();
    } catch (err) {
      setNotice({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Could not create match.',
      });
    } finally {
      setBusy(false);
    }
  };

  const currentSim = monitoring?.simulators.find((s) => s.matchId === matchId);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display-athletic text-3xl font-bold text-white tracking-wide">
            Admin Console
          </h2>
          <p className="text-sm text-slate-400 mt-0.5">
            Simulator controls, match management, live connections, and chat moderation
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadMonitoring()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#1C2940] bg-[#0F1728] text-xs font-medium text-slate-200 hover:bg-[#141F35] cursor-pointer"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </button>
      </div>

      {notice && (
        <div
          className={`rounded-lg border px-4 py-2.5 text-sm ${
            notice.ok
              ? 'border-[#A3FF12]/40 bg-[#A3FF12]/10 text-[#A3FF12]'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] p-4">
          <div className="text-xs text-slate-400">Active WS Connections</div>
          <div className="font-mono text-2xl font-bold text-[#A3FF12] tabular-nums mt-1">
            {monitoring?.activeConnectionsTotal ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] p-4">
          <div className="text-xs text-slate-400">Managed Matches</div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1">
            {matches.length}
          </div>
        </div>
        <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] p-4">
          <div className="text-xs text-slate-400">Selected Simulator</div>
          <div className="font-mono text-2xl font-bold text-white tabular-nums mt-1">
            {currentSim?.running ? 'Running' : 'Paused'}
          </div>
        </div>
        <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] p-4">
          <div className="text-xs text-slate-400">Blocked Chat Events</div>
          <div className="font-mono text-2xl font-bold text-amber-300 tabular-nums mt-1">
            {monitoring?.moderationEvents.length ?? 0}
          </div>
        </div>
      </div>

      {/* Simulator Controls */}
      <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display-athletic text-xl font-bold text-white tracking-wide">
            Ball Simulator Controls · {matchId}
          </h3>
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            Latest Seq #{currentSim?.latestSeq ?? 0} · Interval {(currentSim?.intervalMs ?? 3000) / 1000}s
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void runSim('start', intervalMs)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#A3FF12] text-[#060A12] text-xs font-semibold hover:bg-[#93EA0D] cursor-pointer disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            Start Loop
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runSim('stop')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#1C2940] bg-[#0F1728] text-xs font-medium text-white hover:bg-[#141F35] cursor-pointer disabled:opacity-50"
          >
            <Square className="h-3.5 w-3.5" />
            Stop Loop
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runSim('step')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#1C2940] bg-[#0F1728] text-xs font-medium text-white hover:bg-[#141F35] cursor-pointer disabled:opacity-50"
          >
            <StepForward className="h-3.5 w-3.5" />
            Bowl Next Ball
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runSim('reset')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs font-medium text-rose-200 hover:bg-rose-500/20 cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Match
          </button>

          <div className="flex items-center gap-2 ml-auto">
            <select
              value={intervalMs}
              onChange={(e) => {
                const val = Number(e.target.value);
                setIntervalMs(val);
                void runSim('set_interval', val);
              }}
              className="rounded-lg border border-[#1C2940] bg-[#0F1728] px-3 py-2 text-xs text-white focus:outline-none focus:border-[#A3FF12]"
            >
              <option value={2000}>Every 2s</option>
              <option value={3000}>Every 3s</option>
              <option value={5000}>Every 5s</option>
              <option value={8000}>Every 8s</option>
            </select>
          </div>
        </div>
      </div>

      {/* Create Match + Connections Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={handleCreateMatch}
          className="rounded-xl border border-[#1C2940] bg-[#0B111E] p-5 space-y-3"
        >
          <h3 className="font-display-athletic text-xl font-bold text-white tracking-wide flex items-center gap-2">
            <Plus className="h-4 w-4 text-[#A3FF12]" />
            Create New Match
          </h3>
          <div className="grid grid-cols-2 gap-3">
            <input
              required
              value={newId}
              onChange={(e) => setNewId(e.target.value)}
              placeholder="match-id (e.g. final-t20)"
              className="rounded-lg border border-[#1C2940] bg-[#0F1728] px-3 py-2 text-xs text-white placeholder-slate-500"
            />
            <input
              type="number"
              min={2}
              max={50}
              value={oversLimit}
              onChange={(e) => setOversLimit(Number(e.target.value))}
              placeholder="Overs"
              className="rounded-lg border border-[#1C2940] bg-[#0F1728] px-3 py-2 text-xs text-white"
            />
            <input
              required
              value={teamA}
              onChange={(e) => setTeamA(e.target.value)}
              placeholder="Team A"
              className="rounded-lg border border-[#1C2940] bg-[#0F1728] px-3 py-2 text-xs text-white"
            />
            <input
              required
              value={teamAShort}
              onChange={(e) => setTeamAShort(e.target.value)}
              placeholder="Code (e.g. BEN)"
              className="rounded-lg border border-[#1C2940] bg-[#0F1728] px-3 py-2 text-xs text-white"
            />
            <input
              required
              value={teamB}
              onChange={(e) => setTeamB(e.target.value)}
              placeholder="Team B"
              className="rounded-lg border border-[#1C2940] bg-[#0F1728] px-3 py-2 text-xs text-white"
            />
            <input
              required
              value={teamBShort}
              onChange={(e) => setTeamBShort(e.target.value)}
              placeholder="Code (e.g. CHE)"
              className="rounded-lg border border-[#1C2940] bg-[#0F1728] px-3 py-2 text-xs text-white"
            />
          </div>
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Match title (optional)"
            className="w-full rounded-lg border border-[#1C2940] bg-[#0F1728] px-3 py-2 text-xs text-white placeholder-slate-500"
          />
          <input
            required
            value={newVenue}
            onChange={(e) => setNewVenue(e.target.value)}
            placeholder="Stadium venue"
            className="w-full rounded-lg border border-[#1C2940] bg-[#0F1728] px-3 py-2 text-xs text-white"
          />
          <button
            type="submit"
            disabled={busy}
            className="w-full py-2 rounded-lg bg-[#A3FF12] text-[#060A12] text-xs font-semibold hover:bg-[#93EA0D] cursor-pointer disabled:opacity-50"
          >
            Create & Start Match
          </button>
        </form>

        {/* Active Connections Table */}
        <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#1C2940]">
            <h3 className="font-display-athletic text-xl font-bold text-white tracking-wide">
              Active WebSocket Subscribers
            </h3>
          </div>
          <div className="overflow-x-auto max-h-[280px]">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#1C2940] text-slate-400">
                  <th className="text-left px-4 py-2.5 font-medium">Client</th>
                  <th className="text-left px-3 py-2.5 font-medium">Match</th>
                  <th className="text-right px-3 py-2.5 font-medium">Last Seq</th>
                  <th className="text-right px-4 py-2.5 font-medium">State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#152033]">
                {!monitoring || monitoring.connections.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                      No active WebSocket clients connected.
                    </td>
                  </tr>
                ) : (
                  monitoring.connections.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-2.5 font-mono text-slate-200">{c.id}</td>
                      <td className="px-3 py-2.5 text-slate-300">{c.matchId}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-white tabular-nums">
                        {c.lastSeqSent}
                      </td>
                      <td className="px-4 py-2.5 text-right text-[#A3FF12]">
                        {c.replaying ? 'Replaying' : 'Live'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Ball History & Moderation Log */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#1C2940]">
            <h3 className="font-display-athletic text-xl font-bold text-white tracking-wide">
              Recent Ball History
            </h3>
          </div>
          <div className="divide-y divide-[#152033] max-h-[300px] overflow-y-auto">
            {recentBalls.slice(0, 15).map((b) => (
              <div key={b.seq} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-mono text-slate-400 tabular-nums shrink-0">#{b.seq}</span>
                  <BallBadge label={b.eventLabel} size="sm" />
                  <span className="text-slate-200 truncate">
                    {b.bowlerName} → {b.batterName}
                  </span>
                </div>
                <span className="font-mono text-slate-400 tabular-nums shrink-0">
                  {b.overNumber}.{b.ballInOver}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#1C2940]">
            <h3 className="font-display-athletic text-xl font-bold text-white tracking-wide">
              Chat Moderation Log
            </h3>
          </div>
          <div className="divide-y divide-[#152033] max-h-[300px] overflow-y-auto">
            {!monitoring || monitoring.moderationEvents.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-500">
                No blocked or rate-limited messages logged yet.
              </div>
            ) : (
              monitoring.moderationEvents.map((ev) => (
                <div key={ev.id} className="px-4 py-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-white">{ev.userDisplayName}</span>
                    <span className="text-rose-300 font-mono">{ev.source}</span>
                  </div>
                  <div className="text-slate-300 truncate">{ev.messagePreview}</div>
                  <div className="text-slate-500">{ev.reason}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
