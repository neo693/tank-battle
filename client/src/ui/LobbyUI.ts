// 主菜单 + 大厅 + 等待室（Tailwind 玻璃拟态风格）
import type { LobbyRoomInfo, LobbyMsg, RoomPhase, PlayerInfo, RoomCfg } from '../../../shared/protocol';
import type { DiffKey } from '../../../shared/protocol';

export interface LocalStartCfg {
  name: string;
  botCount: number;
  diff: DiffKey;
}

// 通用样式片段
const CARD = 'ui-block w-[min(440px,92vw)] max-h-[92vh] overflow-y-auto thin-scroll rounded-3xl border border-white/10 bg-slate-900/70 p-7 shadow-2xl shadow-black/60 backdrop-blur-xl';
const BTN = 'rounded-xl border border-white/10 bg-white/10 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-white/20 active:scale-95';
const BTN_PRIMARY = 'rounded-xl bg-gradient-to-r from-indigo-500 to-violet-500 px-4 py-3 text-sm font-bold text-white shadow-lg shadow-indigo-900/50 transition hover:from-indigo-400 hover:to-violet-400 active:scale-95';
const FIELD = 'w-full rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-indigo-400/60 focus:bg-white/10';
const LABEL = 'mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-400';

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

  onReady: ((v: boolean) => void) | null = null;
  onCfg: ((msg: Record<string, unknown>) => void) | null = null;
  onStart: (() => void) | null = null;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className =
      'fixed inset-0 z-30 flex items-center justify-center bg-gradient-to-br from-slate-950 via-[#101830] to-indigo-950';
    container.appendChild(this.root);

    this.menuEl = this.buildMenu();
    this.roomEl = this.buildWaitingRoom();
    this.root.appendChild(this.menuEl);
    this.root.appendChild(this.roomEl);
    this.roomEl.classList.add('hidden');

    // 邀请链接自动解析：/?room=XXXX
    const code = new URLSearchParams(location.search).get('room');
    if (code) {
      this.nameInput.value = localStorage.getItem('tb-name') ?? '';
      setTimeout(() => this.joinRoom(code.toUpperCase()), 100);
    }
  }

  // ---------------- 主菜单 ----------------

  private buildMenu(): HTMLDivElement {
    const el = document.createElement('div');
    el.className = CARD;
    el.innerHTML = `
      <div class="mb-6 text-center">
        <div class="mb-1 text-5xl">🪖</div>
        <h1 class="bg-gradient-to-r from-amber-300 via-orange-400 to-rose-400 bg-clip-text text-3xl font-black tracking-wide text-transparent">
          3D 坦克大战
        </h1>
        <p class="mt-2 text-xs text-slate-400">Web 跨端联机 · 大乱斗 / 团队对抗 · 即开即玩</p>
      </div>

      <div class="mb-5">
        <label class="${LABEL}">昵称</label>
        <input id="lm-name" class="${FIELD}" placeholder="输入你的昵称" maxlength="12" />
      </div>

      <div class="mb-2 grid grid-cols-2 gap-2.5">
        <div>
          <label class="${LABEL}">机器人难度</label>
          <select id="lm-diff" class="${FIELD}">
            <option value="easy">😌 简单</option>
            <option value="normal" selected>🙂 普通</option>
            <option value="hard">😈 困难</option>
          </select>
        </div>
        <div>
          <label class="${LABEL}">数量</label>
          <select id="lm-bots" class="${FIELD}">
            <option value="1">1 个</option>
            <option value="2">2 个</option>
            <option value="3">3 个</option>
            <option value="5" selected>5 个</option>
          </select>
        </div>
      </div>

      <button id="lm-local" class="${BTN_PRIMARY} mb-6 w-full text-base">
        🎮 单人练习 <span class="ml-1 font-normal opacity-75">打人机 · 离线可玩</span>
      </button>

      <div class="border-t border-white/10 pt-5">
        <div class="mb-3 flex gap-2.5">
          <button id="lm-create" class="${BTN} flex-1">➕ 创建房间</button>
          <input id="lm-code" class="${FIELD} w-28 text-center uppercase tracking-widest" placeholder="房间码" maxlength="6" />
          <button id="lm-join" class="${BTN}">加入</button>
        </div>
        <div class="mb-2 flex items-center justify-between">
          <span class="${LABEL} !mb-0">公开房间</span>
          <span class="text-[10px] text-slate-500">每 3 秒自动刷新</span>
        </div>
        <div id="lm-list" class="thin-scroll max-h-44 space-y-1.5 overflow-y-auto"></div>
      </div>
      <div id="lm-status" class="mt-3 min-h-4 text-center text-xs text-amber-300/80"></div>`;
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
    ws.onerror = () => { this.statusEl.textContent = '⚠️ 大厅连接失败'; };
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
      this.listEl.innerHTML =
        '<div class="rounded-xl border border-dashed border-white/10 py-5 text-center text-xs text-slate-500">暂无公开房间，创建一个吧</div>';
      return;
    }
    this.listEl.innerHTML = this.rooms
      .map(
        (r) => `<div class="room-row group flex cursor-pointer items-center justify-between rounded-xl border border-white/5 bg-white/5 px-3.5 py-2.5 transition hover:border-indigo-400/40 hover:bg-indigo-500/10" data-id="${r.id}">
          <span class="flex items-center gap-2 text-sm">
            <span class="font-bold tracking-widest text-indigo-300">${r.id}</span>
            <span class="rounded-full px-2 py-0.5 text-[10px] ${r.mode === 'team' ? 'bg-rose-500/20 text-rose-300' : 'bg-sky-500/20 text-sky-300'}">${r.mode === 'team' ? '团队' : '混战'}</span>
          </span>
          <span class="text-xs text-slate-400 group-hover:text-slate-300">${r.n}/6 · ${r.phase === 'playing' ? '⚔️ 对战中' : '⏳ 等待中'}</span>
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
    el.className = CARD;
    el.innerHTML = `
      <div class="mb-2 text-center">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">房间码</div>
        <div id="wr-code" class="mt-1 text-4xl font-black tracking-[0.35em] text-white">-----</div>
        <button id="wr-invite" class="${BTN} mt-3 !rounded-full px-5 !py-1.5 text-xs">📋 复制邀请链接</button>
      </div>
      <div id="wr-players" class="my-5 space-y-1.5"></div>
      <div id="wr-owner-cfg" class="mb-4 flex gap-2">
        <button id="wr-mode" class="${BTN} flex-1">模式：混战</button>
        <button id="wr-bot-add" class="${BTN}">＋ 机器人</button>
        <button id="wr-bot-del" class="${BTN}">－ 机器人</button>
      </div>
      <div id="wr-status" class="mb-3 min-h-4 text-center text-xs text-slate-400"></div>
      <div class="flex gap-2.5">
        <button id="wr-leave" class="${BTN} flex-1">离开</button>
        <button id="wr-ready" class="${BTN} flex-1 !border-emerald-400/30 !bg-emerald-500/20 hover:!bg-emerald-500/30">准备</button>
        <button id="wr-start" class="${BTN_PRIMARY} hidden flex-[1.5]">开始对战 ▶</button>
      </div>`;
    el.querySelector('#wr-invite')!.addEventListener('click', (e) => {
      const code = (el.querySelector('#wr-code') as HTMLElement).textContent;
      const link = `${location.origin}/?room=${code}`;
      navigator.clipboard?.writeText(link).then(() => {
        const btn = e.target as HTMLElement;
        btn.textContent = '✅ 已复制';
        setTimeout(() => (btn.textContent = '📋 复制邀请链接'), 1500);
      });
    });
    el.querySelector('#wr-leave')!.addEventListener('click', () => this.onLeave?.());
    el.querySelector('#wr-ready')!.addEventListener('click', (e) => {
      const btn = e.target as HTMLElement;
      const next = btn.dataset.on !== '1';
      btn.dataset.on = next ? '1' : '0';
      btn.textContent = next ? '取消准备' : '准备';
      btn.classList.toggle('!border-emerald-400/30', !next);
      btn.classList.toggle('!bg-emerald-500/20', !next);
      btn.classList.toggle('!border-amber-400/30', next);
      btn.classList.toggle('!bg-amber-500/20', next);
      this.onReady?.(next);
    });
    el.querySelector('#wr-start')!.addEventListener('click', () => this.onStart?.());
    el.querySelector('#wr-bot-add')!.addEventListener('click', () => this.onCfg?.({ addBot: true }));
    el.querySelector('#wr-bot-del')!.addEventListener('click', () => this.onCfg?.({ delBot: true }));
    return el;
  }

  /** 显示主菜单（true）或隐藏整个大厅层（false） */
  showMenu(v: boolean) {
    this.root.classList.toggle('hidden', !v);
    this.menuEl.classList.toggle('hidden', !v);
    this.roomEl.classList.toggle('hidden', true);
    if (v && !this.refreshTimer) this.startListPolling();
  }

  /** 显示等待室（连接中/成员列表） */
  showRoom(v: boolean) {
    this.root.classList.toggle('hidden', !v);
    this.menuEl.classList.toggle('hidden', true);
    this.roomEl.classList.toggle('hidden', !v);
  }

  setStatus(text: string) {
    this.statusEl.textContent = text;
  }

  /** 等待室刷新 */
  updateRoom(roomId: string, phase: RoomPhase, players: PlayerInfo[], owner: string, cfg: RoomCfg, selfId: string) {
    (this.roomEl.querySelector('#wr-code') as HTMLElement).textContent = roomId;
    const isOwner = selfId === owner;
    (this.roomEl.querySelector('#wr-owner-cfg') as HTMLElement).classList.toggle('hidden', !(isOwner && phase === 'waiting'));
    (this.roomEl.querySelector('#wr-mode') as HTMLElement).textContent =
      cfg.mode === 'team' ? '🛡️ 模式：团队' : '⚔️ 模式：混战';
    (this.roomEl.querySelector('#wr-mode') as HTMLElement).onclick = () =>
      this.onCfg?.({ mode: cfg.mode === 'team' ? 'ffa' : 'team' });

    const startBtn = this.roomEl.querySelector('#wr-start') as HTMLElement;
    const readyBtn = this.roomEl.querySelector('#wr-ready') as HTMLElement;
    startBtn.classList.toggle('hidden', !isOwner);
    readyBtn.classList.toggle('hidden', isOwner);
    if (isOwner) {
      startBtn.textContent = phase === 'ended' ? '🔄 再来一局' : '开始对战 ▶';
    }

    this.roomEl.querySelector('#wr-players')!.innerHTML = players
      .map((p) => {
        const teamColor = p.team === 0 ? 'text-sky-400' : 'text-rose-400';
        const isReadyBtnLabel = readyBtn.textContent === '准备';
        const ready = p.bot
          ? '<span class="text-slate-400">🤖</span>'
          : p.id === selfId
            ? isReadyBtnLabel
              ? '<span class="text-slate-500">未准备</span>'
              : '<span class="text-emerald-400">✅ 已准备</span>'
            : p.ready
              ? '<span class="text-emerald-400">✅</span>'
              : '<span class="text-slate-500">⏳</span>';
        const crown = p.id === owner ? '👑 ' : '';
        const diff = p.bot && p.diff ? `<span class="ml-1 rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] text-slate-400">${p.diff}</span>` : '';
        return `<div class="flex items-center justify-between rounded-xl border border-white/5 bg-white/5 px-3.5 py-2 text-sm">
          <span class="flex items-center gap-2">
            <span class="${teamColor}">■</span>
            <span>${crown}${p.name}${diff}</span>
          </span>
          <span>${ready}</span>
        </div>`;
      })
      .join('');

    this.setStatus(
      phase === 'countdown' ? '🚀 倒计时准备…' :
      phase === 'playing' ? '⚔️ 对战进行中' :
      phase === 'ended' ? '🏁 对局已结束' : ''
    );
  }
}