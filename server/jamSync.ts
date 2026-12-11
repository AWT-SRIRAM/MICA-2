import crypto from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import type {
  JamBridgeMode,
  JamParticipant,
  JamRoomState,
  Track,
} from '../src/shared/types.js';
import { unifiedMusicSearch } from './musicGateway.js';

interface ClientMeta {
  id: string;
  name: string;
  roomCode: string | null;
  ws: WebSocket;
}

interface AndroidBridgeRuntime {
  suffix: string;
  role: 'host' | 'listener';
  peerId: string;
  abortController: AbortController;
  heartbeatTimer?: ReturnType<typeof setInterval>;
  syncTimer?: ReturnType<typeof setInterval>;
  remotePeers: Map<string, number>;
  lastTrackKey: string;
  resolvingKey: string;
}

interface InternalRoom {
  state: JamRoomState;
  clients: Map<string, ClientMeta>;
  androidBridge?: AndroidBridgeRuntime;
}

const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const NTFY_BASE = 'https://ntfy.sh';
const rooms = new Map<string, InternalRoom>();
const resolvedTrackCache = new Map<string, Track>();

function generateWebRoomCode(): string {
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

function generateAndroidJamCode(): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    const code = `JAM-${suffix}`;
    if (!rooms.has(code)) return code;
  }
  return `JAM-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Listener';
  const cleaned = raw.trim().slice(0, 28);
  return cleaned || 'Listener';
}

function parseRoomCodeInput(raw: unknown): {
  code: string;
  isAndroidJam: boolean;
  ntfySuffix?: string;
} | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toUpperCase();

  // MICA Android JAM-XXXX format (4 to 8 alphanumeric suffix)
  const jamMatch = /^JAM-?([A-Z0-9]{4,8})$/.exec(trimmed);
  if (jamMatch) {
    const suffix = jamMatch[1];
    return {
      code: `JAM-${suffix}`,
      isAndroidJam: true,
      ntfySuffix: suffix.toLowerCase(),
    };
  }

  // Standard 6-character instant Web Jam room
  const cleaned = trimmed.replace(/[^A-Z0-9]/g, '');
  if (cleaned.length === 6) {
    return {
      code: cleaned,
      isAndroidJam: false,
    };
  }

  return null;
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

function isSafeNtfySuffix(suffix: string): boolean {
  return /^[a-z0-9]{4,8}$/.test(suffix);
}

async function publishNtfyJson(topic: string, body: Record<string, unknown>): Promise<void> {
  try {
    await fetch(`${NTFY_BASE}/${encodeURIComponent(topic)}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'User-Agent': 'MICA-Web-Bridge/1.0',
      },
      body: JSON.stringify(body),
    });
  } catch {
    // Non-fatal network blip
  }
}

async function publishAndroidSyncPacket(room: InternalRoom): Promise<void> {
  const bridge = room.androidBridge;
  if (!bridge || bridge.role !== 'host' || !isSafeNtfySuffix(bridge.suffix)) return;

  const track = room.state.currentTrack;
  const now = Date.now();
  const posSec = computeCurrentPosition(room.state, now);

  let thumbUri = track?.artworkUrl || '';
  if (thumbUri.startsWith('/api/music/artwork?url=')) {
    try {
      thumbUri = decodeURIComponent(thumbUri.slice('/api/music/artwork?url='.length));
    } catch {
      thumbUri = '';
    }
  }

  // Matches MICA Android JamSyncController.kt SYNC schema byte-for-byte
  const packet = {
    action: 'SYNC',
    uri: track ? `resolve://${track.title} ${track.artist}` : '',
    title: track?.title || '',
    artist: track?.artist || '',
    thumbUri,
    pos: Math.round(posSec * 1000),
    dur: Math.round((track?.durationSec || 0) * 1000),
    playing: room.state.isPlaying,
    peerCount: room.state.participants.length,
    serverTime: now,
  };

  await publishNtfyJson(`mica_jam_${bridge.suffix}`, packet);
}

