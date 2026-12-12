// 房间 Durable Object：一个房间一个实例。
// 等待室管理 + 20Hz 权威主循环 + 快照广播 + 机器人补位。
import type { Env } from './index';
import {
  MAX_PLAYERS, SCORE_LIMIT, TICK_MS, MATCH_TIME,
} from '../shared/constants';
import { buildTiles } from '../shared/mapData';
import {
  createGame, addPlayer, addBot, stepGame, snapshot,
} from '../shared/simulation';
import type { GameState } from '../shared/simulation';
import type {
  RoomClientMsg, RoomServerMsg, RoomPhase, RoomCfg, PlayerInfo, Input, DiffKey,
} from '../shared/protocol';

interface Human {
  pid: string;
  ws: WebSocket;
  name: string;
  ready: boolean;
  team: number;
  token: string;
}

interface BotEntry {
  pid: string;
  name: string;
  diff: DiffKey;
  team: number;
}

const BOT_NAMES = ['钢铁威利', '履带-R1', '炮塔二号', '铁皮憨憨', '弹壳先生'];

function randId(): string {
  return Math.random().toString(36).slice(2, 10);
}

export class RoomDO {
  private humans = new Map<string, Human>();
  private bots: BotEntry[] = [];
  private phase: RoomPhase = 'waiting';
  private owner = '';
  private cfg: RoomCfg = { mode: 'ffa', view: 'topdown', diff: 'normal', scoreLimit: SCORE_LIMIT };
  private gs: GameState | null = null;
  private inputs = new Map<string, Input>();
  private tokens = new Map<string, string>(); // token → pid（断线重连）
  private loop: ReturnType<typeof setInterval> | null = null;
  private countdownEnd = 0;
  private tickCount = 0;
  private nextBotSeq = 1;

  constructor(private state: DurableObjectState, private env: Env) {}

  async fetch(request: Request): Promise<Response> {
    // Worker 路由时会带上 ?code=房间码，供大厅列表展示
    const code = new URL(request.url).searchParams.get('code');
    if (code) this.roomCodeHint = code.toUpperCase();
    const upgrade = request.headers.get('Upgrade');
    if (!upgrade || upgrade.toLowerCase() !== 'websocket') {
      return new Response('Expected WebSocket', { status: 426 });
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket];
    server.accept();

    const session: Human = {
      pid: randId(), ws: server, name: '', ready: false, team: 0, token: randId(),
    };
    server.addEventListener('message', (ev) => this.onMessage(session, ev.data));
    server.addEventListener('close', () => this.onClose(session));
    server.addEventListener('error', () => this.onClose(session));

    return new Response(null, { status: 101, webSocket: client });
  }

  // ---------------- 消息处理 ----------------

  private onMessage(h: Human, raw: string | ArrayBuffer) {
    let msg: RoomClientMsg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    switch (msg.t) {
      case 'join':
        this.onJoin(h, msg.name, msg.token);
        break;
      case 'in': {
        const clamp = (v: number) => Math.max(-1, Math.min(1, Number(v) || 0));
        this.inputs.set(h.pid, {
          mx: clamp(msg.mx), mz: clamp(msg.mz),
          aim: Number(msg.aim) || 0, f: msg.f ? 1 : 0, s: msg.s,
        });
        break;
      }
      case 'ready':
        if (this.humans.has(h.pid) && this.phase === 'waiting') {
          h.ready = !!msg.v;
          this.broadcastRoom();
        }
        break;
      case 'cfg':
        this.onCfg(h, msg);
        break;
      case 'start':
        this.onStart(h);
        break;
      case 'restart':
        if (h.pid === this.owner && (this.phase === 'ended' || this.phase === 'playing')) {
          this.phase = 'waiting';
          this.gs = null;
          this.stopLoop();
          for (const p of this.humans.values()) p.ready = p.pid === this.owner;
          this.broadcastRoom();
          this.lobbyUpdate('update');
        }
        break;
      case 'ping':
        this.send(h.ws, { t: 'pong', ts: msg.ts });
        break;
    }
  }

