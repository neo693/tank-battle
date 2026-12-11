// 大厅 Durable Object：维护公开房间列表，实时推送给大厅内玩家。
import type { Env } from './index';
import type { LobbyMsg, LobbyRoomInfo } from '../shared/protocol';

interface Entry extends LobbyRoomInfo {
  ts: number; // 最近心跳（RoomDO 上报）
}

export class LobbyDO {
  private sockets = new Set<WebSocket>();
  private rooms = new Map<string, Entry>();

  constructor(private state: DurableObjectState, private env: Env) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    // RoomDO 内部上报（注册 / 心跳 / 注销）
    if (url.pathname === '/internal') {
      const body = (await request.json()) as {
        action: 'register' | 'update' | 'remove';
        room: LobbyRoomInfo;
      };
      if (body.action === 'remove') this.rooms.delete(body.room.id);
      else this.rooms.set(body.room.id, { ...body.room, ts: Date.now() });
      this.broadcast();
      return new Response('ok');
    }

    const upgrade = request.headers.get('Upgrade');
    if (!upgrade || upgrade.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket', { status: 426 });
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket];
    this.state.acceptWebSocket(server);
    this.send(server, { t: 'rooms', rooms: this.list() });
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    let msg: LobbyMsg;
    try {
      msg = JSON.parse(String(message));
    } catch {
      return;
    }
    if (msg.t === 'list') {
      this.send(ws, { t: 'rooms', rooms: this.list() });
    } else if (msg.t === 'create') {
      const roomId = makeRoomCode();
      this.rooms.set(roomId, {
        id: roomId, n: 0, mode: msg.mode, phase: 'waiting', ts: Date.now(),
      });
      this.broadcast();
      this.send(ws, { t: 'created', roomId });
    }
  }

  webSocketClose(ws: WebSocket) {
    this.sockets.delete(ws);
  }

  private list(): LobbyRoomInfo[] {
    const now = Date.now();
    const out: LobbyRoomInfo[] = [];
    for (const [id, e] of this.rooms) {
      if (now - e.ts > 60_000) { this.rooms.delete(id); continue; }
      out.push({ id: e.id, n: e.n, mode: e.mode, phase: e.phase });
    }
    return out;
  }

  private broadcast() {
    const msg: LobbyMsg = { t: 'rooms', rooms: this.list() };
    for (const ws of this.sockets) this.send(ws, msg);
  }

  private send(ws: WebSocket, msg: LobbyMsg) {
    this.sockets.add(ws);
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      this.sockets.delete(ws);
    }
  }
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeRoomCode(): string {
  let s = '';
  for (let i = 0; i < 5; i++) {
    s += CODE_CHARS[(Math.random() * CODE_CHARS.length) | 0];
  }
  return s;
}