function rebuildParticipantsWithRemotePeers(room: InternalRoom): void {
  const bridge = room.androidBridge;
  if (!bridge) return;
  const now = Date.now();

  // Prune Android peers silent for > 20s (matching JamSyncController.kt)
  for (const [peerId, lastSeen] of bridge.remotePeers.entries()) {
    if (now - lastSeen > 20_000) {
      bridge.remotePeers.delete(peerId);
    }
  }

  const localParticipants: JamParticipant[] = Array.from(room.clients.values()).map((c) => ({
    id: c.id,
    name: c.name,
    role: room.state.hostId === c.id ? 'host' : 'listener',
    joinedAt:
      room.state.participants.find((p) => p.id === c.id)?.joinedAt || now,
  }));

  if (bridge.role === 'listener') {
    localParticipants.unshift({
      id: 'android-host',
      name: 'MICA Android Host',
      role: 'host',
      joinedAt: now,
    });
  } else {
    let idx = 1;
    for (const [peerId, lastSeen] of bridge.remotePeers.entries()) {
      localParticipants.push({
        id: `android:${peerId}`,
        name: `Android Peer ${idx++}`,
        role: 'listener',
        joinedAt: lastSeen,
      });
    }
  }

  room.state.participants = localParticipants;
}

async function consumeNtfyRawStream(
  topic: string,
  signal: AbortSignal,
  onLine: (line: string) => void
): Promise<void> {
  while (!signal.aborted) {
    try {
      const res = await fetch(`${NTFY_BASE}/${encodeURIComponent(topic)}/raw`, {
        signal,
        headers: {
          'User-Agent': 'MICA-Web-Bridge/1.0',
          Accept: 'text/plain',
        },
      });
      if (!res.ok || !res.body) {
        await new Promise((r) => setTimeout(r, 2500));
        continue;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nlIndex: number;
        while ((nlIndex = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, nlIndex).trim();
          buffer = buffer.slice(nlIndex + 1);
          if (line) onLine(line);
        }
      }
    } catch {
      if (signal.aborted) return;
      await new Promise((r) => setTimeout(r, 2500));
    }
  }
}

function startAndroidHostBridge(room: InternalRoom, suffix: string): void {
  if (!isSafeNtfySuffix(suffix)) return;
  const abortController = new AbortController();
  const runtime: AndroidBridgeRuntime = {
    suffix,
    role: 'host',
    peerId: `web_host_${crypto.randomInt(100000, 999999)}`,
    abortController,
    remotePeers: new Map(),
    lastTrackKey: '',
    resolvingKey: '',
  };
  room.androidBridge = runtime;

  // Listen to control topic for Android listener PING heartbeats
  void consumeNtfyRawStream(`mica_jam_${suffix}_ctl`, abortController.signal, (line) => {
    try {
      const msg = JSON.parse(line) as { action?: string; peerId?: string };
      if (msg.action === 'PING' && typeof msg.peerId === 'string') {
        const prevSize = runtime.remotePeers.size;
        runtime.remotePeers.set(msg.peerId.slice(0, 32), Date.now());
        if (runtime.remotePeers.size !== prevSize) {
          rebuildParticipantsWithRemotePeers(room);
          room.state.version += 1;
          broadcastRoomState(room);
        }
      }
    } catch {
      // Ignore non-JSON control lines
    }
  });

  // Periodic sync broadcast + stale Android peer cleanup
  runtime.syncTimer = setInterval(() => {
    const before = runtime.remotePeers.size;
    rebuildParticipantsWithRemotePeers(room);
    if (runtime.remotePeers.size !== before) {
      room.state.version += 1;
      broadcastRoomState(room);
    }
    if (room.state.currentTrack) {
      void publishAndroidSyncPacket(room);
    }
  }, 3000);

  // Publish initial state immediately if a track is loaded
  if (room.state.currentTrack) {
    void publishAndroidSyncPacket(room);
  }
}

