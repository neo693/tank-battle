// 权威对局模拟：创建对局、结算移动/炮弹/道具/击杀，并生成快照。
// RoomDO（联机）与 LocalEngine（单人）共用同一份逻辑。
import {
  TANK_R, TANK_SPEED, HULL_ROT, TURRET_ROT, BULLET_SPEED, BULLET_LIFE, FIRE_CD,
  MAX_HP, DMG, BRICK_HP, RESPAWN, PROTECT, PICKUP_EVERY, PICKUP_MAX,
  PICKUP as PT,
} from './constants';
import { TILE, buildTiles, SPAWN_CELLS } from './mapData';
import {
  angleTo, rotateToward, moveTank, cellToWorld, worldToCell, isSolidForTank, rayBlocked,
} from './physics';
import { EMPTY_INPUT } from './protocol';
import type { Input, GameEvent, DiffKey } from './protocol';
import type { TankSnap, BulletSnap, PickupSnap } from './protocol';
import { createBot, botThink } from './botAI';
import type { BotBrain } from './botAI';

export interface Tank {
  id: string;
  name: string;
  team: number;
  bot: boolean;
  x: number; z: number;
  hull: number; turret: number;
  hp: number;
  alive: boolean;
  respawnAt: number;
  protectUntil: number;
  fireCd: number;
  score: number;
  deaths: number;
  speedUntil: number;
  rapidUntil: number;
  lmX: number; lmZ: number; // 最近移动方向（供 AI 提前量）
  lastMoveAt: number; lastFireAt: number; // 草丛隐身：最近移动/开火时刻
  lastIn: Input; // 机器人降频决策间的保持输入
  brain?: BotBrain;
}

export interface Bullet {
  id: number; x: number; z: number; dir: number;
  owner: string; born: number;
}

export interface Pickup { id: number; type: number; x: number; z: number; }

export interface GameState {
  time: number;
  tiles: Uint8Array;
  brickHp: Uint8Array;
  tanks: Map<string, Tank>;
  bullets: Bullet[];
  pickups: Pickup[];
  nextBulletId: number;
  nextPickupId: number;
  pickupTimer: number;
  cfg: { mode: 'ffa' | 'team'; scoreLimit: number };
}

export function createGame(cfg: { mode: 'ffa' | 'team'; scoreLimit: number }): GameState {
  return {
    time: 0,
    tiles: buildTiles(),
    brickHp: new Uint8Array(400).fill(BRICK_HP),
    tanks: new Map(),
    bullets: [],
    pickups: [],
    nextBulletId: 1,
    nextPickupId: 1,
    pickupTimer: PICKUP_EVERY * 0.5,
    cfg,
  };
}

export function addPlayer(gs: GameState, id: string, name: string, team: number): Tank {
  const [c, r] = SPAWN_CELLS[gs.tanks.size % SPAWN_CELLS.length];
  const [x, z] = cellToWorld(c, r);
  const tank: Tank = {
    id, name, team, bot: false,
    x, z, hull: 0, turret: 0,
    hp: MAX_HP, alive: true,
    respawnAt: 0, protectUntil: gs.time + PROTECT,
    fireCd: 0, score: 0, deaths: 0, lastMoveAt: 0, lastFireAt: 0,
    speedUntil: 0, rapidUntil: 0, lmX: 0, lmZ: 0, lastIn: { ...EMPTY_INPUT },
  };
  gs.tanks.set(id, tank);
  return tank;
}

export function addBot(gs: GameState, id: string, name: string, team: number, diff: DiffKey): Tank {
  const tank = addPlayer(gs, id, name, team);
  tank.bot = true;
  tank.brain = createBot(diff);
  return tank;
}

function respawn(gs: GameState, t: Tank) {
  // 选离存活敌人最远的出生点
  let bestIdx = 0;
  let bestScore = -1;
  SPAWN_CELLS.forEach(([c, r], i) => {
    const [x, z] = cellToWorld(c, r);
    let nearest = Infinity;
    for (const o of gs.tanks.values()) {
      if (!o.alive || o.id === t.id) continue;
      if (gs.cfg.mode === 'team' && o.team === t.team) continue;
      nearest = Math.min(nearest, Math.hypot(o.x - x, o.z - z));
    }
    if (nearest > bestScore) { bestScore = nearest; bestIdx = i; }
  });
  const [c, r] = SPAWN_CELLS[bestIdx];
  const [x, z] = cellToWorld(c, r);
  t.x = x; t.z = z;
  t.hp = MAX_HP;
  t.alive = true;
  t.protectUntil = gs.time + PROTECT;
  t.fireCd = 0;
}

