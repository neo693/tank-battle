// 入口：主循环、模式切换（本地单人 / 联机）、事件驱动特效；UI 由 React + shadcn 渲染
import * as THREE from 'three';
import { createRoot } from 'react-dom/client';
import { createElement } from 'react';
import './index.css';
import { SceneManager } from './core/SceneManager';
import { InputManager } from './core/InputManager';
import { SoundManager } from './core/SoundManager';
import { LocalEngine } from './core/LocalEngine';
import type { LocalConfig } from './core/LocalEngine';
import { NetClient } from './network/NetClient';
import { TankView, TEAM_COLORS } from './render/TankView';
import { MapView } from './render/MapView';
import { Effects } from './render/Effects';
import { BulletView } from './render/BulletView';
import { Environment } from './render/Environment';
import { App } from './ui/App';
import { toggleFullscreen } from './ui/fullscreen';
import { store, minimapData } from './ui/store';
import { L } from './ui/i18n';
import type { RenderState } from './core/types';
import type { GameEvent, ViewMode } from '../../shared/protocol';
import { SCORE_LIMIT, GRASS_SIGHT, GRASS_REVEAL } from '../../shared/constants';
import { TILE } from '../../shared/mapData';
import { angleTo, grassCovered } from '../../shared/physics';

declare const __TB_BUILD__: string;

const app = document.getElementById('app')!;
// 启动屏版本戳：排查 PWA 缓存旧版本时一眼确认加载的是哪个构建
document.getElementById('tb-ver')!.textContent = __TB_BUILD__;
// 重量级对象在 boot() 分阶段创建，期间启动屏进度条可正常渲染
let scene: SceneManager;
let effects: Effects;
let mapView: MapView;
let bulletView: BulletView;
let environment: Environment;
const sound = new SoundManager();
const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
let input: InputManager;

type Mode = 'menu' | 'local' | 'online';
let mode: Mode = 'menu';
let engine: LocalEngine | null = null;
let localEnded = false;
const net = new NetClient();

const tankViews = new Map<string, TankView>();
let selfRing: THREE.Mesh;
let aimRing: THREE.Mesh;
const knownBullets = new Set<number>();
// 草丛隐身：客户端侧追踪敌方坦克的移动轨迹与开火时刻（RenderBullet 无 owner，用出膛位置归属）
const lastFireClient = new Map<string, number>();
const tankTrail = new Map<string, Array<{ t: number; x: number; z: number }>>();
let curRs: RenderState | null = null;
let lastCountdown = 0;
let lastHudPush = 0;
let lastLocalCfg: LocalConfig | null = null;
let hitstop = 0; // 击杀顿帧计时
let currentTiles: Uint8Array | null = null;
let curViewMode: ViewMode = 'topdown';
let yawInitialized = false;

// ---------------- React UI 挂载与动作绑定 ----------------

store.actions.startLocal = (cfg) => {
  sound.unlock();
  startLocal({ ...cfg, mode: 'ffa' });
};
store.actions.joinRoom = (roomId) => {
  sound.unlock();
  startOnline(roomId);
};
store.actions.leave = () => {
  net.close();
  leaveToMenu();
};
store.actions.ready = (v) => net.send({ t: 'ready', v: v ? 1 : 0 });
store.actions.cfg = (msg) => net.send({ t: 'cfg', ...msg });
store.actions.start = () => net.send({ t: 'start' });
store.actions.restart = () => {
  if (mode === 'online') net.send({ t: 'restart' });
  else if (mode === 'local' && lastLocalCfg) startLocal(lastLocalCfg);
};
store.startLobby();

// ---------------- 分阶段启动（启动屏进度条） ----------------

type Splash = { __tbProgress?: (p: number, m: string) => void; __tbFinish?: () => void };
const splash = window as unknown as Splash;
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