function startAndroidListenerBridge(room: InternalRoom, suffix: string): void {
  if (!isSafeNtfySuffix(suffix)) return;
  const abortController = new AbortController();
  const peerId = `listener_${crypto.randomInt(100000, 999999)}`;
  const runtime: AndroidBridgeRuntime = {
    suffix,
    role: 'listener',
    peerId,
    abortController,
    remotePeers: new Map(),
    lastTrackKey: '',
    resolvingKey: '',
  };
  room.androidBridge = runtime;

  // Send 4s PING heartbeats to Android host control topic
  const sendPing = () => {
    void publishNtfyJson(`mica_jam_${suffix}_ctl`, {
      action: 'PING',
      peerId,
    });
  };
  sendPing();
  runtime.heartbeatTimer = setInterval(sendPing, 4000);

  // Subscribe to Android host SYNC packets
  void consumeNtfyRawStream(`mica_jam_${suffix}`, abortController.signal, (line) => {
    let packet: {
      action?: string;
      uri?: string;
      title?: string;
      artist?: string;
      thumbUri?: string;
      pos?: number;
      dur?: number;
      playing?: boolean;
      serverTime?: number;
    };
    try {
      packet = JSON.parse(line) as typeof packet;
    } catch {
      return;
    }
    if (packet.action !== 'SYNC') return;

    const title = (packet.title || '').trim();
    const artist = (packet.artist || '').trim();
    const posSec = Math.max(0, Number(packet.pos || 0) / 1000);
    const isPlaying = Boolean(packet.playing);
    const trackKey = `${title.toLowerCase()}::${artist.toLowerCase()}`;

    const applyAndBroadcast = (resolvedTrack: Track | null) => {
      const now = Date.now();
      const trackChanged =
        (resolvedTrack?.id || '') !== (room.state.currentTrack?.id || '');

      if (resolvedTrack) {
        room.state.currentTrack = resolvedTrack;
      }
      room.state.isPlaying = isPlaying;
      room.state.anchorPositionSec = posSec;
      room.state.anchorServerTimeMs = now;
      room.state.version += 1;

      if (trackChanged) {
        broadcastRoomState(room);
      } else {
        for (const client of room.clients.values()) {
          sendJson(client.ws, {
            type: 'sync:tick',
            serverTimeMs: now,
            isPlaying,
            expectedPositionSec: posSec,
            version: room.state.version,
          });
        }
      }
    };

    if (!title) {
      applyAndBroadcast(null);
      return;
    }

    if (trackKey === runtime.lastTrackKey && room.state.currentTrack) {
      applyAndBroadcast(room.state.currentTrack);
      return;
    }

    const cached = resolvedTrackCache.get(trackKey);
    if (cached) {
      runtime.lastTrackKey = trackKey;
      applyAndBroadcast(cached);
      return;
    }

    if (runtime.resolvingKey === trackKey) return;
    runtime.resolvingKey = trackKey;

    void unifiedMusicSearch(`${title} ${artist}`.trim(), 'all', 2)
      .then((res) => {
        const matched = res.tracks[0];
        if (matched) {
          resolvedTrackCache.set(trackKey, matched);
          runtime.lastTrackKey = trackKey;
          applyAndBroadcast(matched);
        }
      })
      .finally(() => {
        if (runtime.resolvingKey === trackKey) {
          runtime.resolvingKey = '';
        }
      });
  });
}

function teardownAndroidBridge(room: InternalRoom): void {
  const bridge = room.androidBridge;
  if (!bridge) return;
  bridge.abortController.abort();
  if (bridge.heartbeatTimer) clearInterval(bridge.heartbeatTimer);
  if (bridge.syncTimer) clearInterval(bridge.syncTimer);
  room.androidBridge = undefined;
}