  private onJoin(h: Human, name: string, token?: string) {
    h.name = (name || '玩家').slice(0, 12);
    if (token && this.tokens.has(token)) {
      // 断线重连：复用原 pid
      const oldPid = this.tokens.get(token)!;
      const old = this.humans.get(oldPid);
      if (old) {
        old.ws = h.ws;
        old.name = h.name;
        this.send(h.ws, { t: 'welcome', pid: old.pid, token });
        this.broadcastRoom();
        return;
      }
    }
    if (this.humans.size >= MAX_PLAYERS) {
      if (this.bots.length > 0) this.bots.pop(); // 真人进来了，踢机器人让位
      else {
        this.send(h.ws, { t: 'err', msg: '房间已满' });
        h.ws.close();
        return;
      }
    }
    // 队伍平衡
    let n0 = 0;
    let n1 = 0;
    for (const p of this.humans.values()) (p.team === 0 ? n0++ : n1++);
    for (const b of this.bots) (b.team === 0 ? n0++ : n1++);
    h.team = n0 <= n1 ? 0 : 1;
    this.tokens.set(h.token, h.pid);
    this.humans.set(h.pid, h);
    if (!this.owner || !this.humans.has(this.owner)) this.owner = h.pid;
    this.send(h.ws, { t: 'welcome', pid: h.pid, token: h.token });
    this.broadcastRoom();
    this.lobbyUpdate('update');
  }

  private onCfg(h: Human, msg: Extract<RoomClientMsg, { t: 'cfg' }>) {
    if (h.pid !== this.owner || this.phase !== 'waiting') return;
    if (msg.mode && (msg.mode === 'ffa' || msg.mode === 'team')) this.cfg.mode = msg.mode;
    if (msg.view && (msg.view === 'topdown' || msg.view === 'tps')) this.cfg.view = msg.view;
    if (msg.diff) this.cfg.diff = msg.diff;
    if (msg.addBot && this.humans.size + this.bots.length < MAX_PLAYERS) {
      let n0 = 0;
      let n1 = 0;
      for (const p of this.humans.values()) (p.team === 0 ? n0++ : n1++);
      for (const b of this.bots) (b.team === 0 ? n0++ : n1++);
      this.bots.push({
        pid: 'bot' + this.nextBotSeq,
        name: BOT_NAMES[(this.nextBotSeq - 1) % BOT_NAMES.length],
        diff: this.cfg.diff,
        team: n0 <= n1 ? 0 : 1,
      });
      this.nextBotSeq++;
    }
    if (msg.delBot) this.bots.pop();
    this.broadcastRoom();
  }

  private onStart(h: Human) {
    if (h.pid !== this.owner || this.phase !== 'waiting') return;
    for (const p of this.humans.values()) {
      if (!p.ready && p.pid !== this.owner) return; // 真人未准备
    }
    const gs = createGame({ mode: this.cfg.mode, scoreLimit: this.cfg.scoreLimit });
    for (const p of this.humans.values()) addPlayer(gs, p.pid, p.name, p.team);
    for (const b of this.bots) addBot(gs, b.pid, b.name, b.team, b.diff);
    this.gs = gs;
    this.inputs.clear();
    this.phase = 'countdown';
    this.countdownEnd = Date.now() + 3000;
    this.broadcastRoom();
    this.startLoop();
    this.lobbyUpdate('update');
  }

  // ---------------- 20Hz 主循环 ----------------

  private startLoop() {
    if (this.loop) return;
    this.loop = setInterval(() => this.tick(), TICK_MS);
  }

  private stopLoop() {
    if (this.loop) clearInterval(this.loop);
    this.loop = null;
  }

