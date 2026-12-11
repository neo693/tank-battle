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
import { store, minimapData } from './ui/store';
import type { RenderState } from './core/types';
import type { GameEvent } from '../../shared/protocol';
import { SCORE_LIMIT } from '../../shared/constants';

const app = document.getElementById('app')!;
const scene = new SceneManager(app);
const effects = new Effects(scene.scene);
const mapView = new MapView(scene.scene);
const bulletView = new BulletView(scene.scene);
const environment = new Environment(scene.scene);
const sound = new SoundManager();
const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
const input = new InputManager(scene, isTouch);

type Mode = 'menu' | 'local' | 'online';
let mode: Mode = 'menu';
let engine: LocalEngine | null = null;
let localEnded = false;
const net = new NetClient();

const tankViews = new Map<string, TankView>();
const selfRing = makeSelfRing(scene.scene);
const aimRing = makeAimRing(scene.scene);
const knownBullets = new Set<number>();
let curRs: RenderState | null = null;
let lastCountdown = 0;
let lastHudPush = 0;
let lastLocalCfg: LocalConfig | null = null;
let hitstop = 0; // 击杀顿帧计时
let currentTiles: Uint8Array | null = null;

// ---------------- React UI 挂载与动作绑定 ----------------

createRoot(document.getElementById('ui')!).render(createElement(App));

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

// 邀请链接自动解析：/?room=XXXX
{
  const code = new URLSearchParams(location.search).get('room');
  if (code) {
    store.setName(store.get().name || '玩家');
    store.joinByCode(code.toUpperCase());
  }
}

// ---------------- 模式切换 ----------------

function startLocal(cfg: LocalConfig) {
  mode = 'local';
  localEnded = false;
  lastLocalCfg = cfg;
  engine = new LocalEngine(cfg);
  mapView.build(Array.from(engine.gs.tiles));
  currentTiles = engine.gs.tiles;
  clearViews();
  input.setTouchMode(isTouch);
  store.set({
    screen: 'game',
    mode: 'local',
    phase: 'playing',
    selfId: engine.selfId,
    cfg: { mode: cfg.mode, diff: cfg.diff, scoreLimit: SCORE_LIMIT },
    countdown: 0,
    status: '',
    winner: '',
  });
}

function startOnline(roomId: string) {
  mode = 'online';
  engine = null;
  clearViews();
  input.setTouchMode(false);
  const name = localStorage.getItem('tb-name') ?? '玩家';
  net.connect(roomId, name);
  net.onStatus = (text) => store.set({ status: text });
  net.onRoom = (msg) => {
    if (msg.tiles.length) {
      mapView.build(msg.tiles);
      currentTiles = new Uint8Array(msg.tiles);
    }
    store.set({
      screen: msg.phase === 'waiting' ? 'waiting' : 'game',
      mode: 'online',
      phase: msg.phase,
      players: msg.players,
      owner: msg.owner,
      cfg: msg.cfg,
      countdown: msg.count ?? 0,
      selfId: net.pid,
    });
    if (msg.phase === 'waiting') {
      input.setTouchMode(false);
    } else {
      input.setTouchMode(isTouch);
    }
  };
  net.onEvents = (ev) => handleEvents(ev);
}

function leaveToMenu() {
  mode = 'menu';
  engine = null;
  clearViews();
  input.setTouchMode(false);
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
        store.addKill(`${killer.name} 击毁${v.isSelf ? '了你' : `了 ${v.name}`}`);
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
    }
  }
}

function handleNewBullets(rs: RenderState) {
  for (const b of rs.bullets) {
    if (!knownBullets.has(b.id)) {
      knownBullets.add(b.id);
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
  for (const t of rs.tanks) {
    seen.add(t.id);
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
    v.update(t, dt, time);
    if (t.isSelf) {
      selfRing.visible = true;
      selfRing.position.set(t.x, 0.03, t.z);
      input.setSelf(t.x, t.z);
    }
  }
  for (const [id, v] of tankViews) {
    if (!seen.has(id)) {
      scene.scene.remove(v.group);
      v.dispose();
      tankViews.delete(id);
      lastPos.delete(id);
    }
  }
  mapView.syncPickups(rs.pickups, time);
  mapView.animate(time);
  bulletView.update(rs.bullets, time);
  handleNewBullets(rs);

  // 小地图数据（每帧写入，Minimap 组件 120ms 读取）
  if (currentTiles) minimapData.tiles = currentTiles;
  minimapData.tanks = rs.tanks.map((t) => ({ x: t.x, z: t.z, team: t.team, isSelf: t.isSelf, alive: t.alive }));
  minimapData.pickups = rs.pickups.map((p) => ({ x: p.x, z: p.z }));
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
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.85, 1.0, 24),
    new THREE.MeshBasicMaterial({ color: 0x7CFC00, transparent: true, opacity: 0.7, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.visible = false;
  parent.add(ring);
  return ring;
}

// ---------------- 竖屏提示 ----------------

let landscapeHint: HTMLDivElement | null = null;

function updateOrientationHint() {
  const portrait = window.innerHeight > window.innerWidth;
  if (isTouch && mode !== 'menu' && portrait) {
    if (!landscapeHint) {
      landscapeHint = document.createElement('div');
      landscapeHint.className =
        'fixed top-3 left-1/2 z-40 -translate-x-1/2 rounded-full border border-white/10 bg-slate-950/70 px-4 py-1.5 text-xs text-slate-200 backdrop-blur-md';
      landscapeHint.textContent = '🔄 建议横屏游玩';
      document.body.appendChild(landscapeHint);
    }
  } else if (landscapeHint) {
    landscapeHint.remove();
    landscapeHint = null;
  }
}

// ---------------- HUD 数据推送（10Hz 节流） ----------------

function pushHud(rs: RenderState | null, now: number) {
  if (now - lastHudPush < 0.1) return;
  lastHudPush = now;
  const patch: Record<string, unknown> = {};
  if (rs) {
    const self = rs.tanks.find((t) => t.isSelf);
    if (self) patch.selfHp = self.hp;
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
    input.update();
    if (!localEnded) {
      // 直接读游戏状态取自机位置（避免为了一帧渲染分配 RenderState）
      const meT = engine.gs.tanks.get(engine.selfId);
      if (meT && meT.alive) input.setSelf(meT.x, meT.z);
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
        store.set({ phase: 'ended' });
      }
    }
    rs = engine.toRenderState(); // 每帧仅此一次分配
    curRs = rs;
  } else if (mode === 'online') {
    input.update();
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
  store.actions.startLocal({ name: '探针', botCount: 5, diff: 'normal' } as Parameters<typeof store.actions.startLocal>[0]);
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

requestAnimationFrame(frame);

// 首次任意点击解锁音频
window.addEventListener('pointerdown', () => sound.unlock(), { once: true });