function removeClientFromRoom(meta: ClientMeta): void {
  if (!meta.roomCode) return;
  const room = rooms.get(meta.roomCode);
  meta.roomCode = null;
  if (!room) return;

  room.clients.delete(meta.id);
  room.state.participants = room.state.participants.filter((p) => p.id !== meta.id);

  if (room.clients.size === 0) {
    teardownAndroidBridge(room);
    rooms.delete(room.state.roomCode);
    return;
  }

  // Promote oldest remaining participant to host if local host left
  if (
    room.state.hostId === meta.id &&
    room.androidBridge?.role !== 'listener' &&
    room.state.participants.length > 0
  ) {
    const nextHost = room.state.participants.find((p) => room.clients.has(p.id));
    if (nextHost) {
      nextHost.role = 'host';
      room.state.hostId = nextHost.id;
    }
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

  wss.on('close', () => {
    clearInterval(heartbeat);
    for (const room of rooms.values()) {
      teardownAndroidBridge(room);
    }
  });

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
        const bridgeMode: JamBridgeMode =
          msg.bridgeMode === 'android-ntfy' ? 'android-ntfy' : 'ws';
        const roomCode =
          bridgeMode === 'android-ntfy' ? generateAndroidJamCode() : generateWebRoomCode();
        const initialTrack = (msg.currentTrack as Track | null) || null;
        const initialPos =
          typeof msg.positionSec === 'number' &&
          Number.isFinite(msg.positionSec) &&
          msg.positionSec >= 0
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
            bridgeMode,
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

        if (bridgeMode === 'android-ntfy') {
          const suffix = roomCode.replace(/^JAM-/i, '').toLowerCase();
          startAndroidHostBridge(room, suffix);
        }

        broadcastRoomState(room);
        return;
      }

      if (type === 'room:join') {
        const parsed = parseRoomCodeInput(msg.roomCode);
        if (!parsed) {
          sendJson(ws, {
            type: 'error',
            message: 'Enter a 6-character Web code or a MICA Android JAM-XXXX code.',
          });
          return;
        }

        let room = rooms.get(parsed.code);

        // If joining an Android JAM-XXXX room not hosted locally, spin up live ntfy.sh listener bridge
        if (!room && parsed.isAndroidJam && parsed.ntfySuffix) {
          removeClientFromRoom(meta);
          meta.name = sanitizeName(msg.name);
          meta.roomCode = parsed.code;

          room = {
            state: {
              roomCode: parsed.code,
              hostId: 'android-host',
              bridgeMode: 'android-ntfy',
              participants: [
                {
                  id: 'android-host',
                  name: 'MICA Android Host',
                  role: 'host',
                  joinedAt: Date.now(),
                },
                {
                  id: meta.id,
                  name: meta.name,
                  role: 'listener',
                  joinedAt: Date.now(),
                },
              ],
              currentTrack: null,
              queue: [],
              isPlaying: false,
              anchorPositionSec: 0,
              anchorServerTimeMs: Date.now(),
              version: 1,
            },
            clients: new Map([[meta.id, meta]]),
          };
          rooms.set(parsed.code, room);
          startAndroidListenerBridge(room, parsed.ntfySuffix);
          broadcastRoomState(room);
          return;
        }

        if (!room) {
          sendJson(ws, { type: 'error', message: `Jam room ${parsed.code} was not found.` });
          return;
        }

        removeClientFromRoom(meta);
        meta.name = sanitizeName(msg.name);
        meta.roomCode = parsed.code;
        room.clients.set(meta.id, meta);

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
          msg.currentTrack !== undefined
            ? (msg.currentTrack as Track | null)
            : room.state.currentTrack;
        const isPlaying =
          typeof msg.isPlaying === 'boolean' ? msg.isPlaying : room.state.isPlaying;
        const positionSec =
          typeof msg.positionSec === 'number' &&
          Number.isFinite(msg.positionSec) &&
          msg.positionSec >= 0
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

        if (room.androidBridge?.role === 'host') {
          void publishAndroidSyncPacket(room);
        }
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
