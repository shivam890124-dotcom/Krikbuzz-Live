import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  MessageSquare,
  Shield,
  Sparkles,
  Target,
  Trophy,
  User,
} from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from './lib/firebase.ts';
import { api, setAuthToken } from './lib/api.ts';
import type {
  AuthUser,
  BallRecord,
  ChatMessageRecord,
  LeaderboardEntry,
  MatchDetailResponse,
  MatchSummaryItem,
  PredictionRecord,
  WsOutgoingMessage,
} from './types/cricket.ts';
import { ScoreboardHero } from './components/ScoreboardHero.tsx';
import { LiveCharts } from './components/LiveCharts.tsx';
import { ScorecardView } from './components/ScorecardView.tsx';
import { CommentaryView } from './components/CommentaryView.tsx';
import { PredictionsView } from './components/PredictionsView.tsx';
import { LeaderboardView } from './components/LeaderboardView.tsx';
import { FanChatView } from './components/FanChatView.tsx';
import { AskMatchView } from './components/AskMatchView.tsx';
import { AuthView } from './components/AuthView.tsx';
import { AdminView } from './components/AdminView.tsx';
import { BallBadge } from './components/BallBadge.tsx';

type NavTab =
  | 'live'
  | 'scorecard'
  | 'commentary'
  | 'predictions'
  | 'leaderboard'
  | 'chat'
  | 'ask'
  | 'auth'
  | 'admin';

const PRIMARY_NAV: Array<{ id: NavTab; label: string }> = [
  { id: 'live', label: 'Live' },
  { id: 'scorecard', label: 'Scorecard' },
  { id: 'commentary', label: 'Commentary' },
  { id: 'predictions', label: 'Predictions' },
  { id: 'ask', label: 'Ask AI' },
];