async function boot() {
  splash.__tbProgress?.(25, L('初始化渲染器…', 'Initializing renderer…'));
  await nextFrame();
  scene = new SceneManager(app);
  effects = new Effects(scene.scene);
  mapView = new MapView(scene.scene);
  bulletView = new BulletView(scene.scene);
  input = new InputManager(scene, isTouch);
  input.onPointerLockChange = (locked) => store.set({ pointerLocked: locked });

  splash.__tbProgress?.(55, L('生成战场环境…', 'Building battlefield…'));
  await nextFrame();
  environment = new Environment(scene.scene);
  selfRing = makeSelfRing(scene.scene);
  aimRing = makeAimRing(scene.scene);

  splash.__tbProgress?.(75, L('构建界面…', 'Loading UI…'));
  await nextFrame();
  createRoot(document.getElementById('ui')!).render(createElement(App));

  splash.__tbProgress?.(90, L('预热着色器…', 'Warming up shaders…'));
  await nextFrame();
  scene.render(); // 首帧预编译着色器，避免开局第一刀卡顿

  splash.__tbProgress?.(100, L('准备就绪', 'Ready'));
  splash.__tbFinish?.();
  requestAnimationFrame(frame);

  // 邀请链接自动解析：/?room=XXXX
  const code = new URLSearchParams(location.search).get('room');
  if (code) {
    store.setName(store.get().name || L('玩家', 'Player'));
    store.joinByCode(code.toUpperCase());
  }
}

// ---------------- 模式切换 ----------------

/** 浏览器主题色与根底色跟随场景：菜单深色 ↔ 对局天空色 */
function setThemeColor(color: string, rootBg?: string) {
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
  if (rootBg) {
    document.documentElement.style.backgroundColor = rootBg;
    document.body.style.backgroundColor = rootBg;
  }
}

function applyViewMode(view: ViewMode) {
  curViewMode = view;
  scene.setViewMode(view);
  input.setViewMode(view);
}

function startLocal(cfg: LocalConfig) {
  mode = 'local';
  setThemeColor('#22304f', '#22304f');
  // 点击手势内尝试全屏沉浸（Android 隐藏导航栏并锁横屏；iOS 不支持则跳过）
  if (isTouch) void toggleFullscreen();
  localEnded = false;
  lastLocalCfg = cfg;
  yawInitialized = false;
  applyViewMode(cfg.view);
  input.setTpsActive(cfg.view === 'tps');
  engine = new LocalEngine(cfg);
  mapView.build(Array.from(engine.gs.tiles), cfg.view === 'tps');
  currentTiles = engine.gs.tiles;
  clearViews();
  input.setTouchMode(isTouch);
  showTouchHint();
  store.set({
    screen: 'game',
    mode: 'local',
    phase: 'playing',
    selfId: engine.selfId,
    cfg: { mode: cfg.mode, view: cfg.view, diff: cfg.diff, scoreLimit: SCORE_LIMIT },
    countdown: 0,
    status: '',
    winner: '',
  });
}

function startOnline(roomId: string) {
  mode = 'online';
  setThemeColor('#22304f', '#22304f');
  if (isTouch) void toggleFullscreen();
  engine = null;
  yawInitialized = false;
  clearViews();
  input.setTouchMode(false);
  input.setTpsActive(false);
  const name = localStorage.getItem('tb-name') ?? L('玩家', 'Player');
  net.connect(roomId, name);
  net.onStatus = (text) => store.set({ status: text });
  net.onRoom = (msg) => {
    const view: ViewMode = msg.cfg.view ?? 'topdown';
    const viewChanged = view !== curViewMode;
    if (viewChanged) applyViewMode(view);
    if (msg.tiles.length) {
      mapView.build(msg.tiles, view === 'tps');
      currentTiles = new Uint8Array(msg.tiles);
    } else if (viewChanged && currentTiles) {
      mapView.build(Array.from(currentTiles), view === 'tps');
    }
    if (msg.phase === 'waiting' || msg.phase === 'ended') {
      yawInitialized = false;
      input.setTpsActive(false);
    } else {
      input.setTpsActive(view === 'tps');
    }
    store.set({
      screen: msg.phase === 'waiting' ? 'waiting' : 'game',
      mode: 'online',
      phase: msg.phase,
      players: msg.players,
      owner: msg.owner,
      cfg: { ...msg.cfg, view },
      countdown: msg.count ?? 0,
      selfId: net.pid,
    });
    if (msg.phase === 'waiting') {
      input.setTouchMode(false);
    } else {
      input.setTouchMode(isTouch);
      showTouchHint();
    }
  };
  net.onEvents = (ev) => handleEvents(ev);
}

function leaveToMenu() {
  mode = 'menu';
  setThemeColor('#0a0e18', '#161a3b');
  engine = null;
  yawInitialized = false;
  applyViewMode('topdown');
  input.setTpsActive(false);
  clearViews();
  input.setTouchMode(false);
  hideTouchHint();
  sound.stopResultMusic();
  store.set({ screen: 'menu', status: '' });
}

