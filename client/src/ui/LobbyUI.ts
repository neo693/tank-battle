// 主菜单 + 大厅 + 等待室（纯 DOM，无框架）
import type { LobbyRoomInfo, LobbyMsg, RoomPhase, PlayerInfo, RoomCfg } from '../../../shared/protocol';
import type { DiffKey } from '../../../shared/protocol';

export interface LocalStartCfg {
  name: string;
  botCount: number;
  diff: DiffKey;
}

export class LobbyUI {
  private root: HTMLDivElement;
  private menuEl: HTMLDivElement;
  private roomEl: HTMLDivElement;
  private lobbyWs: WebSocket | null = null;
  private rooms: LobbyRoomInfo[] = [];
  private listEl!: HTMLDivElement;
  private nameInput!: HTMLInputElement;
  private codeInput!: HTMLInputElement;
  private statusEl!: HTMLDivElement;
  private refreshTimer: ReturnType<typeof setInterval> | null = null;

  onStartLocal: ((cfg: LocalStartCfg) => void) | null = null;
  onJoinRoom: ((roomId: string) => void) | null = null;
  onLeave: (() => void) | null = null;

  // 等待室回调（由 main 注入到 NetClient）
  onReady: ((v: boolean) => void) | null = null;
  onCfg: ((msg: Record<string, unknown>) => void) | null = null;
  onStart: (() => void) | null = null;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    Object.assign(this.root.style, {
      position: 'fixed', inset: '0', zIndex: '30',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'linear-gradient(160deg,#141b2b 0%,#1e2a42 100%)',
      overflowY: 'auto',
    });
    container.appendChild(this.root);

    this.menuEl = this.buildMenu();
    this.roomEl = this.buildWaitingRoom();
    this.root.appendChild(this.menuEl);
    this.root.appendChild(this.roomEl);
    this.roomEl.style.display = 'none';

