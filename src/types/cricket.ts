export type UserRole = 'fan' | 'admin';

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface AuthUser {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  createdAt?: string;
}

export interface BallRecord {
  id: number;
  matchId: string;
  inningsNumber: number;
  seq: number;
  overNumber: number;
  ballInOver: number;
  legalBall: boolean;
  batterName: string;
  nonStrikerName: string;
  bowlerName: string;
  runsOffBat: number;
  extras: number;
  extraType: string | null;
  totalRuns: number;
  isWicket: boolean;
  wicketType: string | null;
  dismissedPlayer: string | null;
  isFour: boolean;
  isSix: boolean;
  eventLabel: string;
  commentary: string;
  commentarySource: 'gemini' | 'fallback';
  createdAt: string;
}

export interface BattingStat {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isOut: boolean;
  dismissal: string;
  isOnStrike: boolean;
  isNonStriker: boolean;
}

export interface BowlingStat {
  name: string;
  legalBalls: number;
  overs: string;
  maidens: number;
  runsConceded: number;
  wickets: number;
  economy: number;
  wides: number;
  noBalls: number;
  isCurrentBowler: boolean;
}

export interface ExtrasBreakdown {
  total: number;
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
}

export interface FallOfWicket {
  wicketNumber: number;
  runs: number;
  overs: string;
  player: string;
  bowler: string;
  wicketType: string;
}

export interface OverSummary {
  inningsNumber: number;
  overNumber: number;
  displayOver: number; // 1-indexed over label
  runs: number;
  wickets: number;
  legalBalls: number;
  completed: boolean;
  cumulativeRuns: number;
  runRate: number;
  events: string[];
  bowlerName: string;
}

export interface InningsScoreboard {
  inningsNumber: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  target: number | null;
  requiredRunRate: number | null;
  extras: ExtrasBreakdown;
  batting: BattingStat[];
  bowling: BowlingStat[];
  fallOfWickets: FallOfWicket[];
  overSummaries: OverSummary[];
  currentOverBalls: BallRecord[];
  striker: BattingStat | null;
  nonStriker: BattingStat | null;
  currentBowler: BowlingStat | null;
  status: 'in_progress' | 'completed';
}

export interface MatchRecord {
  id: string;
  title: string;
  series: string;
  format: string;
  venue: string;
  teamA: string;
  teamAShort: string;
  teamB: string;
  teamBShort: string;
  oversLimit: number;
  status: 'upcoming' | 'live' | 'completed';
  currentInnings: number;
  simulatorRunning: boolean;
  simulatorIntervalMs: number;
  tossInfo: string;
  resultText: string | null;
  latestSeq: number;
}

export interface MatchDetailResponse {
  match: MatchRecord;
  innings: InningsScoreboard[];
  activeInnings: InningsScoreboard | null;
  recentBalls: BallRecord[];
  predictionWindow: {
    inningsNumber: number;
    targetOverNumber: number; // 0-indexed
    displayOver: number; // 1-indexed
    isLocked: boolean;
    currentOverNumber: number;
    ballsInCurrentOver: number;
    note: string;
  };
}

export interface MatchSummaryItem {
  id: string;
  title: string;
  series: string;
  format: string;
  venue: string;
  teamA: string;
  teamAShort: string;
  teamB: string;
  teamBShort: string;
  status: 'upcoming' | 'live' | 'completed';
  currentInnings: number;
  simulatorRunning: boolean;
  oversLimit: number;
  scoreSummary: {
    battingTeam: string;
    runs: number;
    wickets: number;
    overs: string;
    runRate: number;
    latestSeq: number;
  };
}

export interface PredictionRecord {
  id: number;
  matchId: string;
  inningsNumber: number;
  overNumber: number;
  displayOver: number;
  userId: number;
  userDisplayName: string;
  bucket: PredictionBucket;
  status: 'open' | 'locked' | 'settled';
  createdAt: string;
  result?: {
    actualRuns: number;
    actualBucket: PredictionBucket;
    points: number;
    outcome: 'exact' | 'adjacent' | 'miss';
    settledAt: string;
  } | null;
}

export interface LeaderboardEntry {
  rank: number;
  userId: number;
  displayName: string;
  totalPoints: number;
  predictionsCount: number;
  exactHits: number;
  adjacentHits: number;
  misses: number;
  accuracyPercent: number;
}

export interface ChatMessageRecord {
  id: number;
  matchId: string;
  userId: number;
  userDisplayName: string;
  userRole: UserRole;
  message: string;
  moderationStatus: string;
  createdAt: string;
}

export interface ModerationEventRecord {
  id: number;
  matchId: string;
  userId: number;
  userDisplayName: string;
  messagePreview: string;
  status: string;
  reason: string;
  source: string;
  createdAt: string;
}

export interface WsOutgoingMessage {
  type: 'ball' | 'commentary_update' | 'chat_message' | 'prediction_settled' | 'match_state' | 'pong' | 'replay_complete' | 'error';
  seq?: number;
  data?: unknown;
}

export interface AskMatchResponse {
  question: string;
  answer: string;
  grounded: boolean;
  refused: boolean;
  source: 'gemini' | 'verified_fallback';
  verifiedFacts: Array<{ label: string; value: string }>;
}

export interface AdminMonitoringData {
  activeConnectionsTotal: number;
  matchSubscribers: Record<string, number>;
  connections: Array<{
    id: string;
    matchId: string;
    connectedAt: string;
    lastSeqSent: number;
    replaying: boolean;
  }>;
  moderationEvents: ModerationEventRecord[];
  simulators: Array<{
    matchId: string;
    running: boolean;
    intervalMs: number;
    latestSeq: number;
  }>;
}
