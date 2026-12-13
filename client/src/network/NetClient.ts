// WebSocket 联机客户端：连接/重连、20Hz 输入上报、快照缓冲与插值、本地预测
import { INTERP_DELAY, TICK_MS, TANK_R, TANK_SPEED, TURRET_ROT } from '../../../shared/constants';
import { angleTo, rotateToward, moveTank, lerpAngle } from '../../../shared/physics';
import type {
  RoomServerMsg, RoomPhase, RoomCfg, PlayerInfo, GameEvent,
  TankSnap, BulletSnap, PickupSnap, Input,
} from '../../../shared/protocol';
import type { RenderState } from '../core/types';
import { L } from '../ui/i18n';

interface SnapFrame {
  rt: number; // 到达时间（秒，performance.now 基准）
  tk: TankSnap[];
  bl: BulletSnap[];
  pk: PickupSnap[];
}

export class NetClient {
  ws: WebSocket | null = null;
  pid = '';
  token = '';
  roomId = '';
  phase: RoomPhase = 'waiting';
  players: PlayerInfo[] = [];
  owner = '';
  cfg: RoomCfg = { mode: 'ffa', view: 'topdown', diff: 'normal', scoreLimit: 15 };
  tiles: number[] | null = null;
  countdown = 0;
  pingMs = 0;
  connected = false;

  onRoom: ((msg: Extract<RoomServerMsg, { t: 'room' }>) => void) | null = null;
  onEvents: ((ev: GameEvent[]) => void) | null = null;
  onStatus: ((text: string) => void) | null = null;

  private snaps: SnapFrame[] = [];
  private input: Input = { mx: 0, mz: 0, aim: 0, f: 0, s: 0 };
  private lastSend = 0;
  private pingTimer = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private lastName = '';
  closedByUser = false;
  private predTiles: Uint8Array | null = null;
  private predTilesSrc: number[] | null = null;

  connect(roomId: string, name: string) {
    this.closedByUser = false;
    this.roomId = roomId.toUpperCase();
    this.lastName = name;
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const saved = sessionStorage.getItem('tb-token-' + this.roomId);
    const url = `${proto}//${location.host}/ws/room/${this.roomId}`;
    this.onStatus?.(L('连接中…', 'Connecting…'));
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.onopen = () => {
      this.connected = true;
      this.onStatus?.('');
      ws.send(JSON.stringify({ t: 'join', name, token: saved ?? undefined }));
    };
    ws.onmessage = (ev) => this.handle(JSON.parse(ev.data));
    ws.onclose = () => {
      this.connected = false;
      if (!this.closedByUser) {
        this.onStatus?.(L('连接断开，3 秒后重连…', 'Disconnected, reconnecting in 3s…'));
        this.reconnectTimer = setTimeout(() => this.connect(this.roomId, this.lastName), 3000);
      }
    };
    ws.onerror = () => ws.close();
  }

  close() {
    this.closedByUser = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.ws?.close();
    this.ws = null;
  }

  private handle(msg: RoomServerMsg) {
    if (msg.t === 'welcome') {
      this.pid = msg.pid;
      this.token = msg.token;
      sessionStorage.setItem('tb-token-' + this.roomId, msg.token);
    } else if (msg.t === 'room') {
      this.phase = msg.phase;
      this.players = msg.players;
      this.owner = msg.owner;
      this.cfg = msg.cfg;
      this.countdown = msg.count ?? 0;
      if (msg.tiles.length) this.tiles = msg.tiles;
      this.onRoom?.(msg);
    } else if (msg.t === 'snap') {
      const now = performance.now() / 1000;
      this.snaps.push({ rt: now, tk: msg.tk, bl: msg.bl, pk: msg.pk });
      if (this.snaps.length > 10) this.snaps.shift();
      if (msg.ev.length) this.onEvents?.(msg.ev);
    } else if (msg.t === 'pong') {
      this.pingMs = Math.round(performance.now() - msg.ts);
    } else if (msg.t === 'err') {
      this.onStatus?.(msg.msg);
    }
  }

  // ---------------- 操作接口 ----------------

  setInput(input: Input) {
    this.input = input;
  }

  /** 每帧调用：按 20Hz 节流上报输入意图 + 定时 ping */
  pump(now: number) {
    if (!this.connected || !this.ws) return;
    if (now - this.lastSend >= TICK_MS / 1000) {
      this.lastSend = now;
      this.input.s++;
      this.ws.send(JSON.stringify({ t: 'in', ...this.input }));
    }
    if (now - this.pingTimer >= 2) {
      this.pingTimer = now;
      this.ws.send(JSON.stringify({ t: 'ping', ts: performance.now() }));
    }
  }