/** 结算界面播放/停止胜利音乐 */
function syncResultMusic() {
  const st = store.get();
  if (st.screen === 'game' && st.phase === 'ended') sound.startResultMusic();
  else sound.stopResultMusic();
}

// ---------------- 事件 → 特效/音效 ----------------

function handleEvents(events: GameEvent[]) {
  const tankAt = (id: string) => curRs?.tanks.find((t) => t.id === id);
  for (const ev of events) {
    if (ev[0] === 'w') {
      mapView.destroyBrick(ev[1]);
      effects.wallDebris(ev[1]);
      sound.wallBreak();
      scene.addShake(0.15);
    } else if (ev[0] === 'k') {
      const v = tankAt(ev[1]);
      const killer = tankAt(ev[2]);
      if (v) effects.explosion(v.x, v.z);
      if (killer && v && killer.id !== v.id) {
        store.addKill(
          L(
            `${killer.name} 击毁${v.isSelf ? '了你' : `了 ${v.name}`}`,
            `${killer.name} destroyed ${v.isSelf ? 'you' : v.name}`,
          ),
        );
      }
      if (v?.isSelf) scene.punch(3);
      hitstop = 0.14; // 击杀顿帧：短暂慢镜头
      sound.explode();
      scene.addShake(0.5);
    } else if (ev[0] === 'h') {
      const t = tankAt(ev[1]);
      tankViews.get(ev[1])?.flash();
      if (t) effects.sparkHit(t.x, t.z);
      sound.hit();
    } else if (ev[0] === 's') {
      sound.pickup();
      if (ev[3] === store.get().selfId) {
        const labels: Record<number, string> = {
          1: L('🔧 维修包 HP +50', '🔧 Repair Kit HP +50'),
          2: L('🛡️ 护盾 5 秒', '🛡️ Shield 5s'),
          3: L('⚡ 加速 6 秒', '⚡ Speed Boost 6s'),
          4: L('🔥 连射 6 秒', '🔥 Rapid Fire 6s'),
        };
        const msg = { text: labels[ev[2]] ?? L('道具', 'Power-up'), t: Date.now() };
        store.set({ pickupMsg: msg });
        window.setTimeout(() => {
          if (store.get().pickupMsg?.t === msg.t) store.set({ pickupMsg: null });
        }, 2200);
      }
    }
  }
}

function handleNewBullets(rs: RenderState) {
  for (const b of rs.bullets) {
    if (!knownBullets.has(b.id)) {
      knownBullets.add(b.id);
      // 开火归属：炮弹出膛点在炮口（距车体约 1 单位），就近归主
      let owner: string | null = null;
      let od = 1.8;
      for (const t of rs.tanks) {
        if (!t.alive) continue;
        const d = Math.hypot(b.x - t.x, b.z - t.z);
        if (d < od) { od = d; owner = t.id; }
      }
      if (owner) lastFireClient.set(owner, performance.now() / 1000);
      const fx = Math.sin(b.dir);
      const fz = -Math.cos(b.dir);
      effects.muzzle(b.x - fx * 0.6, b.z - fz * 0.6, b.dir);
      sound.shoot();
      // 自己开火：镜头微拉近冲击感
      const self = curRs?.tanks.find((t) => t.isSelf);
      if (self && Math.hypot(b.x - self.x, b.z - self.z) < 2.5) scene.punch(1.6);
    }
  }
  if (knownBullets.size > 400) knownBullets.clear();
  const alive = new Set(rs.bullets.map((b) => b.id));
  for (const id of knownBullets) if (!alive.has(id)) knownBullets.delete(id);
}

// ---------------- 视图同步 ----------------

const lastPos = new Map<string, { x: number; z: number }>();

