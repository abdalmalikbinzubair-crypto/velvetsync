import express from 'express';
import cors from 'cors';
import http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import crypto from 'node:crypto';

const PORT = Number(process.env.PORT || 8080);

const app = express();
app.use(cors());
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    rooms: rooms.size,
    uptime: process.uptime(),
  });
});

interface Client {
  id: string;
  ws: WebSocket;
  roomId: string;
  nickname: string;
  clientType: 'web' | 'extension';
  inVoice: boolean;
  muted: boolean;
  deafened: boolean;
  speaking: boolean;
  isSharingScreen: boolean;
  isAlive: boolean;
}

interface PlaybackState {
  isPlaying: boolean;
  currentTime: number;
  playbackRate: number;
  mediaUrl: string;
  mediaTitle: string;
  updatedAt: number; // server epoch ms
  updatedBy: string;
}

interface Room {
  id: string;
  clients: Map<string, Client>;
  playback: PlaybackState;
}

const rooms = new Map<string, Room>();

function getOrCreateRoom(roomId: string): Room {
  let room = rooms.get(roomId);
  if (!room) {
    room = {
      id: roomId,
      clients: new Map(),
      playback: {
        isPlaying: false,
        currentTime: 0,
        playbackRate: 1,
        mediaUrl: '',
        mediaTitle: '',
        updatedAt: Date.now(),
        updatedBy: '',
      },
    };
    rooms.set(roomId, room);
  }
  return room;
}

function serializeParticipants(room: Room) {
  return Array.from(room.clients.values()).map((c) => ({
    id: c.id,
    nickname: c.nickname,
    clientType: c.clientType,
    inVoice: c.inVoice,
    muted: c.muted,
    deafened: c.deafened,
    speaking: c.speaking,
    isSharingScreen: c.isSharingScreen,
  }));
}

function getEffectivePlayback(playback: PlaybackState): PlaybackState {
  if (!playback.isPlaying) return playback;
  const elapsedSec = (Date.now() - playback.updatedAt) / 1000;
  return {
    ...playback,
    currentTime: Math.max(0, playback.currentTime + elapsedSec * playback.playbackRate),
    updatedAt: Date.now(),
  };
}