  private tick() {
    const now = Date.now();
    if (this.phase === 'countdown') {
      const left = Math.ceil((this.countdownEnd - now) / 1000);
      if (now >= this.countdownEnd) {
        this.phase = 'playing';
        this.broadcastRoom();
      } else {
        this.broadcast({ t: 'room', phase: this.phase, players: this.playerInfos(), owner: this.owner, cfg: this.cfg, tiles: [], count: left });
      }
      return;
    }
    if (this.phase !== 'playing' || !this.gs) return;

    const events = stepGame(this.gs, TICK_MS / 1000, this.inputs);
    const snap = snapshot(this.gs, events);
    this.broadcast({ t: 'snap', s: this.tickCount++, ...snap });

    // 胜负判定
    if (this.checkEnd()) this.endMatch();

    // 大厅心跳（每 5 秒）
    if (this.tickCount % 100 === 0) this.lobbyUpdate('update');
  }

  private checkEnd(): boolean {
    const gs = this.gs!;
    if (gs.time >= MATCH_TIME) return true;
    if (this.cfg.mode === 'ffa') {
      for (const t of gs.tanks.values()) if (t.score >= this.cfg.scoreLimit) return true;
      return false;
    }
    const score = [0, 0];
    for (const t of gs.tanks.values()) score[t.team] += t.score;
    return score[0] >= this.cfg.scoreLimit || score[1] >= this.cfg.scoreLimit;
  }

  private endMatch() {
    this.phase = 'ended';
    this.stopLoop();
    this.broadcastRoom();
    this.lobbyUpdate('update');
  }

  private onClose(h: Human) {
    const cur = this.humans.get(h.pid);
    if (!cur || cur.ws !== h.ws) return; // 已被重连替换
    this.humans.delete(h.pid);
    this.inputs.delete(h.pid);
    // 防止 DO 空转计费：最后一个真人断开立即停循环并清理机器人
    if (this.humans.size === 0) {
      this.stopLoop();
      this.gs = null;
      this.bots = [];
      this.phase = 'waiting';
      this.owner = '';
    }
    this.broadcastRoom();
    this.lobbyUpdate(this.humans.size === 0 ? 'remove' : 'update');
  }

  // ---------------- 广播与大厅同步 ----------------

  private playerInfos(): PlayerInfo[] {
    const out: PlayerInfo[] = [];
    for (const p of this.humans.values()) {
      const tank = this.gs?.tanks.get(p.pid);
      out.push({
        id: p.pid, name: p.name, ready: p.ready, bot: false, team: p.team,
        score: tank?.score ?? 0, deaths: tank?.deaths ?? 0,
      });
    }
    for (const b of this.bots) {
      const tank = this.gs?.tanks.get(b.pid);
      out.push({
        id: b.pid, name: b.name, ready: true, bot: true, diff: b.diff, team: b.team,
        score: tank?.score ?? 0, deaths: tank?.deaths ?? 0,
      });
    }
    return out;
  }

  private broadcastRoom() {
    this.broadcast({
      t: 'room',
      phase: this.phase,
      players: this.playerInfos(),
      owner: this.owner,
      cfg: this.cfg,
      tiles: Array.from(buildTiles()),
    });
  }

  private broadcast(msg: RoomServerMsg) {
    const data = JSON.stringify(msg);
    for (const p of this.humans.values()) {
      try {
        p.ws.send(data);
      } catch {
        /* close 事件里清理 */
      }
    }
  }

  private send(ws: WebSocket, msg: RoomServerMsg) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* ignore */
    }
  }

  private lobbyUpdate(action: 'register' | 'update' | 'remove') {
    const lobby = this.env.LOBBY.get(this.env.LOBBY.idFromName('global'));
    lobby
      .fetch('http://do/internal', {
        method: 'POST',
        body: JSON.stringify({
          action,
          room: {
            id: this.roomId(),
            n: this.humans.size,
            mode: this.cfg.mode,
            view: this.cfg.view,
            phase: this.phase,
          },
        }),
      })
      .catch(() => {});
  }

  private roomCodeHint = '';

  private roomId(): string {
    return this.roomCodeHint || this.state.id.toString().slice(-5).toUpperCase();
  }
}