  send(msg: Record<string, unknown>) {
    if (this.connected && this.ws) this.ws.send(JSON.stringify(msg));
  }

  // ---------------- 采样：插值 + 本地预测 ----------------

  sample(): RenderState | null {
    if (this.snaps.length === 0) return null;
    const now = performance.now() / 1000;
    const renderTime = now - INTERP_DELAY;
    const snaps = this.snaps;

    // 找插值区间
    let a = snaps[0];
    let b = snaps[snaps.length - 1];
    for (let i = 0; i < snaps.length - 1; i++) {
      if (snaps[i].rt <= renderTime && snaps[i + 1].rt >= renderTime) {
        a = snaps[i];
        b = snaps[i + 1];
        break;
      }
    }
    const span = b.rt - a.rt;
    const t = span > 0.0001 ? Math.max(0, Math.min(1, (renderTime - a.rt) / span)) : 1;

    const mapB = new Map<string, TankSnap>();
    for (const s of b.tk) mapB.set(s[0], s);

    const rs: RenderState = { tanks: [], bullets: [], pickups: [] };
    const meta = new Map(this.players.map((p) => [p.id, p]));
    const latest = snaps[snaps.length - 1];
    const predictFor = Math.min(0.15, Math.max(0, now - latest.rt));

    for (const sb of b.tk) {
      const [id, x, z, hull, turret, hp, alive, protect, score, team, spd, rpd] = sb;
      const sa = a.tk.find((s) => s[0] === id);
      let rx = x;
      let rz = z;
      let rh = hull;
      let rt = turret;
      if (sa) {
        rx = sa[1] + (x - sa[1]) * t;
        rz = sa[2] + (z - sa[2]) * t;
        rh = lerpAngle(sa[3], hull, t);
        rt = lerpAngle(sa[4], turret, t);
      }
      const isSelf = id === this.pid;

      // 本地预测：自己的坦克用最新快照 + 当前输入外推一小段，保证零延迟手感
      if (isSelf && alive) {
        const ls = latest.tk.find((s) => s[0] === id);
        if (ls && predictFor > 0 && this.tiles) {
          // 预测碰撞用的 tiles 缓存：仅在地图变化时重建，避免每帧分配 400B 垃圾
          if (!this.predTiles || this.predTilesSrc !== this.tiles) {
            this.predTiles = new Uint8Array(this.tiles);
            this.predTilesSrc = this.tiles;
          }
          const tiles = this.predTiles;
          let px = ls[1];
          let pz = ls[2];
          let ph = ls[3];
          let pt = ls[4];
          const inp = this.input;
          let mx = inp.mx;
          let mz = inp.mz;
          const mag = Math.hypot(mx, mz);
          if (mag > 1) { mx /= mag; mz /= mag; }
          if (mag > 0.01) {
            ph = rotateToward(ph, angleTo(mx, mz), 8 * predictFor);
            const np = moveTank(tiles, px, pz, TANK_R, mx * TANK_SPEED * predictFor, mz * TANK_SPEED * predictFor);
            px = np.x; pz = np.z;
          }
          pt = rotateToward(pt, inp.aim, TURRET_ROT * predictFor);
          // 误差过大说明服务器纠偏了，直接信任快照
          const err = Math.hypot(px - rx, pz - rz);
          if (err < 1.5) { rx = px; rz = pz; rh = ph; rt = pt; }
        }
      }

      const p = meta.get(id);
      rs.tanks.push({
        id, name: p?.name ?? '?', x: rx, z: rz, hull: rh, turret: rt,
        hp, alive: !!alive, protect: !!protect, speedLeft: spd, rapidLeft: rpd, team,
        score, deaths: p?.deaths ?? 0, isSelf, bot: !!p?.bot,
      });
    }

    for (const bb of b.bl) {
      const ab = a.bl.find((s) => s[0] === bb[0]);
      rs.bullets.push({
        id: bb[0],
        x: ab ? ab[1] + (bb[1] - ab[1]) * t : bb[1],
        z: ab ? ab[2] + (bb[2] - ab[2]) * t : bb[2],
        dir: ab ? lerpAngle(ab[3], bb[3], t) : bb[3],
      });
    }
    for (const pb of b.pk) {
      rs.pickups.push({ id: pb[0], type: pb[1], x: pb[2], z: pb[3] });
    }
    return rs;
  }
}

export type { BulletSnap, PickupSnap };