const SECONDARY_TABS: Array<{ id: NavTab; label: string; icon: typeof Activity }> = [
  { id: 'live', label: 'Live', icon: Activity },
  { id: 'scorecard', label: 'Scorecard', icon: BarChart3 },
  { id: 'commentary', label: 'Commentary', icon: Activity },
  { id: 'predictions', label: 'Predict', icon: Target },
  { id: 'leaderboard', label: 'Leaderboard', icon: Trophy },
  { id: 'chat', label: 'Fan Chat', icon: MessageSquare },
  { id: 'ask', label: 'Ask AI', icon: Sparkles },
  { id: 'admin', label: 'Admin', icon: Shield },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('live');
  const [selectedMatchId, setSelectedMatchId] = useState<string>('demo');

  const [matches, setMatches] = useState<MatchSummaryItem[]>([]);
  const [detail, setDetail] = useState<MatchDetailResponse | null>(null);
  const [ballsList, setBallsList] = useState<BallRecord[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [myPredictions, setMyPredictions] = useState<PredictionRecord[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessageRecord[]>([]);

  const [user, setUser] = useState<AuthUser | null>(null);
  const [canClaimAdmin, setCanClaimAdmin] = useState(false);

  const [wsConnected, setWsConnected] = useState(false);
  const [lastReplayInfo, setLastReplayInfo] = useState<string | null>(null);
  const [ballFlashKey, setBallFlashKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const lastSeqRef = useRef<number>(0);
  const seenSeqSetRef = useRef<Set<number>>(new Set());

  // Listen to Firebase Auth state (Google popup sessions persist securely via Firebase SDK)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        try {
          const idToken = await fbUser.getIdToken();
          setAuthToken(idToken);
          const synced = await api.syncFirebase(idToken);
          setUser(synced.user);
          const meInfo = await api.me().catch(() => null);
          if (meInfo) setCanClaimAdmin(meInfo.canClaimAdmin);
        } catch (err) {
          console.error('Firebase auth sync error:', err);
        }
      }
    });
    return () => unsub();
  }, []);

  const loadMatches = useCallback(async () => {
    try {
      const res = await api.listMatches();
      setMatches(res.matches);
    } catch (err) {
      console.error('Failed to list matches:', err);
    }
  }, []);

  const loadMatchData = useCallback(async (matchId: string, showSpinner = false) => {
    if (showSpinner) setLoading(true);
    setErrorMsg(null);
    try {
      const [matchDetail, lbRes, chatRes] = await Promise.all([
        api.getMatch(matchId),
        api.getLeaderboard(matchId),
        api.getChat(matchId),
      ]);
      setDetail(matchDetail);
      setLeaderboard(lbRes.leaderboard);
      setChatMessages(chatRes.messages);

      // Hydrate recent balls ordered descending for feed display
      setBallsList(matchDetail.recentBalls);
      const maxSeq = matchDetail.match.latestSeq;
      if (maxSeq > lastSeqRef.current) {
        lastSeqRef.current = maxSeq;
      }
      for (const b of matchDetail.recentBalls) {
        seenSeqSetRef.current.add(b.seq);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load live match data.');
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, []);

  const loadMyPredictions = useCallback(
    async (matchId: string) => {
      if (!user) {
        setMyPredictions([]);
        return;
      }
      try {
        const res = await api.getMyPredictions(matchId);
        setMyPredictions(res.predictions);
      } catch {
        // Ignore if session expired
      }
    },
    [user],
  );

  // Initial load on match switch
  useEffect(() => {
    lastSeqRef.current = 0;
    seenSeqSetRef.current = new Set();
    setBallsList([]);
    setLastReplayInfo(null);
    void loadMatches();
    void loadMatchData(selectedMatchId, true);
  }, [selectedMatchId, loadMatches, loadMatchData]);

  useEffect(() => {
    void loadMyPredictions(selectedMatchId);
  }, [selectedMatchId, user, loadMyPredictions]);

  // Persistent WebSocket connection with automatic reconnect & `?matchId=...&since=<lastSeq>` replay!
  useEffect(() => {
    let active = true;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let retryDelay = 1200;

    const connect = () => {
      if (!active) return;
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const since = lastSeqRef.current;
      const wsUrl = `${proto}://${window.location.host}/ws?matchId=${encodeURIComponent(selectedMatchId)}&since=${since}`;
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        if (!active) return;
        setWsConnected(true);
        retryDelay = 1200;
        pingTimer = window.setInterval(() => {
          if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 20000);
      };

      ws.onmessage = (event) => {
        if (!active) return;
        try {
          const msg = JSON.parse(event.data as string) as WsOutgoingMessage;
          if (msg.type === 'ball' && msg.data && typeof msg.seq === 'number') {
            const ball = msg.data as BallRecord;
            // Strict idempotent deduplication
            if (seenSeqSetRef.current.has(ball.seq)) return;
            seenSeqSetRef.current.add(ball.seq);
            if (ball.seq > lastSeqRef.current) {
              lastSeqRef.current = ball.seq;
            }
            setBallsList((prev) => {
              const next = [ball, ...prev.filter((b) => b.seq !== ball.seq)];
              next.sort((a, b) => b.seq - a.seq);
              return next.slice(0, 120);
            });
            setBallFlashKey((k) => k + 1);
            // Refresh authoritative scoreboard from backend
            void api
              .getMatch(selectedMatchId)
              .then((d) => setDetail(d))
              .catch(() => {});
          } else if (msg.type === 'commentary_update' && msg.data) {
            const upd = msg.data as { seq: number; commentary: string; commentarySource: 'gemini' | 'fallback' };
            setBallsList((prev) =>
              prev.map((b) =>
                b.seq === upd.seq
                  ? { ...b, commentary: upd.commentary, commentarySource: upd.commentarySource }
                  : b,
              ),
            );
          } else if (msg.type === 'chat_message' && msg.data) {
            const cm = msg.data as ChatMessageRecord;
            setChatMessages((prev) => {
              if (prev.some((x) => x.id === cm.id)) return prev;
              return [...prev, cm].slice(-100);
            });
          } else if (msg.type === 'prediction_settled') {
            void loadMyPredictions(selectedMatchId);
            void api
              .getLeaderboard(selectedMatchId)
              .then((r) => setLeaderboard(r.leaderboard))
              .catch(() => {});
          } else if (msg.type === 'match_state') {
            lastSeqRef.current = 0;
            seenSeqSetRef.current = new Set();
            void loadMatchData(selectedMatchId, false);
            void loadMyPredictions(selectedMatchId);
          } else if (msg.type === 'replay_complete' && msg.data) {
            const info = msg.data as { replayedCount: number; lastSeq: number };
            if (info.replayedCount > 0) {
              setLastReplayInfo(`Replayed ${info.replayedCount} missed ball${info.replayedCount === 1 ? '' : 's'}`);
            }
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        if (!active) return;
        setWsConnected(false);
        if (pingTimer) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        reconnectTimer = window.setTimeout(() => {
          retryDelay = Math.min(8000, Math.round(retryDelay * 1.5));
          connect();
        }, retryDelay);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();

    return () => {
      active = false;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pingTimer) window.clearInterval(pingTimer);
      ws?.close();
    };
  }, [selectedMatchId, loadMatchData, loadMyPredictions]);

  const handleManualSync = async () => {
    try {
      const res = await api.getBallsSince(selectedMatchId, lastSeqRef.current);
      if (res.balls.length > 0) {
        setBallsList((prev) => {
          const map = new Map<number, BallRecord>();
          for (const b of prev) map.set(b.seq, b);
          for (const b of res.balls) {
            map.set(b.seq, b);
            seenSeqSetRef.current.add(b.seq);
            if (b.seq > lastSeqRef.current) lastSeqRef.current = b.seq;
          }
          return Array.from(map.values()).sort((a, b) => b.seq - a.seq).slice(0, 120);
        });
        setLastReplayInfo(`Synced ${res.balls.length} new ball${res.balls.length === 1 ? '' : 's'}`);
      } else {
        setLastReplayInfo('Stream is up to date');
      }
      void loadMatchData(selectedMatchId, false);
    } catch {
      setLastReplayInfo('Sync failed — retrying shortly');
    }
  };

  const handleAuthChange = async (nextUser: AuthUser | null) => {
    setUser(nextUser);
    if (nextUser) {
      const meInfo = await api.me().catch(() => null);
      if (meInfo) setCanClaimAdmin(meInfo.canClaimAdmin);
      void loadMyPredictions(selectedMatchId);
    } else {
      setCanClaimAdmin(false);
      setMyPredictions([]);
    }
  };

  const latestBall = ballsList[0] ?? null;

  return (
    <div className="min-h-screen bg-[#060A12] text-[#F8FAFC] flex flex-col">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-40 h-16 border-b border-[#1C2940] bg-[#060A12]/95 backdrop-blur-md">
        <div className="max-w-[1280px] mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('live')}
            className="font-display-athletic text-2xl font-bold tracking-wider text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            KRIKBUZZ <span className="text-[#A3FF12]">LIVE</span>
          </button>

          {/* Zone 2: 5 concise single-line text nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {PRIMARY_NAV.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
                    active
                      ? 'text-white border-[#A3FF12]'
                      : 'text-slate-400 border-transparent hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <button
            type="button"
            onClick={() => setActiveTab('auth')}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              user
                ? 'border border-[#1C2940] bg-[#0F1728] text-white hover:bg-[#141F35]'
                : 'bg-[#A3FF12] text-[#060A12] hover:bg-[#93EA0D]'
            }`}
          >
            <User className="h-3.5 w-3.5" />
            <span className="max-w-[120px] truncate">{user ? user.displayName : 'Sign In'}</span>
          </button>
        </div>
      </header>

      {/* Workspace Sub-toolbar (Match selector + full page tabs including Leaderboard, Chat, Admin) */}
      <div className="border-b border-[#141F32] bg-[#080D17]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4 overflow-x-auto">
          <div className="flex items-center gap-1 shrink-0">
            {SECONDARY_TABS.map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#172338] text-[#A3FF12]'
                      : 'text-slate-400 hover:text-white hover:bg-[#0F1728]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {matches.length > 0 && (
            <select
              aria-label="Select match"
              value={selectedMatchId}
              onChange={(e) => setSelectedMatchId(e.target.value)}
              className="rounded-md border border-[#1C2940] bg-[#0F1728] px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-[#A3FF12] shrink-0"
            >
              {matches.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.teamAShort} vs {m.teamBShort} ({m.scoreSummary.runs}/{m.scoreSummary.wickets})
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Main Content Container */}
      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-6 md:py-8">
        {errorMsg && (
          <div className="mb-6 rounded-xl border border-rose-500/40 bg-rose-500/10 px-5 py-3.5 text-sm text-rose-200 flex items-center justify-between gap-4">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => void loadMatchData(selectedMatchId, true)}
              className="text-xs font-semibold underline shrink-0 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {loading && !detail && activeTab !== 'auth' ? (
          <div className="space-y-6 animate-pulse">
            <div className="h-[320px] rounded-xl bg-[#0F1728] border border-[#1C2940]" />
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="h-[260px] rounded-xl bg-[#0F1728] border border-[#1C2940]" />
              <div className="h-[260px] rounded-xl bg-[#0F1728] border border-[#1C2940]" />
            </div>
          </div>
        ) : activeTab === 'live' && detail ? (
          <div className="space-y-6">
            <ScoreboardHero
              detail={detail}
              wsConnected={wsConnected}
              latestBall={latestBall}
              ballFlashKey={ballFlashKey}
              onSelectTab={(t) => setActiveTab(t)}
            />

            <LiveCharts innings={detail.activeInnings} />

            {/* Lower Broadcast Split: Recent Deliveries + Quick Engagement */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8 rounded-xl border border-[#1C2940] bg-[#0B111E] overflow-hidden">
                <div className="px-5 py-3.5 border-b border-[#1C2940] flex items-center justify-between">
                  <h3 className="font-display-athletic text-xl font-bold text-white tracking-wide">
                    Live Commentary Feed
                  </h3>
                  <button
                    type="button"
                    onClick={() => setActiveTab('commentary')}
                    className="text-xs font-medium text-[#A3FF12] hover:underline cursor-pointer"
                  >
                    View all
                  </button>
                </div>
                <div className="divide-y divide-[#152033]">
                  {ballsList.slice(0, 8).map((b) => (
                    <div key={b.seq} className="px-5 py-3.5 flex items-start gap-3.5">
                      <div className="flex flex-col items-center shrink-0 w-12">
                        <span className="font-mono text-xs text-slate-400 tabular-nums">
                          {b.overNumber}.{b.ballInOver}
                        </span>
                        <div className="mt-1">
                          <BallBadge label={b.eventLabel} size="sm" />
                        </div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs text-slate-400 mb-0.5">
                          <span className="text-slate-200 font-medium">{b.bowlerName}</span> to{' '}
                          <span className="text-slate-200 font-medium">{b.batterName}</span>
                          {b.commentarySource === 'gemini' && (
                            <span className="text-[#A3FF12] ml-2">AI</span>
                          )}
                        </div>
                        <p className="text-sm text-slate-100 leading-snug">{b.commentary}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-4 space-y-6">
                <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] p-5 space-y-3">
                  <h3 className="font-display-athletic text-xl font-bold text-white tracking-wide">
                    Next-Over Call
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {detail.predictionWindow.note}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('predictions')}
                    className="w-full py-2.5 rounded-lg bg-[#A3FF12] text-[#060A12] text-sm font-semibold hover:bg-[#93EA0D] transition-colors cursor-pointer"
                  >
                    Predict Over {detail.predictionWindow.displayOver}
                  </button>
                </div>

                <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] p-5 space-y-3">
                  <h3 className="font-display-athletic text-xl font-bold text-white tracking-wide">
                    Top Standings
                  </h3>
                  {leaderboard.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      Points update after each completed over. Place a call to claim #1.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#152033] text-xs">
                      {leaderboard.slice(0, 5).map((row) => (
                        <div key={row.userId} className="py-2 flex items-center justify-between">
                          <span className="text-slate-200 truncate">
                            <span className="font-mono text-[#A3FF12] mr-2">#{row.rank}</span>
                            {row.displayName}
                          </span>
                          <span className="font-mono font-semibold text-white tabular-nums">
                            {row.totalPoints} pts
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTab('leaderboard')}
                    className="w-full py-2 rounded-lg border border-[#1C2940] bg-[#0F1728] text-xs font-medium text-slate-200 hover:bg-[#141F35] transition-colors cursor-pointer"
                  >
                    Open Leaderboard
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : activeTab === 'scorecard' && detail ? (
          <ScorecardView detail={detail} />
        ) : activeTab === 'commentary' ? (
          <CommentaryView
            balls={ballsList}
            wsConnected={wsConnected}
            lastReplayInfo={lastReplayInfo}
            onManualSync={() => void handleManualSync()}
          />
        ) : activeTab === 'predictions' && detail ? (
          <PredictionsView
            matchId={selectedMatchId}
            detail={detail}
            user={user}
            myPredictions={myPredictions}
            onRefreshPredictions={() => void loadMyPredictions(selectedMatchId)}
            onRequestAuth={() => setActiveTab('auth')}
          />
        ) : activeTab === 'leaderboard' ? (
          <LeaderboardView leaderboard={leaderboard} currentUser={user} />
        ) : activeTab === 'chat' ? (
          <FanChatView
            matchId={selectedMatchId}
            user={user}
            messages={chatMessages}
            onMessageAccepted={(msg) =>
              setChatMessages((prev) =>
                prev.some((x) => x.id === msg.id) ? prev : [...prev, msg],
              )
            }
            onRequestAuth={() => setActiveTab('auth')}
          />
        ) : activeTab === 'ask' ? (
          <AskMatchView matchId={selectedMatchId} />
        ) : activeTab === 'auth' ? (
          <AuthView
            user={user}
            canClaimAdmin={canClaimAdmin}
            onAuthChange={(u) => void handleAuthChange(u)}
            onClose={() => setActiveTab('live')}
          />
        ) : activeTab === 'admin' ? (
          <AdminView
            user={user}
            matchId={selectedMatchId}
            matches={matches}
            recentBalls={ballsList}
            onRefreshMatches={() => {
              void loadMatches();
              void loadMatchData(selectedMatchId, false);
            }}
            onSelectMatch={(id) => {
              setSelectedMatchId(id);
              setActiveTab('live');
            }}
            onRequestAuth={() => setActiveTab('auth')}
          />
        ) : null}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-[#141F32] bg-[#060A12] py-6">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>KRIKBUZZ LIVE · Every Ball. Every Moment. Live.</span>
          <div className="flex items-center gap-4">
            <button type="button" onClick={() => setActiveTab('scorecard')} className="hover:text-slate-300 cursor-pointer">
              Scorecard
            </button>
            <button type="button" onClick={() => setActiveTab('predictions')} className="hover:text-slate-300 cursor-pointer">
              Predictions
            </button>
            <button type="button" onClick={() => setActiveTab('admin')} className="hover:text-slate-300 cursor-pointer">
              Admin
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
