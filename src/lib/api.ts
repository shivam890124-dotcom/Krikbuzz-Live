import type {
  AdminMonitoringData,
  AskMatchResponse,
  AuthUser,
  BallRecord,
  ChatMessageRecord,
  LeaderboardEntry,
  MatchDetailResponse,
  MatchSummaryItem,
  PredictionBucket,
  PredictionRecord,
} from '../types/cricket.ts';

// Hold session token strictly in JS memory (never localStorage/sessionStorage).
let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;
  constructor(message: string, status: number, data: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (inMemoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(url, { ...init, headers });
  const text = await res.text();
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = { error: text };
    }
  }
  if (!res.ok) {
    const errMsg = typeof json['error'] === 'string' ? json['error'] : `Request failed (${res.status})`;
    throw new ApiError(errMsg, res.status, json);
  }
  return json as T;
}

export const api = {
  health: () => apiFetch<{ status: string }>('/api/health'),

  signup: (email: string, password: string, displayName: string) =>
    apiFetch<{ token: string; user: AuthUser }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, displayName }),
    }),

  login: (email: string, password: string) =>
    apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  logout: () =>
    apiFetch<{ status: string }>('/api/auth/logout', { method: 'POST' }),

  me: () =>
    apiFetch<{ user: AuthUser; canClaimAdmin: boolean }>('/api/auth/me'),

  syncFirebase: (idToken: string) =>
    apiFetch<{ user: AuthUser }>('/api/auth/firebase-sync', {
      method: 'POST',
      headers: { Authorization: `Bearer ${idToken}` },
    }),

  claimAdmin: (passcode?: string) =>
    apiFetch<{ token: string; user: AuthUser }>('/api/auth/claim-admin', {
      method: 'POST',
      body: JSON.stringify(passcode ? { passcode } : {}),
    }),

  listMatches: () =>
    apiFetch<{ matches: MatchSummaryItem[] }>('/api/matches'),

  getMatch: (matchId: string) =>
    apiFetch<MatchDetailResponse>(`/api/matches/${encodeURIComponent(matchId)}`),

  getBallsSince: (matchId: string, since: number) =>
    apiFetch<{ matchId: string; since: number; balls: BallRecord[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`,
    ),

  getMyPredictions: (matchId: string) =>
    apiFetch<{ predictions: PredictionRecord[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions/me`,
    ),

  placePrediction: (matchId: string, bucket: PredictionBucket, inningsNumber?: number, overNumber?: number) =>
    apiFetch<{ prediction: PredictionRecord }>(
      `/api/matches/${encodeURIComponent(matchId)}/predictions`,
      {
        method: 'POST',
        body: JSON.stringify({ bucket, inningsNumber, overNumber }),
      },
    ),

  getLeaderboard: (matchId: string) =>
    apiFetch<{ matchId: string; leaderboard: LeaderboardEntry[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard`,
    ),

  getChat: (matchId: string) =>
    apiFetch<{ messages: ChatMessageRecord[] }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
    ),

  sendChat: (matchId: string, message: string) =>
    apiFetch<{ message: ChatMessageRecord }>(
      `/api/matches/${encodeURIComponent(matchId)}/chat`,
      {
        method: 'POST',
        body: JSON.stringify({ message }),
      },
    ),

  askMatch: (matchId: string, question: string) =>
    apiFetch<AskMatchResponse>(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    }),

  simulate: (
    matchId: string,
    payload: { action: 'step' | 'start' | 'stop' | 'reset' | 'set_interval'; intervalMs?: number },
  ) =>
    apiFetch<Record<string, unknown>>(
      `/api/matches/${encodeURIComponent(matchId)}/simulate`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    ),

  createMatch: (payload: {
    id: string;
    title: string;
    series?: string;
    venue: string;
    teamA: string;
    teamAShort: string;
    teamB: string;
    teamBShort: string;
    oversLimit?: number;
    startSimulator?: boolean;
  }) =>
    apiFetch<{ match: Record<string, unknown> }>('/api/admin/matches', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getAdminMonitoring: () =>
    apiFetch<AdminMonitoringData>('/api/admin/monitoring'),
};
