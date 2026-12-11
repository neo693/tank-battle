// 机器人 AI：轻量状态机 + BFS 网格寻路 + DDA 视线检测。
// 机器人只输出与真人一致的 Input，由 shared/simulation 统一结算。
import type { GameState, Tank } from './simulation';
import type { DiffKey, Input } from './protocol';
import { GRID, TANK_SPEED, BULLET_SPEED, GRASS_SIGHT } from './constants';
import { TILE } from './mapData';
import {
  angleTo, worldToCell, cellToWorld, rayBlocked, isSolidForTank, grassConcealed,
} from './physics';

export interface BotBrain {
  diff: DiffKey;
  next: number; // 下次决策时间戳（游戏时间）
  path: number[]; // 扁平格子索引序列 [c, r, c, r...]
  pathIdx: number;
  wander: number; // 随机游走目标格子
}

export const BOT_PRESETS: Record<DiffKey, {
  err: number; interval: number; dodge: boolean; breakWall: boolean; lead: boolean;
}> = {
  easy: { err: 0.31, interval: 0.4, dodge: false, breakWall: false, lead: false },
  normal: { err: 0.14, interval: 0.25, dodge: false, breakWall: true, lead: false },
  hard: { err: 0.035, interval: 0.15, dodge: true, breakWall: true, lead: true },
};

export function createBot(diff: DiffKey): BotBrain {
  return { diff, next: 0, path: [], pathIdx: 0, wander: -1 };
}

/** BFS 寻路：返回格子索引路径（不含起点），不可达返回空 */
function bfsPath(tiles: Uint8Array, from: number, to: number): number[] {
  if (from === to) return [];
  const prev = new Int32Array(GRID * GRID).fill(-1);
  const visited = new Uint8Array(GRID * GRID);
  const queue = [from];
  visited[from] = 1;
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const c = cur % GRID;
    const r = (cur / GRID) | 0;
    const neighbors = [
      c > 0 ? cur - 1 : -1,
      c < GRID - 1 ? cur + 1 : -1,
      r > 0 ? cur - GRID : -1,
      r < GRID - 1 ? cur + GRID : -1,
    ];
    for (const nb of neighbors) {
      if (nb < 0 || visited[nb] || isSolidForTank(tiles[nb])) continue;
      visited[nb] = 1;
      prev[nb] = cur;
      if (nb === to) {
        const path: number[] = [];
        let p = nb;
        while (p !== from && p >= 0) { path.push(p); p = prev[p]; }
        path.reverse();
        return path;
      }
      queue.push(nb);
    }
  }
  return [];
}

function randomWalkableCell(tiles: Uint8Array): number {
  for (let i = 0; i < 64; i++) {
    const idx = (Math.random() * GRID * GRID) | 0;
    if (!isSolidForTank(tiles[idx])) return idx;
  }
  return -1;
}

function moveAlongPath(gs: GameState, tank: Tank, path: number[], idx: number): Input {
  const out: Input = { mx: 0, mz: 0, aim: tank.turret, f: 0, s: 0 };
  while (idx < path.length) {
    const c = path[idx] % GRID;
    const r = (path[idx] / GRID) | 0;
    const [wx, wz] = cellToWorld(c, r);
    const dx = wx - tank.x;
    const dz = wz - tank.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.35) { idx++; continue; }
    out.mx = dx / d;
    out.mz = dz / d;
    out.aim = angleTo(dx, dz);
    break;
  }
  return out;
}

