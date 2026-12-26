import crypto from 'crypto';
import type { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { and, asc, eq, gt } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { balls } from '../db/schema.ts';
import type { BallRecord, WsOutgoingMessage } from '../types/cricket.ts';

interface ClientEntry {
  id: string;
  socket: WebSocket;
  matchId: string;
  connectedAt: string;
  lastSeqSent: number;
  replaying: boolean;
  isAlive: boolean;
  buffer: WsOutgoingMessage[];
  seenBallSeqs: Set<number>;
}

const clients = new Map<string, ClientEntry>();
const matchRooms = new Map<string, Set<string>>();

function safeSend(client: ClientEntry, msg: WsOutgoingMessage): void {
  if (client.socket.readyState !== WebSocket.OPEN) return;
  try {
    client.socket.send(JSON.stringify(msg));
  } catch (error) {
    console.error('WebSocket send failed:', error);
  }
}

function deliverToClient(client: ClientEntry, msg: WsOutgoingMessage): void {
  if (client.replaying) {
    // Prevent replay/live race conditions: buffer live events until DB replay completes.
    if (client.buffer.length < 500) {
      client.buffer.push(msg);
    }
    return;
  }

  if (msg.type === 'ball' && typeof msg.seq === 'number') {
    if (msg.seq <= client.lastSeqSent || client.seenBallSeqs.has(msg.seq)) {
      return; // Deduplicate strictly
    }
    client.lastSeqSent = msg.seq;
    client.seenBallSeqs.add(msg.seq);
    // Bound seen set size to prevent unbounded growth
    if (client.seenBallSeqs.size > 1000) {
      const oldest = client.seenBallSeqs.values().next().value;
      if (typeof oldest === 'number') client.seenBallSeqs.delete(oldest);
    }
  }

  safeSend(client, msg);
}

export function broadcastToMatch(matchId: string, msg: WsOutgoingMessage): void {
  const room = matchRooms.get(matchId);
  if (!room || room.size === 0) return;

  for (const clientId of room) {
    const client = clients.get(clientId);
    if (client) {
      deliverToClient(client, msg);
    }
  }
}

export function broadcastBall(matchId: string, ball: BallRecord): void {
  broadcastToMatch(matchId, {
    type: 'ball',
    seq: ball.seq,
    data: ball,
  });
}

function mapBallRow(row: typeof balls.$inferSelect): BallRecord {
  return {
    id: row.id,
    matchId: row.matchId,
    inningsNumber: row.inningsNumber,
    seq: row.seq,
    overNumber: row.overNumber,
    ballInOver: row.ballInOver,
    legalBall: row.legalBall,
    batterName: row.batterName,
    nonStrikerName: row.nonStrikerName,
    bowlerName: row.bowlerName,
    runsOffBat: row.runsOffBat,
    extras: row.extras,
    extraType: row.extraType,
    totalRuns: row.totalRuns,
    isWicket: row.isWicket,
    wicketType: row.wicketType,
    dismissedPlayer: row.dismissedPlayer,
    isFour: row.isFour,
    isSix: row.isSix,
    eventLabel: row.eventLabel,
    commentary: row.commentary,
    commentarySource: row.commentarySource === 'gemini' ? 'gemini' : 'fallback',
    createdAt: row.createdAt.toISOString(),
  };
}

async function replayMissedBalls(client: ClientEntry, since: number): Promise<void> {
  try {
    const missedRows = await db
      .select()
      .from(balls)
      .where(and(eq(balls.matchId, client.matchId), gt(balls.seq, since)))
      .orderBy(asc(balls.seq));

    if (client.socket.readyState !== WebSocket.OPEN) {
      return;
    }

    let replayedCount = 0;
    for (const row of missedRows) {
      const ball = mapBallRow(row);
      if (ball.seq > client.lastSeqSent && !client.seenBallSeqs.has(ball.seq)) {
        safeSend(client, {
          type: 'ball',
          seq: ball.seq,
          data: ball,
        });
        client.lastSeqSent = ball.seq;
        client.seenBallSeqs.add(ball.seq);
        replayedCount += 1;
      }
    }

    // Flush buffered live events that arrived while DB query was in flight.
    const pending = client.buffer.splice(0, client.buffer.length);
    // Sort any buffered ball messages strictly ascending by seq
    const bufferedBalls = pending
      .filter((m): m is WsOutgoingMessage & { seq: number } => m.type === 'ball' && typeof m.seq === 'number')
      .sort((a, b) => a.seq - b.seq);
    const otherBuffered = pending.filter((m) => m.type !== 'ball');

    for (const msg of bufferedBalls) {
      if (msg.seq > client.lastSeqSent && !client.seenBallSeqs.has(msg.seq)) {
        safeSend(client, msg);
        client.lastSeqSent = msg.seq;
        client.seenBallSeqs.add(msg.seq);
      }
    }
    for (const msg of otherBuffered) {
      safeSend(client, msg);
    }

    safeSend(client, {
      type: 'replay_complete',
      seq: client.lastSeqSent,
      data: { replayedCount, lastSeq: client.lastSeqSent },
    });
  } catch (error) {
    console.error('WebSocket replay failed:', error);
    safeSend(client, {
      type: 'error',
      data: { message: 'Replay temporarily unavailable. Please reconnect.' },
    });
  } finally {
    client.replaying = false;
  }
}

export function attachWebSocketServer(httpServer: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (socket: WebSocket, req) => {
    const reqUrl = new URL(req.url || '/ws', 'http://localhost');
    const matchId = (reqUrl.searchParams.get('matchId') || 'demo').trim();
    const sinceRaw = reqUrl.searchParams.get('since');
    const parsedSince = sinceRaw !== null ? Number.parseInt(sinceRaw, 10) : 0;
    const since = Number.isFinite(parsedSince) && parsedSince >= 0 ? parsedSince : 0;

    const clientId = crypto.randomUUID();
    const entry: ClientEntry = {
      id: clientId,
      socket,
      matchId,
      connectedAt: new Date().toISOString(),
      lastSeqSent: since,
      replaying: true,
      isAlive: true,
      buffer: [],
      seenBallSeqs: new Set<number>(),
    };

    clients.set(clientId, entry);
    let room = matchRooms.get(matchId);
    if (!room) {
      room = new Set<string>();
      matchRooms.set(matchId, room);
    }
    room.add(clientId);

    socket.on('pong', () => {
      entry.isAlive = true;
    });

    socket.on('message', (data) => {
      try {
        const text = data.toString();
        const parsed = JSON.parse(text) as { type?: string };
        if (parsed.type === 'ping') {
          safeSend(entry, { type: 'pong', data: { ts: Date.now() } });
        }
      } catch {
        // Ignore malformed client frames cleanly
      }
    });

    const cleanup = () => {
      clients.delete(clientId);
      const r = matchRooms.get(matchId);
      if (r) {
        r.delete(clientId);
        if (r.size === 0) {
          matchRooms.delete(matchId);
        }
      }
    };

    socket.on('close', cleanup);
    socket.on('error', cleanup);

    // Kick off race-free DB replay of missed balls in ascending order
    void replayMissedBalls(entry, since);
  });

  // Heartbeat sweep every 25s to detect and clean up stale sockets
  const heartbeatTimer = setInterval(() => {
    for (const [clientId, client] of clients.entries()) {
      if (!client.isAlive) {
        clients.delete(clientId);
        const room = matchRooms.get(client.matchId);
        if (room) {
          room.delete(clientId);
          if (room.size === 0) matchRooms.delete(client.matchId);
        }
        try {
          client.socket.terminate();
        } catch {
          // ignore
        }
        continue;
      }
      client.isAlive = false;
      try {
        client.socket.ping();
      } catch {
        // ignore
      }
    }
  }, 25000);

  wss.on('close', () => {
    clearInterval(heartbeatTimer);
  });

  return wss;
}

export function getWsStats(): {
  activeConnectionsTotal: number;
  matchSubscribers: Record<string, number>;
  connections: Array<{
    id: string;
    matchId: string;
    connectedAt: string;
    lastSeqSent: number;
    replaying: boolean;
  }>;
} {
  const matchSubscribers: Record<string, number> = {};
  for (const [matchId, room] of matchRooms.entries()) {
    matchSubscribers[matchId] = room.size;
  }

  const connections = Array.from(clients.values()).map((c) => ({
    id: c.id.slice(0, 8),
    matchId: c.matchId,
    connectedAt: c.connectedAt,
    lastSeqSent: c.lastSeqSent,
    replaying: c.replaying,
  }));

  return {
    activeConnectionsTotal: clients.size,
    matchSubscribers,
    connections,
  };
}
