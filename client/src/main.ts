// 入口：主循环、模式切换（本地单人 / 联机）、事件驱动的特效与音效
import * as THREE from 'three';
import { SceneManager } from './core/SceneManager';
import { InputManager } from './core/InputManager';
import { SoundManager } from './core/SoundManager';
import { LocalEngine } from './core/LocalEngine';
import type { LocalConfig } from './core/LocalEngine';
import { NetClient } from './network/NetClient';
import { TankView, TEAM_COLORS } from './render/TankView';
import { MapView } from './render/MapView';
import { Effects } from './render/Effects';
import { LobbyUI } from './ui/LobbyUI';
import { HUD } from './ui/HUD';
import type { RenderState, RenderTank } from './core/types';
import type { GameEvent } from '../../shared/protocol';

const app = document.getElementById('app')!;
const scene = new SceneManager(app);
const effects = new Effects(scene.scene);
const mapView = new MapView(scene.scene);
const sound = new SoundManager();
const hud = new HUD(app);
const lobby = new LobbyUI(app);
const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
const input = new InputManager(scene, isTouch);

type Mode = 'menu' | 'local' | 'online';
let mode: Mode = 'menu';
let engine: LocalEngine | null = null;
const net = new NetClient();

const tankViews = new Map<string, TankView>();
const selfRing = makeSelfRing(scene.scene);
const knownBullets = new Set<number>();
let curRs: RenderState | null = null;
let lastCountdown = 0;
let landscapeHint: HTMLDivElement | null = null;

// ---------------- 模式切换 ----------------

lobby.onStartLocal = (cfg) => {
  sound.unlock();
  startLocal({ ...cfg, mode: 'ffa' });
};

lobby.onJoinRoom = (roomId) => {
  sound.unlock();
  startOnline(roomId);
};

lobby.onLeave = () => {
  net.close();
  leaveToMenu();
};

lobby.onReady = (v) => net.send({ t: 'ready', v: v ? 1 : 0 });
lobby.onCfg = (msg) => net.send({ t: 'cfg', ...msg });
lobby.onStart = () => net.send({ t: 'start' });

hud.onRestart = () => {
  if (mode === 'online') net.send({ t: 'restart' });
  else if (mode === 'local' && lastLocalCfg) startLocal(lastLocalCfg);
};
hud.onLeave = () => {
  net.close();
  leaveToMenu();
};

let lastLocalCfg: LocalConfig | null = null;

function startLocal(cfg: LocalConfig) {
  mode = 'local';
  lastLocalCfg = cfg;
  engine = new LocalEngine(cfg);
  mapView.build(Array.from(engine.gs.tiles));
  clearViews();
  lobby.showMenu(false);
  hud.show(true);
  input.setTouchMode(isTouch);
}

function startOnline(roomId: string) {
  mode = 'online';
  engine = null;
  clearViews();
  lobby.showMenu(false);
  hud.show(false);
  input.setTouchMode(false);
  const name = localStorage.getItem('tb-name') ?? '玩家';
  net.connect(roomId, name);
  net.onStatus = (text) => lobby.setStatus(text);
  net.onRoom = (msg) => {
    if (msg.tiles.length) mapView.build(msg.tiles);
    if (msg.phase === 'playing' || msg.phase === 'ended') {
      lobby.showMenu(false);
      hud.show(true);
      input.setTouchMode(isTouch);
    } else if (msg.phase === 'waiting') {
      hud.show(false);
      input.setTouchMode(false);
      lobby.updateRoom(net.roomId, msg.phase, msg.players, msg.owner, msg.cfg, net.pid);
    }
    if (msg.phase === 'countdown') {
      lobby.showMenu(false);
      hud.show(true);
    }
  };
  net.onEvents = (ev) => handleEvents(ev);
}

function leaveToMenu() {
  mode = 'menu';
  engine = null;
  clearViews();
  hud.show(false);
  input.setTouchMode(false);
  lobby.showMenu(true);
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
      if (v) effects.explosion(v.x, v.z);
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
    }
  }
  if (knownBullets.size > 400) knownBullets.clear();
  const alive = new Set(rs.bullets.map((b) => b.id));
  for (const id of knownBullets) if (!alive.has(id)) knownBullets.delete(id);
}

// ---------------- 视图同步 ----------------

function syncViews(rs: RenderState, time: number, dt: number) {
  const seen = new Set<string>();
  for (const t of rs.tanks) {
    seen.add(t.id);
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
    }
  }
  mapView.syncPickups(rs.pickups, time);
  handleNewBullets(rs);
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

function updateOrientationHint() {
  const portrait = window.innerHeight > window.innerWidth;
  if (isTouch && mode !== 'menu' && portrait) {
    if (!landscapeHint) {
      landscapeHint = document.createElement('div');
      Object.assign(landscapeHint.style, {
        position: 'fixed', top: '10px', left: '50%', transform: 'translateX(-50%)',
        background: 'rgba(0,0,0,0.6)', padding: '6px 14px', borderRadius: '16px',
        fontSize: '12px', zIndex: '40',
      });
      landscapeHint.textContent = '🔄 建议横屏游玩';
      document.body.appendChild(landscapeHint);
    }
  } else if (landscapeHint) {
    landscapeHint.remove();
    landscapeHint = null;
  }
}

// ---------------- 主循环 ----------------

let lastT = performance.now();
lobby.showMenu(true);

function frame(nowMs: number) {
  requestAnimationFrame(frame);
  const now = nowMs / 1000;
  const dt = Math.min(0.05, Math.max(0, now - lastT)); // 防切后台瞬移
  lastT = now;
  const time = now;

  let rs: RenderState | null = null;

  if (mode === 'local' && engine) {
    input.update();
    const me = engine.toRenderState().tanks.find((t) => t.isSelf);
    if (me && me.alive) {
      input.setSelf(me.x, me.z);
    }
    engine.step(dt, { mx: input.moveX, mz: input.moveZ, aim: input.aim, f: input.firing ? 1 : 0, s: 0 });
    rs = engine.toRenderState();
    curRs = rs;
    handleEvents(engine.lastEvents);
    hud.update(rs, playersFromState(rs), 'playing', engine.gs.cfg as any, 0, 0, false);
  } else if (mode === 'online') {
    input.update();
    net.pump(now);
    net.setInput({ mx: input.moveX, mz: input.moveZ, aim: input.aim, f: input.firing ? 1 : 0, s: 0 });
    rs = net.sample();
    curRs = rs;
    if (net.phase === 'waiting') {
      lobby.updateRoom(net.roomId, net.phase, net.players, net.owner, net.cfg, net.pid);
    } else if (rs) {
      hud.update(rs, net.players, net.phase, net.cfg, net.countdown, net.pingMs, true);
      if (net.countdown > 0 && net.countdown !== lastCountdown) {
        lastCountdown = net.countdown;
        sound.countdown(net.countdown === 1);
      }
    }
  }

  if (rs && mode !== 'menu') syncViews(rs, time, dt);
  effects.update(dt);
  updateOrientationHint();
  scene.render();
}

function playersFromState(rs: RenderState) {
  return rs.tanks.map((t) => ({
    id: t.id, name: t.name, ready: true, bot: t.bot, team: t.team,
    score: t.score, deaths: t.deaths,
  }));
}

requestAnimationFrame(frame);

// 首次任意点击解锁音频
window.addEventListener('pointerdown', () => sound.unlock(), { once: true });