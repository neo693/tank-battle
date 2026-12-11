// 应用状态中心：游戏层（main.ts）写入，React UI 订阅渲染
import type { LobbyMsg, LobbyRoomInfo, RoomPhase, PlayerInfo, RoomCfg, DiffKey } from '../../../shared/protocol';

export type Screen = 'menu' | 'waiting' | 'game';

export interface ScoreRow {
  id: string;
  name: string;
  score: number;
  deaths: number;
  team: number;
  bot: boolean;
}

export interface AppState {
  screen: Screen;
  mode: 'local' | 'online';
  name: string;
  status: string; // 连接中 / 错误提示
  rooms: LobbyRoomInfo[];
  roomId: string;
  phase: RoomPhase;
  players: PlayerInfo[];
  scores: ScoreRow[];
  owner: string;
  selfId: string;
  cfg: RoomCfg;
  countdown: number;
  ping: number;
  selfHp: number;
  winner: string;
}

type Listener = () => void;

export interface StoreActions {
  startLocal: (cfg: { name: string; botCount: number; diff: DiffKey }) => void;
  joinRoom: (roomId: string) => void;
  leave: () => void;
  ready: (v: boolean) => void;
  cfg: (msg: Record<string, unknown>) => void;
  start: () => void;
  restart: () => void;
}

class Store {
  private state: AppState = {
    screen: 'menu',
    mode: 'online',
    name: localStorage.getItem('tb-name') ?? '',
    status: '',
    rooms: [],
    roomId: '',
    phase: 'waiting',
    players: [],
    scores: [],
    owner: '',
    selfId: '',
    cfg: { mode: 'ffa', diff: 'normal', scoreLimit: 15 },
    countdown: 0,
    ping: 0,
    selfHp: 100,
    winner: '',
  };
  private listeners = new Set<Listener>();

  // 由 main.ts 注入的动作
  actions: StoreActions = {
    startLocal: () => {},
    joinRoom: () => {},
    leave: () => {},
    ready: () => {},
    cfg: () => {},
    start: () => {},
    restart: () => {},
  };

  get = (): AppState => this.state;

  subscribe = (fn: Listener): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  set = (patch: Partial<AppState>) => {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  };

  setName(name: string) {
    localStorage.setItem('tb-name', name);
    this.set({ name });
  }

  // ---------------- 大厅 WebSocket ----------------

  private lobbyWs: WebSocket | null = null;
  private polling: ReturnType<typeof setInterval> | null = null;
  private pendingCreate: 'ffa' | 'team' | null = null;

  startLobby() {
    if (this.polling) return;
    this.connectLobby();
    this.polling = setInterval(() => {
      if (this.lobbyWs?.readyState === 1) {
        this.lobbyWs.send(JSON.stringify({ t: 'list' }));
      } else {
        this.connectLobby();
      }
    }, 3000);
  }

  private connectLobby(onReady?: () => void) {
    if (this.lobbyWs && this.lobbyWs.readyState <= 1) {
      onReady?.();
      return;
    }
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${location.host}/ws/lobby`);
    this.lobbyWs = ws;
    ws.onopen = () => {
      ws.send(JSON.stringify({ t: 'list' }));
      onReady?.();
    };
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data) as LobbyMsg;
      if (msg.t === 'rooms') this.set({ rooms: msg.rooms, status: '' });
      if (msg.t === 'created') {
        this.pendingCreate = null;
        this.join(msg.roomId);
      }
      if (msg.t === 'err') this.set({ status: msg.msg });
    };
    ws.onerror = () => this.set({ status: '⚠️ 大厅连接失败' });
  }

  createRoom() {
    this.startLobby();
    const doCreate = () => {
      this.pendingCreate = 'ffa';
      this.set({ status: '正在创建房间…' });
      this.lobbyWs!.send(JSON.stringify({ t: 'create', name: this.state.name || '玩家', mode: 'ffa' }));
    };
    if (this.lobbyWs?.readyState === 1) doCreate();
    else this.connectLobby(doCreate);
  }

  private join(roomId: string) {
    history.replaceState(null, '', '/');
    this.set({ screen: 'waiting', roomId, status: '连接中…', players: [], owner: '' });
    this.actions.joinRoom(roomId);
  }

  joinByCode(code: string) {
    const id = code.trim().toUpperCase();
    if (id) this.join(id);
  }
}

export const store = new Store();