function send(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcast(room: Room, payload: Record<string, unknown>, excludeClientId?: string) {
  const data = JSON.stringify(payload);
  for (const client of room.clients.values()) {
    if (client.id !== excludeClientId && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(data);
    }
  }
}

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  let currentClient: Client | null = null;

  ws.on('pong', () => {
    if (currentClient) currentClient.isAlive = true;
  });

  ws.on('message', (raw) => {
    let msg: Record<string, any>;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    if (msg.type === 'join') {
      const roomId = String(msg.roomId || '').trim().toUpperCase().slice(0, 16);
      const nickname = String(msg.nickname || 'Guest').trim().slice(0, 24) || 'Guest';
      const clientType = msg.clientType === 'extension' ? 'extension' : 'web';

      if (!roomId) {
        send(ws, { type: 'error', message: 'Room ID is required.' });
        return;
      }

      // Leave previous room if re-joining
      if (currentClient) {
        leaveRoom(currentClient);
      }

      const room = getOrCreateRoom(roomId);
      const id = crypto.randomUUID();
      currentClient = {
        id,
        ws,
        roomId,
        nickname,
        clientType,
        inVoice: false,
        muted: false,
        deafened: false,
        speaking: false,
        isSharingScreen: false,
        isAlive: true,
      };
      room.clients.set(id, currentClient);

      send(ws, {
        type: 'joined',
        clientId: id,
        roomId,
        playback: getEffectivePlayback(room.playback),
        participants: serializeParticipants(room),
      });

      broadcast(
        room,
        {
          type: 'participants_updated',
          participants: serializeParticipants(room),
        },
        id
      );
      return;
    }

    if (!currentClient) return;
    const room = rooms.get(currentClient.roomId);
    if (!room) return;

    switch (msg.type) {
      case 'playback_event': {
        const eventName = String(msg.event || '');
        const currentTime = Number(msg.currentTime ?? room.playback.currentTime);
        const playbackRate = Number(msg.playbackRate ?? room.playback.playbackRate ?? 1);
        const isPlaying =
          typeof msg.isPlaying === 'boolean' ? msg.isPlaying : room.playback.isPlaying;
        const mediaUrl = typeof msg.mediaUrl === 'string' ? msg.mediaUrl : room.playback.mediaUrl;
        const mediaTitle =
          typeof msg.mediaTitle === 'string' ? msg.mediaTitle : room.playback.mediaTitle;

        room.playback = {
          isPlaying,
          currentTime: Number.isFinite(currentTime) ? currentTime : 0,
          playbackRate: Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1,
          mediaUrl,
          mediaTitle,
          updatedAt: Date.now(),
          updatedBy: currentClient.nickname,
        };

        broadcast(
          room,
          {
            type: 'playback_sync',
            event: eventName,
            playback: room.playback,
            senderId: currentClient.id,
          },
          currentClient.id
        );
        break;
      }

      case 'request_sync': {
        send(ws, {
          type: 'playback_sync',
          event: 'sync',
          playback: getEffectivePlayback(room.playback),
          senderId: 'server',
        });
        break;
      }

      case 'voice_state': {
        if (typeof msg.inVoice === 'boolean') currentClient.inVoice = msg.inVoice;
        if (typeof msg.muted === 'boolean') currentClient.muted = msg.muted;
        if (typeof msg.deafened === 'boolean') currentClient.deafened = msg.deafened;
        if (typeof msg.speaking === 'boolean') currentClient.speaking = msg.speaking;

        broadcast(room, {
          type: 'participants_updated',
          participants: serializeParticipants(room),
        });
        break;
      }

      case 'screen_state': {
        if (typeof msg.isSharingScreen === 'boolean') {
          currentClient.isSharingScreen = msg.isSharingScreen;
        }
        broadcast(room, {
          type: 'participants_updated',
          participants: serializeParticipants(room),
        });
        break;
      }

      case 'chat_message': {
        const text = String(msg.text || '').trim().slice(0, 400);
        if (!text) break;
        broadcast(room, {
          type: 'chat_message',
          message: {
            id: crypto.randomUUID(),
            senderId: currentClient.id,
            sender: currentClient.nickname,
            text,
            timestamp: Date.now(),
          },
        });
        break;
      }

      case 'reaction': {
        const emoji = String(msg.emoji || '').slice(0, 8);
        if (!emoji) break;
        broadcast(room, {
          type: 'reaction',
          reaction: {
            id: crypto.randomUUID(),
            emoji,
            sender: currentClient.nickname,
          },
        });
        break;
      }

      case 'rtc_offer':
      case 'rtc_answer':
      case 'rtc_ice':
      case 'screen_request':
      case 'screen_offer':
      case 'screen_answer':
      case 'screen_ice': {
        const targetId = String(msg.targetId || '');
        const target = room.clients.get(targetId);
        if (target) {
          send(target.ws, {
            type: msg.type,
            senderId: currentClient.id,
            payload: msg.payload,
          });
        }
        break;
      }

      default:
        break;
    }
  });

  ws.on('close', () => {
    if (currentClient) {
      leaveRoom(currentClient);
      currentClient = null;
    }
  });
});

function leaveRoom(client: Client) {
  const room = rooms.get(client.roomId);
  if (!room) return;
  room.clients.delete(client.id);
  if (room.clients.size === 0) {
    rooms.delete(room.id);
  } else {
    broadcast(room, {
      type: 'peer_left',
      clientId: client.id,
      participants: serializeParticipants(room),
    });
  }
}

// Heartbeat interval to drop stale sockets
const heartbeat = setInterval(() => {
  for (const room of rooms.values()) {
    for (const client of room.clients.values()) {
      if (!client.isAlive) {
        client.ws.terminate();
        leaveRoom(client);
        continue;
      }
      client.isAlive = false;
      client.ws.ping();
    }
  }
}, 30_000);

wss.on('close', () => clearInterval(heartbeat));

server.listen(PORT, () => {
  console.log(`[watchparty-server] listening on http://localhost:${PORT}`);
});