    // 邀请链接自动解析：/?room=XXXX
    const code = new URLSearchParams(location.search).get('room');
    if (code) {
      (this.nameInput as HTMLInputElement).value = localStorage.getItem('tb-name') ?? '';
      setTimeout(() => this.joinRoom(code.toUpperCase()), 100);
    }
  }

  // ---------------- 主菜单 ----------------

  private buildMenu(): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'ui-block';
    Object.assign(el.style, {
      width: 'min(420px, 92vw)', background: 'rgba(15,20,32,0.9)',
      borderRadius: '16px', padding: '28px', margin: '16px',
      boxShadow: '0 8px 40px rgba(0,0,0,0.5)',
    });
    el.innerHTML = `
      <div style="text-align:center;margin-bottom:18px">
        <div style="font-size:34px;font-weight:800;letter-spacing:2px">🪖 3D 坦克大战</div>
        <div style="font-size:13px;opacity:0.6;margin-top:4px">Web 跨端联机 · 大乱斗 / 团队对抗</div>
      </div>
      <input id="lm-name" placeholder="你的昵称" maxlength="12"
        style="width:100%;margin-bottom:14px" />
      <div style="display:flex;gap:10px;margin-bottom:10px">
        <select id="lm-diff" style="flex:1">
          <option value="easy">机器人：简单</option>
          <option value="normal" selected>机器人：普通</option>
          <option value="hard">机器人：困难</option>
        </select>
        <select id="lm-bots" style="width:110px">
          <option value="1">1 个机器人</option>
          <option value="2">2 个机器人</option>
          <option value="3">3 个机器人</option>
          <option value="5" selected>5 个机器人</option>
        </select>
      </div>
      <button id="lm-local" class="primary" style="width:100%;margin-bottom:16px">
        🎮 单人练习（打人机，离线可玩）
      </button>
      <div style="border-top:1px solid rgba(255,255,255,0.1);padding-top:14px">
        <div style="display:flex;gap:10px;margin-bottom:10px">
          <button id="lm-create" style="flex:1">➕ 创建房间</button>
          <input id="lm-code" placeholder="房间码" maxlength="6"
            style="width:110px;text-transform:uppercase" />
          <button id="lm-join" style="width:80px">加入</button>
        </div>
        <div style="font-size:13px;opacity:0.6;margin-bottom:6px">公开房间</div>
        <div id="lm-list" style="max-height:180px;overflow-y:auto"></div>
      </div>
      <div id="lm-status" style="font-size:12px;opacity:0.7;margin-top:10px;min-height:16px"></div>`;
    this.nameInput = el.querySelector('#lm-name')!;
    this.codeInput = el.querySelector('#lm-code')!;
    this.listEl = el.querySelector('#lm-list')!;
    this.statusEl = el.querySelector('#lm-status')!;
    this.nameInput.value = localStorage.getItem('tb-name') ?? '';

    el.querySelector('#lm-local')!.addEventListener('click', () => {
      const name = this.name();
      this.onStartLocal?.({
        name,
        botCount: Number((el.querySelector('#lm-bots') as HTMLSelectElement).value),
        diff: (el.querySelector('#lm-diff') as HTMLSelectElement).value as DiffKey,
      });
    });
    el.querySelector('#lm-create')!.addEventListener('click', () => this.createRoom());
    el.querySelector('#lm-join')!.addEventListener('click', () =>
      this.joinRoom(this.codeInput.value.trim().toUpperCase())
    );
    this.codeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.joinRoom(this.codeInput.value.trim().toUpperCase());
    });
    return el;
  }

  private name(): string {
    const n = this.nameInput.value.trim() || '玩家' + ((Math.random() * 100) | 0);
    localStorage.setItem('tb-name', n);
    return n;
  }

  private createRoom() {
    this.name();
    this.connectLobby(() => {
      this.lobbyWs!.send(JSON.stringify({ t: 'create', name: this.name(), mode: 'ffa' }));
      const handler = (ev: MessageEvent) => {
        const msg = JSON.parse(ev.data) as LobbyMsg;
        if (msg.t === 'created') {
          this.lobbyWs?.removeEventListener('message', handler);
          this.joinRoom(msg.roomId);
        }
      };
      this.lobbyWs!.addEventListener('message', handler);
    });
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
      if (msg.t === 'rooms') {
        this.rooms = msg.rooms;
        this.renderList();
      }
    };
    ws.onerror = () => { this.statusEl.textContent = '大厅连接失败'; };
  }

  startListPolling() {
    this.connectLobby();
    this.refreshTimer = setInterval(() => {
      if (this.lobbyWs?.readyState === 1) {
        this.lobbyWs.send(JSON.stringify({ t: 'list' }));
      } else {
        this.connectLobby();
      }
    }, 3000);
  }

  private renderList() {
    if (this.rooms.length === 0) {
      this.listEl.innerHTML = '<div style="font-size:13px;opacity:0.4;padding:8px">暂无公开房间，创建一个吧</div>';
      return;
    }
    this.listEl.innerHTML = this.rooms
      .map(
        (r) => `<div class="room-row" data-id="${r.id}" style="display:flex;justify-content:space-between;
          align-items:center;padding:8px 10px;margin-bottom:6px;background:rgba(255,255,255,0.06);
          border-radius:8px;cursor:pointer">
          <span><b>${r.id}</b> <span style="opacity:0.6">${r.mode === 'team' ? '团队' : '混战'}</span></span>
          <span style="opacity:0.8">${r.n}/6 · ${r.phase === 'playing' ? '对战中' : '等待中'}</span>
        </div>`
      )
      .join('');
    this.listEl.querySelectorAll('.room-row').forEach((row) => {
      row.addEventListener('click', () => this.joinRoom((row as HTMLElement).dataset.id!));
    });
  }

  private joinRoom(roomId: string) {
    if (!roomId) return;
    history.replaceState(null, '', '/');
    this.onJoinRoom?.(roomId);
  }

  // ---------------- 等待室 ----------------

  private buildWaitingRoom(): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'ui-block';
    Object.assign(el.style, {
      width: 'min(440px, 92vw)', background: 'rgba(15,20,32,0.9)',
      borderRadius: '16px', padding: '24px', margin: '16px',
    });
    el.innerHTML = `
      <div style="text-align:center;margin-bottom:6px">
        <div style="font-size:14px;opacity:0.6">房间码</div>
        <div id="wr-code" style="font-size:36px;font-weight:800;letter-spacing:6px">-----</div>
        <button id="wr-invite" style="margin-top:8px;font-size:13px">📋 复制邀请链接</button>
      </div>
      <div id="wr-players" style="margin:14px 0"></div>
      <div id="wr-owner-cfg" style="display:flex;gap:8px;margin-bottom:12px">
        <button id="wr-mode" style="flex:1">模式：混战</button>
        <button id="wr-bot-add">＋机器人</button>
        <button id="wr-bot-del">－机器人</button>
      </div>
      <div id="wr-status" style="font-size:13px;min-height:18px;opacity:0.8;text-align:center;margin-bottom:8px"></div>
      <div style="display:flex;gap:10px">
        <button id="wr-leave" style="flex:1">离开</button>
        <button id="wr-ready" style="flex:1">准备</button>
        <button id="wr-start" class="primary" style="flex:1;display:none">开始对战</button>
      </div>`;
    el.querySelector('#wr-invite')!.addEventListener('click', (e) => {
      const code = (el.querySelector('#wr-code') as HTMLElement).textContent;
      const link = `${location.origin}/?room=${code}`;
      navigator.clipboard?.writeText(link).then(() => {
        (e.target as HTMLElement).textContent = '✅ 已复制';
        setTimeout(() => ((e.target as HTMLElement).textContent = '📋 复制邀请链接'), 1500);
      });
    });
    el.querySelector('#wr-leave')!.addEventListener('click', () => this.onLeave?.());
    el.querySelector('#wr-ready')!.addEventListener('click', (e) => {
      const btn = e.target as HTMLElement;
      const next = btn.dataset.on !== '1';
      btn.dataset.on = next ? '1' : '0';
      btn.textContent = next ? '取消准备' : '准备';
      this.onReady?.(next);
    });
    el.querySelector('#wr-start')!.addEventListener('click', () => this.onStart?.());
    el.querySelector('#wr-mode')!.addEventListener('click', () => this.onCfg?.({}));
    el.querySelector('#wr-bot-add')!.addEventListener('click', () => this.onCfg?.({ addBot: true }));
    el.querySelector('#wr-bot-del')!.addEventListener('click', () => this.onCfg?.({ delBot: true }));
    return el;
  }

  showMenu(v: boolean) {
    this.root.style.display = v ? 'flex' : 'none';
    this.menuEl.style.display = v ? 'block' : 'none';
    this.roomEl.style.display = !v ? 'block' : 'none';
    if (v && !this.refreshTimer) this.startListPolling();
    if (v && this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
      this.startListPolling();
    }
  }

  setStatus(text: string) {
    this.statusEl.textContent = text;
  }

  /** 等待室刷新 */
  updateRoom(roomId: string, phase: RoomPhase, players: PlayerInfo[], owner: string, cfg: RoomCfg, selfId: string) {
    (this.roomEl.querySelector('#wr-code') as HTMLElement).textContent = roomId;
    const isOwner = selfId === owner;
    (this.roomEl.querySelector('#wr-owner-cfg') as HTMLElement).style.display =
      isOwner && phase === 'waiting' ? 'flex' : 'none';
    (this.roomEl.querySelector('#wr-mode') as HTMLElement).textContent =
      cfg.mode === 'team' ? '模式：团队' : '模式：混战';
    (this.roomEl.querySelector('#wr-mode') as HTMLElement).onclick = () =>
      this.onCfg?.({ mode: cfg.mode === 'team' ? 'ffa' : 'team' });

    const startBtn = this.roomEl.querySelector('#wr-start') as HTMLElement;
    const readyBtn = this.roomEl.querySelector('#wr-ready') as HTMLElement;
    startBtn.style.display = isOwner ? 'block' : 'none';
    readyBtn.style.display = isOwner ? 'none' : 'block';
    if (isOwner) {
      startBtn.textContent = phase === 'ended' ? '再来一局' : '开始对战';
    }

    this.roomEl.querySelector('#wr-players')!.innerHTML = players
      .map((p) => {
        const color = p.team === 0 ? '#4a90d9' : '#d9534a';
        const ready = p.bot ? '🤖' : p.id === selfId ? (readyBtn.textContent === '准备' ? '未准备' : '✅ 已准备') : p.ready ? '✅' : '⏳';
        const crown = p.id === owner ? '👑' : '';
        return `<div style="display:flex;justify-content:space-between;padding:6px 10px;margin-bottom:4px;
          background:rgba(255,255,255,0.05);border-radius:8px">
          <span style="color:${color}">■ ${crown}${p.name}${p.bot ? `（${p.diff}）` : ''}</span><span>${ready}</span>
        </div>`;
      })
      .join('');

    this.setStatus(
      phase === 'countdown' ? '倒计时准备…' :
      phase === 'playing' ? '对战进行中' :
      phase === 'ended' ? '对局已结束' : ''
    );
  }
}