/** 推进一帧。dt 由调用方钳制；inputs 为真人最新意图，机器人内部决策。 */
export function stepGame(gs: GameState, dtRaw: number, inputs: Map<string, Input>): GameEvent[] {
  const dt = Math.min(dtRaw, 0.05); // 防切后台穿墙
  gs.time += dt;
  const events: GameEvent[] = [];

  for (const t of gs.tanks.values()) {
    if (!t.alive) {
      if (gs.time >= t.respawnAt) respawn(gs, t);
      continue;
    }
    // ---- 输入（真人 or 机器人降频决策） ----
    let inp: Input;
    if (t.bot && t.brain) {
      if (gs.time >= t.brain.next) {
        inp = botThink(gs, t, t.brain);
        t.lastIn = inp;
        t.brain.next = gs.time + 0.2 + Math.random() * 0.05;
      } else {
        inp = t.lastIn; // 降频思考期间保持上次指令
      }
    } else {
      inp = inputs.get(t.id) ?? EMPTY_INPUT;
    }
    t.fireCd = Math.max(0, t.fireCd - dt);

    // ---- 移动（车体朝移动方向旋转，位移按输入向量） ----
    let mx = inp.mx;
    let mz = inp.mz;
    const mag = Math.hypot(mx, mz);
    if (mag > 1) { mx /= mag; mz /= mag; }
    if (mag > 0.01) {
      t.lmX = mx; t.lmZ = mz;
      t.lastMoveAt = gs.time;
      const desired = angleTo(mx, mz);
      t.hull = rotateToward(t.hull, desired, HULL_ROT * dt);
      const speed = TANK_SPEED * (gs.time < t.speedUntil ? 1.5 : 1);
      const np = moveTank(gs.tiles, t.x, t.z, TANK_R, mx * speed * dt, mz * speed * dt);
      t.x = np.x; t.z = np.z;
    }
    t.turret = rotateToward(t.turret, inp.aim, TURRET_ROT * dt);

    // ---- 开火 ----
    if (inp.f && t.fireCd <= 0) {
      const cd = FIRE_CD * (gs.time < t.rapidUntil ? 0.5 : 1);
      t.fireCd = cd;
      t.lastFireAt = gs.time;
      gs.bullets.push({
        id: gs.nextBulletId++,
        x: t.x + Math.sin(t.turret) * 1.0,
        z: t.z - Math.cos(t.turret) * 1.0,
        dir: aimAssist(gs, t),
        owner: t.id,
        born: gs.time,
      });
    }
  }

  // ---- 炮弹推进（2 段子步进防穿透） ----
  const keep: Bullet[] = [];
  for (const b of gs.bullets) {
    let killed = gs.time - b.born > BULLET_LIFE;
    for (let s = 0; s < 2 && !killed; s++) {
      b.x += Math.sin(b.dir) * BULLET_SPEED * dt * 0.5;
      b.z += -Math.cos(b.dir) * BULLET_SPEED * dt * 0.5;
      const [c, r] = worldToCell(b.x, b.z);
      if (c < 0 || r < 0 || c >= 20 || r >= 20) { killed = true; break; }
      const idx = r * 20 + c;
      const tile = gs.tiles[idx];
      if (tile === TILE.BRICK) {
        gs.brickHp[idx] = Math.max(0, gs.brickHp[idx] - 1);
        if (gs.brickHp[idx] <= 0) {
          gs.tiles[idx] = TILE.EMPTY;
          events.push(['w', idx]);
        }
        killed = true;
      } else if (tile === TILE.STEEL) {
        killed = true;
      } else {
        for (const t of gs.tanks.values()) {
          if (!t.alive || t.id === b.owner) continue;
          const owner = gs.tanks.get(b.owner);
          if (owner && gs.cfg.mode === 'team' && owner.team === t.team) continue;
          if (gs.time < t.protectUntil) continue;
          const d = Math.hypot(t.x - b.x, t.z - b.z);
          if (d < TANK_R + 0.35) {
            t.hp -= DMG;
            events.push(['h', t.id]);
            if (t.hp <= 0) {
              t.alive = false;
              t.deaths++;
              t.respawnAt = gs.time + RESPAWN;
              if (owner) owner.score++;
              events.push(['k', t.id, b.owner]);
            }
            killed = true;
            break;
          }
        }
      }
    }
    if (!killed) keep.push(b);
  }
  gs.bullets = keep;

  // ---- 道具 ----
  gs.pickupTimer -= dt;
  if (gs.pickupTimer <= 0) {
    gs.pickupTimer = PICKUP_EVERY;
    if (gs.pickups.length < PICKUP_MAX) {
      for (let i = 0; i < 64; i++) {
        const c = (Math.random() * 20) | 0;
        const r = (Math.random() * 20) | 0;
        if (isSolidForTank(gs.tiles[r * 20 + c])) continue;
        const [x, z] = cellToWorld(c, r);
        const type = 1 + ((Math.random() * 4) | 0);
        gs.pickups.push({ id: gs.nextPickupId++, type, x, z });
        break;
      }
    }
  }
  for (let i = gs.pickups.length - 1; i >= 0; i--) {
    const p = gs.pickups[i];
    for (const t of gs.tanks.values()) {
      if (!t.alive) continue;
      if (Math.hypot(t.x - p.x, t.z - p.z) < TANK_R + 0.5) {
        applyPickup(gs, t, p.type);
        events.push(['s', p.id, p.type, t.id]);
        gs.pickups.splice(i, 1);
        break;
      }
    }
  }

  return events;
}

