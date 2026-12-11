// 2D（X-Z 平面）移动、碰撞与射线检测。纯 TS，前后端共用。
import { CELL, GRID, HALF } from './constants';
import { TILE } from './mapData';

export function tileIndex(c: number, r: number): number {
  return r * GRID + c;
}

export function cellToWorld(c: number, r: number): [number, number] {
  return [c * CELL + CELL / 2 - HALF, r * CELL + CELL / 2 - HALF];
}

export function worldToCell(x: number, z: number): [number, number] {
  return [Math.floor((x + HALF) / CELL), Math.floor((z + HALF) / CELL)];
}

/** 角度约定：forward = (sin(a), -cos(a))，0 = 朝 -Z */
export function angleTo(dx: number, dz: number): number {
  return Math.atan2(dx, -dz);
}

export function lerpAngle(a: number, b: number, t: number): number {
  const d = (((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
  return a + d * t;
}

/** 朝目标角旋转，单步最大 maxDelta 弧度 */
export function rotateToward(cur: number, target: number, maxDelta: number): number {
  let d = ((target - cur + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  if (d > maxDelta) d = maxDelta;
  if (d < -maxDelta) d = -maxDelta;
  return cur + d;
}

export function isSolidForTank(t: number): boolean {
  return t === TILE.BRICK || t === TILE.STEEL || t === TILE.WATER;
}

/** 圆 vs 地形格子（AABB 最近点）检测 */
export function circleHitsSolid(tiles: Uint8Array, x: number, z: number, rad: number): boolean {
  const minC = Math.max(0, Math.floor((x - rad + HALF) / CELL));
  const maxC = Math.min(GRID - 1, Math.floor((x + rad + HALF) / CELL));
  const minR = Math.max(0, Math.floor((z - rad + HALF) / CELL));
  const maxR = Math.min(GRID - 1, Math.floor((z + rad + HALF) / CELL));
  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      if (!isSolidForTank(tiles[r * GRID + c])) continue;
      const x0 = c * CELL - HALF;
      const z0 = r * CELL - HALF;
      const nx = Math.max(x0, Math.min(x, x0 + CELL));
      const nz = Math.max(z0, Math.min(z, z0 + CELL));
      const dx = x - nx;
      const dz = z - nz;
      if (dx * dx + dz * dz < rad * rad) return true;
    }
  }
  return false;
}

/** 分轴移动 + 滑动修正 + 边界钳制，返回新位置 */
export function moveTank(
  tiles: Uint8Array,
  x: number,
  z: number,
  rad: number,
  dx: number,
  dz: number
): { x: number; z: number } {
  let nx = x + dx;
  if (circleHitsSolid(tiles, nx, z, rad)) nx = x;
  let nz = z + dz;
  if (circleHitsSolid(tiles, nx, nz, rad)) nz = z;
  const lim = HALF - rad - 0.05;
  nx = Math.max(-lim, Math.min(lim, nx));
  nz = Math.max(-lim, Math.min(lim, nz));
  return { x: nx, z: nz };
}

/** 步进射线：返回是否被砖/钢阻挡（水与草不挡炮弹与视线） */
export function rayBlocked(
  tiles: Uint8Array,
  x: number,
  z: number,
  angle: number,
  maxDist: number
): { blocked: boolean; tile: number; dist: number } {
  const step = 0.4;
  const sx = Math.sin(angle);
  const sz = -Math.cos(angle);
  for (let d = step; d <= maxDist; d += step) {
    const px = x + sx * d;
    const pz = z + sz * d;
    const [c, r] = worldToCell(px, pz);
    if (c < 0 || r < 0 || c >= GRID || r >= GRID) {
      return { blocked: true, tile: TILE.EMPTY, dist: d };
    }
    const t = tiles[r * GRID + c];
    if (t === TILE.BRICK || t === TILE.STEEL) {
      return { blocked: true, tile: t, dist: d };
    }
  }
  return { blocked: false, tile: TILE.EMPTY, dist: maxDist };
}