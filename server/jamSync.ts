import crypto from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import type { JamParticipant, JamRoomState, Track } from '../src/shared/types.js';

interface ClientMeta {
  id: string;
  name: string;
  roomCode: string | null;
  ws: WebSocket;
}

interface InternalRoom {
  state: JamRoomState;
  clients: Map<string, ClientMeta>;
}

const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const rooms = new Map<string, InternalRoom>();

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) {
      code += ROOM_CHARS[bytes[i] % ROOM_CHARS.length];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Listener';
  const cleaned = raw.trim().slice(0, 28);
  return cleaned || 'Listener';
}

function sanitizeRoomCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return cleaned.length === 6 ? cleaned : null;
}

function computeCurrentPosition(state: JamRoomState, nowMs = Date.now()): number {
  if (!state.isPlaying) return state.anchorPositionSec;
  const elapsedSec = Math.max(0, (nowMs - state.anchorServerTimeMs) / 1000);
  const nextPos = state.anchorPositionSec + elapsedSec;
  if (state.currentTrack && state.currentTrack.durationSec > 0) {
    return Math.min(nextPos, state.currentTrack.durationSec);
  }
  return nextPos;
}

function broadcastRoomState(room: InternalRoom): void {
  const payload = JSON.stringify({
    type: 'room:state',
    serverTimeMs: Date.now(),
    state: room.state,
  });
  for (const client of room.clients.values()) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

function sendJson(ws: WebSocket, data: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

function removeClientFromRoom(meta: ClientMeta): void {
  if (!meta.roomCode) return;
  const room = rooms.get(meta.roomCode);
  meta.roomCode = null;
  if (!room) return;

  room.clients.delete(meta.id);
  room.state.participants = room.state.participants.filter((p) => p.id !== meta.id);

  if (room.clients.size === 0) {
    rooms.delete(room.state.roomCode);
    return;
  }

  // Promote oldest remaining participant to host if host left
  if (room.state.hostId === meta.id && room.state.participants.length > 0) {
    const nextHost = room.state.participants[0];
    nextHost.role = 'host';
    room.state.hostId = nextHost.id;
  }

  room.state.version += 1;
  broadcastRoomState(room);
}

export function attachJamSyncServer(httpServer: HttpServer): WebSocketServer {
  const wss = new WebSocketServer({
    server: httpServer,
    path: '/ws/jam',
    maxPayload: 32 * 1024,
  });

  // Heartbeat keeps connections healthy across reverse proxies & syncs drift clocks
  const heartbeat = setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      for (const client of room.clients.values()) {
        if (client.ws.readyState === WebSocket.OPEN) {
          sendJson(client.ws, {
            type: 'sync:tick',
            serverTimeMs: now,
            isPlaying: room.state.isPlaying,
            expectedPositionSec: computeCurrentPosition(room.state, now),
            version: room.state.version,
          });
        }
      }
    }
  }, 4000);

  wss.on('close', () => clearInterval(heartbeat));

  wss.on('connection', (ws) => {
    const meta: ClientMeta = {
      id: crypto.randomUUID(),
      name: 'Listener',
      roomCode: null,
      ws,
    };

    sendJson(ws, {
      type: 'connected',
      clientId: meta.id,
      serverTimeMs: Date.now(),
    });

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = msg.type;
      if (typeof type !== 'string') return;

      if (type === 'clock:ping') {
        sendJson(ws, {
          type: 'clock:pong',
          clientTimeMs: typeof msg.clientTimeMs === 'number' ? msg.clientTimeMs : Date.now(),
          serverTimeMs: Date.now(),
        });
        return;
      }

      if (type === 'room:create') {
        removeClientFromRoom(meta);
        meta.name = sanitizeName(msg.name);
        const roomCode = generateRoomCode();
        const initialTrack = (msg.currentTrack as Track | null) || null;
        const initialPos =
          typeof msg.positionSec === 'number' && Number.isFinite(msg.positionSec) && msg.positionSec >= 0
            ? msg.positionSec
            : 0;
        const initialPlaying = Boolean(msg.isPlaying);
        const initialQueue = Array.isArray(msg.queue) ? (msg.queue as Track[]).slice(0, 50) : [];

        const hostParticipant: JamParticipant = {
          id: meta.id,
          name: meta.name,
          role: 'host',
          joinedAt: Date.now(),
        };

        const room: InternalRoom = {
          state: {
            roomCode,
            hostId: meta.id,
            participants: [hostParticipant],
            currentTrack: initialTrack,
            queue: initialQueue,
            isPlaying: initialPlaying,
            anchorPositionSec: initialPos,
            anchorServerTimeMs: Date.now(),
            version: 1,
          },
          clients: new Map([[meta.id, meta]]),
        };
        meta.roomCode = roomCode;
        rooms.set(roomCode, room);
        broadcastRoomState(room);
        return;
      }

      if (type === 'room:join') {
        const roomCode = sanitizeRoomCode(msg.roomCode);
        if (!roomCode) {
          sendJson(ws, { type: 'error', message: 'Enter a valid 6-character room code.' });
          return;
        }
        const room = rooms.get(roomCode);
        if (!room) {
          sendJson(ws, { type: 'error', message: `Jam room ${roomCode} was not found.` });
          return;
        }

        removeClientFromRoom(meta);
        meta.name = sanitizeName(msg.name);
        meta.roomCode = roomCode;
        room.clients.set(meta.id, meta);

        // Idempotent add
        if (!room.state.participants.some((p) => p.id === meta.id)) {
          room.state.participants.push({
            id: meta.id,
            name: meta.name,
            role: 'listener',
            joinedAt: Date.now(),
          });
        }
        room.state.version += 1;
        broadcastRoomState(room);
        return;
      }

      if (type === 'room:leave') {
        removeClientFromRoom(meta);
        sendJson(ws, { type: 'room:left' });
        return;
      }

      // Host-only playback mutations
      if (!meta.roomCode) return;
      const room = rooms.get(meta.roomCode);
      if (!room || room.state.hostId !== meta.id) return;

      const now = Date.now();

      if (type === 'playback:update') {
        const currentTrack =
          msg.currentTrack !== undefined ? (msg.currentTrack as Track | null) : room.state.currentTrack;
        const isPlaying =
          typeof msg.isPlaying === 'boolean' ? msg.isPlaying : room.state.isPlaying;
        const positionSec =
          typeof msg.positionSec === 'number' && Number.isFinite(msg.positionSec) && msg.positionSec >= 0
            ? msg.positionSec
            : computeCurrentPosition(room.state, now);
        const queue = Array.isArray(msg.queue) ? (msg.queue as Track[]).slice(0, 50) : room.state.queue;

        room.state.currentTrack = currentTrack;
        room.state.isPlaying = isPlaying;
        room.state.anchorPositionSec = positionSec;
        room.state.anchorServerTimeMs = now;
        room.state.queue = queue;
        room.state.version += 1;
        broadcastRoomState(room);
      }
    });

    ws.on('close', () => {
      removeClientFromRoom(meta);
    });
  });

  return wss;
}

export function getActiveJamRoomCount(): number {
  return rooms.size;
}