/** 轻度瞄准辅助：炮口 8° 锥角内有无阻挡的敌人时，炮弹吸附向敌人（不穿透地形检测，避免打墙） */
function aimAssist(gs: GameState, t: Tank): number {
  let best = t.turret;
  let bestAng = 0.14; // ≈ 8°
  let bestDist = Infinity;
  for (const o of gs.tanks.values()) {
    if (!o.alive || o.id === t.id) continue;
    if (gs.cfg.mode === 'team' && o.team === t.team) continue;
    const dx = o.x - t.x;
    const dz = o.z - t.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 20 || dist >= bestDist) continue;
    const a = angleTo(dx, dz);
    const off = Math.abs(((a - t.turret + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
    if (off > bestAng) continue;
    // 必须有直线视线，避免吸附向墙后的敌人浪费炮弹
    if (rayBlocked(gs.tiles, t.x, t.z, a, dist).blocked) continue;
    best = a;
    bestAng = off;
    bestDist = dist;
  }
  return best;
}

function applyPickup(gs: GameState, t: Tank, type: number) {
  if (type === PT.MED) t.hp = Math.min(MAX_HP, t.hp + 50);
  else if (type === PT.SHIELD) t.protectUntil = gs.time + 5;
  else if (type === PT.SPEED) t.speedUntil = gs.time + 6;
  else if (type === PT.RAPID) t.rapidUntil = gs.time + 6;
}

const r2n = (v: number) => Math.round(v * 100) / 100;

/** 生成 20Hz 广播快照（短键名、2 位小数） */
export function snapshot(gs: GameState, events: GameEvent[]): {
  tk: TankSnap[]; bl: BulletSnap[]; pk: PickupSnap[]; ev: GameEvent[];
} {
  const tk: TankSnap[] = [];
  for (const t of gs.tanks.values()) {
    tk.push([
      t.id, r2n(t.x), r2n(t.z), r2n(t.hull), r2n(t.turret),
      t.hp, t.alive ? 1 : 0, gs.time < t.protectUntil ? 1 : 0,
      t.score, t.team,
      Math.max(0, Math.ceil(t.speedUntil - gs.time)),
      Math.max(0, Math.ceil(t.rapidUntil - gs.time)),
    ]);
  }
  const bl: BulletSnap[] = gs.bullets.map((b) => [b.id, r2n(b.x), r2n(b.z), r2n(b.dir)]);
  const pk: PickupSnap[] = gs.pickups.map((p) => [p.id, p.type, r2n(p.x), r2n(p.z)]);
  return { tk, bl, pk, ev: events };
}