function syncViews(rs: RenderState, time: number, dt: number) {
  const seen = new Set<string>();
  const visMap = new Map<string, 'full' | 'ghost' | 'stealth'>();
  const self = rs.tanks.find((t) => t.isSelf);
  for (const t of rs.tanks) {
    seen.add(t.id);
    // 草丛隐身：草遮蔽 + 贴脸例外；静止完全隐身，移动/开火 0.8s 内显示虚影（与机器人视野规则一致）
    let vis: 'full' | 'ghost' | 'stealth' = 'full';
    if (!t.isSelf && t.alive && self?.alive && currentTiles !== null &&
        Math.hypot(t.x - self.x, t.z - self.z) > GRASS_SIGHT &&
        grassCovered(currentTiles, self.x, self.z, t.x, t.z)) {
      // 移动轨迹：0.8s 前位置对比，位移超阈值即视为在动
      let trail = tankTrail.get(t.id);
      if (!trail) { trail = []; tankTrail.set(t.id, trail); }
      trail.push({ t: time, x: t.x, z: t.z });
      while (trail.length > 1 && time - trail[0].t > GRASS_REVEAL + 0.2) trail.shift();
      const old = trail[0];
      const moving = Math.hypot(t.x - old.x, t.z - old.z) > 0.1;
      const fired = time - (lastFireClient.get(t.id) ?? -99) < GRASS_REVEAL;
      vis = moving || fired ? 'ghost' : 'stealth';
    }
    visMap.set(t.id, vis);
    // 履带印：移动超过阈值时留下渐隐印记
    const prev = lastPos.get(t.id);
    if (prev && t.alive && Math.hypot(t.x - prev.x, t.z - prev.z) > 0.45) {
      effects.spawnTrack(prev.x, prev.z, t.hull);
      lastPos.set(t.id, { x: t.x, z: t.z });
    } else if (!prev) {
      lastPos.set(t.id, { x: t.x, z: t.z });
    }
    let v = tankViews.get(t.id);
    if (!v) {
      v = new TankView(TEAM_COLORS[t.team % TEAM_COLORS.length]);
      scene.scene.add(v.group);
      tankViews.set(t.id, v);
    }
    v.update(t, dt, time, vis);
    if (t.isSelf) {
      selfRing.visible = curViewMode === 'topdown';
      selfRing.position.set(t.x, 0.16, t.z); // 高于草丛底板，躲草里也能看到自己
      selfRing.scale.setScalar(1 + Math.sin(time * 4) * 0.08); // 呼吸脉动
      (selfRing.material as THREE.MeshBasicMaterial).opacity = 0.75 + Math.sin(time * 4) * 0.2;
      input.setSelf(t.x, t.z, t.hull);
      if (curViewMode === 'tps') {
        if (!yawInitialized) {
          // 出生时自动朝向战场中心，避免一开局盯着外墙
          input.resetCameraYaw(angleTo(-t.x, -t.z));
          yawInitialized = true;
        }
        scene.updateTpsCamera(t.x, t.z, input.cameraYaw, dt, t.alive, currentTiles);
      }
    }
  }
  for (const [id, v] of tankViews) {
    if (!seen.has(id)) {
      scene.scene.remove(v.group);
      v.dispose();
      tankViews.delete(id);
      lastPos.delete(id);
      tankTrail.delete(id);
      lastFireClient.delete(id);
    }
  }
  mapView.syncPickups(rs.pickups, time);
  mapView.animate(time);
  bulletView.update(rs.bullets, time);
  handleNewBullets(rs);

  // 小地图数据（每帧写入，Minimap 组件 120ms 读取）
  if (currentTiles) minimapData.tiles = currentTiles;
  minimapData.tanks = rs.tanks.map((t) => ({
    x: t.x, z: t.z, team: t.team, isSelf: t.isSelf, alive: t.alive,
    stealth: visMap.get(t.id) === 'stealth',
  }));
  minimapData.pickups = rs.pickups.map((p) => ({ x: p.x, z: p.z }));
  minimapData.selfYaw = curViewMode === 'tps' ? input.cameraYaw : null;
}

function clearViews() {
  for (const [, v] of tankViews) {
    scene.scene.remove(v.group);
    v.dispose();
  }
  tankViews.clear();
  knownBullets.clear();
  selfRing.visible = false;
}