/** 决策一次并返回本 tick 的输入（调用方负责降频） */
export function botThink(gs: GameState, tank: Tank, brain: BotBrain): Input {
  const preset = BOT_PRESETS[brain.diff];
  const inp: Input = { mx: 0, mz: 0, aim: tank.turret, f: 0, s: 0 };

  // ---- 困难难度：横向躲避来袭炮弹 ----
  if (preset.dodge) {
    for (const b of gs.bullets) {
      if (b.owner === tank.id) continue;
      const px = tank.x - b.x;
      const pz = tank.z - b.z;
      const vx = Math.sin(b.dir) * BULLET_SPEED;
      const vz = -Math.cos(b.dir) * BULLET_SPEED;
      const v2 = vx * vx + vz * vz;
      const t = -(px * vx + pz * vz) / v2;
      if (t <= 0 || t > 0.6) continue;
      const cx = px + vx * t;
      const cz = pz + vz * t;
      if (cx * cx + cz * cz < 1.44) {
        // 垂直方向躲避
        const side = px * vz - pz * vx > 0 ? 1 : -1;
        const len = Math.hypot(vx, vz);
        inp.mx = (-vz / len) * side;
        inp.mz = (vx / len) * side;
        inp.aim = angleTo(-vx, -vz);
        return inp;
      }
    }
  }

  // ---- 索敌 ----
  let target: Tank | null = null;
  let best = Infinity;
  for (const t of gs.tanks.values()) {
    if (!t.alive || t.id === tank.id) continue;
    if (gs.cfg.mode === 'team' && t.team === tank.team) continue;
    const d = Math.hypot(t.x - tank.x, t.z - tank.z);
    // 草丛隐身：被草遮蔽且目标静止（贴脸例外；移动/开火会暴露）
    if (d > GRASS_SIGHT && grassConcealed(gs.tiles, tank.x, tank.z, t.x, t.z, gs.time, t.lastMoveAt, t.lastFireAt)) continue;
    if (d < best) { best = d; target = t; }
  }

  if (target) {
    const [tc, tr] = worldToCell(target.x, target.z);
    let aimAngle = angleTo(target.x - tank.x, target.z - tank.z);
    // 困难：简易提前量
    if (preset.lead && (tank.lmX || tank.lmZ)) {
      const tt = best / BULLET_SPEED;
      aimAngle = angleTo(
        target.x + tank.lmX * TANK_SPEED * tt - tank.x,
        target.z + tank.lmZ * TANK_SPEED * tt - tank.z
      );
    }
    // 瞄准误差（每帧小抖动，模拟人为不稳定）
    aimAngle += (Math.random() - 0.5) * 2 * preset.err * 0.3;

    const ray = rayBlocked(gs.tiles, tank.x, tank.z, aimAngle, best + 1);
    if (!ray.blocked) {
      inp.aim = aimAngle;
      inp.f = 1;
      // 距离过近时向敌人缓慢逼近
      if (best > 4) {
        const p = moveAlongPath(gs, tank, bfsPath(gs.tiles,
          worldToCell(tank.x, tank.z)[1] * GRID + worldToCell(tank.x, tank.z)[0],
          tr * GRID + tc), 0);
        inp.mx = p.mx; inp.mz = p.mz;
        if (!inp.mx && !inp.mz) inp.aim = aimAngle;
      }
      return inp;
    }
    if (preset.breakWall && ray.tile === TILE.BRICK && best < 12) {
      inp.aim = aimAngle; // 开炮拆墙
      inp.f = 1;
      return inp;
    }
    // 被钢板挡住：寻路绕后
    const [c, r] = worldToCell(tank.x, tank.z);
    const path = bfsPath(gs.tiles, r * GRID + c, tr * GRID + tc);
    if (path.length) {
      const p = moveAlongPath(gs, tank, path, 0);
      inp.mx = p.mx; inp.mz = p.mz;
      inp.aim = aimAngle;
      return inp;
    }
  }

  // ---- 巡逻 ----
  const [c, r] = worldToCell(tank.x, tank.z);
  const self = r * GRID + c;
  if (!brain.path.length || brain.pathIdx >= brain.path.length) {
    if (brain.wander < 0 || isSolidForTank(gs.tiles[brain.wander])) {
      brain.wander = randomWalkableCell(gs.tiles);
    }
    brain.path = bfsPath(gs.tiles, self, brain.wander);
    brain.pathIdx = 0;
    if (!brain.path.length) brain.wander = -1;
  }
  const p = moveAlongPath(gs, tank, brain.path, brain.pathIdx);
  brain.pathIdx++;
  return p;
}