function makeAimRing(parent: THREE.Scene) {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.28, 0.36, 24),
    new THREE.MeshBasicMaterial({ color: 0xff5544, transparent: true, opacity: 0.8, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.visible = false;
  parent.add(ring);
  return ring;
}

function makeSelfRing(parent: THREE.Scene) {
  // 自身定位环：加大加亮 + 主循环里脉动，确保混乱战场中一眼找到自己
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(1.15, 1.45, 48),
    new THREE.MeshBasicMaterial({ color: 0x7CFC00, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.visible = false;
  parent.add(ring);
  return ring;
}

// ---------------- 竖屏提示 ----------------

let landscapeHint: HTMLDivElement | null = null;
let hintDismissed = false; // 点“继续竖屏”后不再弹，转回横屏后重置

/** 是否以 PWA 独立模式运行（iOS 无法程序强制横屏，菜单阶段就提醒转屏） */
function isStandalonePWA(): boolean {
  return matchMedia('(display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true;
}

function updateOrientationHint() {
  const portrait = window.innerHeight > window.innerWidth;
  // 普通浏览器：进局后提醒；PWA 独立模式：菜单阶段就提醒（开局前转好屏）
  const shouldHint = mode !== 'menu' || isStandalonePWA();
  if (isTouch && shouldHint && portrait && !hintDismissed) {
    if (!landscapeHint) {
      landscapeHint = document.createElement('div');
      // pointer-events-auto：结算等 Radix 模态弹窗打开时 body 会被禁用指针事件，这里必须显式恢复
      landscapeHint.className =
        'ui-block pointer-events-auto fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-6 backdrop-blur-sm';
      landscapeHint.innerHTML = `
        <div class="w-[min(340px,88vw)] rounded-3xl border border-white/10 bg-slate-900/90 p-8 text-center shadow-2xl shadow-black/60">
          <div class="mb-4 animate-bounce text-6xl">📱</div>
          <h2 class="mb-2 text-2xl font-black text-white">${L('建议横屏游玩', 'Landscape Recommended')}</h2>
          <p class="mb-6 text-sm leading-relaxed text-slate-300">${L('把手机旋转 90°，获得完整战场视野和左右双摇杆操作', 'Rotate your phone 90° for full battlefield view and dual-stick controls.')}</p>
          <button id="tb-portrait-continue" class="w-full cursor-pointer rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm text-slate-200 transition-colors active:bg-white/15">${L('继续竖屏游玩', 'Continue in Portrait')}</button>
        </div>`;
      landscapeHint.querySelector('#tb-portrait-continue')!.addEventListener('click', () => {
        hintDismissed = true;
        hideOrientationHint();
      });
      document.body.appendChild(landscapeHint);
    }
  } else {
    if (landscapeHint) hideOrientationHint();
    if (!portrait) hintDismissed = false;
  }
}

function hideOrientationHint() {
  landscapeHint?.remove();
  landscapeHint = null;
}

// ---------------- 触屏操作引导 ----------------

// 每个会话显示一次：首次进局提示摇杆操作，避免重复打扰
let touchHintEl: HTMLDivElement | null = null;
let touchHintTimer = 0;

function showTouchHint() {
  if (!isTouch || touchHintEl || sessionStorage.getItem('tb-touch-hint')) return;
  sessionStorage.setItem('tb-touch-hint', '1');
  const el = document.createElement('div');
  el.className =
    'fixed top-[20%] left-1/2 z-40 -translate-x-1/2 whitespace-nowrap rounded-2xl border border-white/10 bg-slate-950/75 px-5 py-3 text-slate-100 backdrop-blur-md transition-opacity duration-500';
  el.innerHTML =
    `<div class="text-center text-sm font-semibold">${L('🕹️ 左半屏拖动移动 · 右半屏拖动瞄准', '🕹️ Drag left to move · Drag right to aim')}</div>` +
    `<div class="mt-1 text-center text-xs text-slate-300">${L('推到底连射，或推一部分松手发射单炮', 'Push to the edge for rapid fire, or release for a single shot')}</div>`;
  document.body.appendChild(el);
  touchHintEl = el;
  touchHintTimer = window.setTimeout(() => {
    el.style.opacity = '0';
    window.setTimeout(() => hideTouchHint(), 600);
  }, 4500);
}

function hideTouchHint() {
  window.clearTimeout(touchHintTimer);
  touchHintEl?.remove();
  touchHintEl = null;
}

// ---------------- HUD 数据推送（10Hz 节流） ----------------

function pushHud(rs: RenderState | null, now: number) {
  if (now - lastHudPush < 0.1) return;
  lastHudPush = now;
  const patch: Record<string, unknown> = {};
  if (rs) {
    const self = rs.tanks.find((t) => t.isSelf);
    if (self) {
      patch.selfHp = self.hp;
      patch.buffs = { shield: self.protect, speed: self.speedLeft, rapid: self.rapidLeft };
    }
    patch.scores = rs.tanks.map((t) => ({
      id: t.id, name: t.name, score: t.score, deaths: t.deaths, team: t.team, bot: t.bot,
    }));
  }
  if (mode === 'online') {
    patch.ping = net.pingMs;
    patch.countdown = net.countdown;
  }
  const self = rs?.tanks.find((t) => t.isSelf);
  if (self) patch.selfAlive = self.alive;
  store.set(patch);
}

// ---------------- 主循环 ----------------

let lastT = performance.now();

function frame(nowMs: number) {
  requestAnimationFrame(frame);
  const now = nowMs / 1000;
  const dt = Math.min(0.05, Math.max(0, now - lastT)); // 防切后台瞬移
  lastT = now;

  let rs: RenderState | null = null;

  if (mode === 'local' && engine) {
    if (!localEnded) {
      // 直接读游戏状态取自机位置与车体朝向（避免为了一帧渲染分配 RenderState）
      const meT = engine.gs.tanks.get(engine.selfId);
      if (meT && meT.alive) input.setSelf(meT.x, meT.z, meT.hull);
    }
    input.update(dt);
    if (!localEnded) {
      // 顿帧：击杀后短暂慢镜头
      const simDt = hitstop > 0 ? dt * 0.15 : dt;
      engine.step(simDt, { mx: input.moveX, mz: input.moveZ, aim: input.aim, f: input.firing ? 1 : 0, s: 0 });
      // 事件即时消费并清空，防止结算后每帧重复播放
      if (engine.lastEvents.length) {
        handleEvents(engine.lastEvents);
        engine.lastEvents = [];
      }
      // 单机胜负：达到击杀分上限
      const maxScore = Math.max(...[...engine.gs.tanks.values()].map((t) => t.score));
      if (maxScore >= SCORE_LIMIT) {
        localEnded = true;
        input.setTpsActive(false);
        store.set({ phase: 'ended' });
      }
    }
    rs = engine.toRenderState(); // 每帧仅此一次分配
    curRs = rs;
  } else if (mode === 'online') {
    input.update(dt);
    net.pump(now);
    net.setInput({ mx: input.moveX, mz: input.moveZ, aim: input.aim, f: input.firing ? 1 : 0, s: 0 });
    rs = net.sample();
    curRs = rs;
    if (net.countdown > 0 && net.countdown !== lastCountdown) {
      lastCountdown = net.countdown;
      sound.countdown(net.countdown === 1);
    }
  }

  if (rs && mode !== 'menu') {
    syncViews(rs, now, dt);
    pushHud(rs, now);
  }
  // PC 准星：鼠标指向的地面位置
  const showAim = mode !== 'menu' && !isTouch && input.aimPoint !== null;
  aimRing.visible = showAim;
  if (showAim && input.aimPoint) aimRing.position.set(input.aimPoint.x, 0.06, input.aimPoint.z);

  hitstop = Math.max(0, hitstop - dt);
  effects.update(hitstop > 0 ? dt * 0.3 : dt);
  environment.update(dt);
  updateOrientationHint();
  syncResultMusic();
  // 菜单背景静默：半帧率渲染，把 GPU 留给游戏
  if (mode === 'menu' && (menuTick++ & 1)) return;
  scene.render();
}

let menuTick = 0;

// 性能探针：控制台 __tbStats() 查看 GPU 资源/堆内存；__tbStart() 直接开始单机（供自动化测试）
(window as unknown as Record<string, unknown>).__tbStart = () => {
  store.actions.startLocal({ name: '探针', botCount: 5, diff: 'normal', view: 'topdown' } as Parameters<typeof store.actions.startLocal>[0]);
};
(window as unknown as Record<string, unknown>).__tbStats = () => {
  const info = scene.renderer.info;
  const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  return {
    geometries: info.memory.geometries,
    textures: info.memory.textures,
    programs: info.programs?.length ?? -1,
    drawCalls: info.render.calls,
    heapMB: mem ? +(mem.usedJSHeapSize / 1048576).toFixed(1) : -1,
    knownBullets: knownBullets.size,
    tankViews: tankViews.size,
  };
};

boot();

// 首次任意点击解锁音频
window.addEventListener('pointerdown', () => sound.unlock(), { once: true });