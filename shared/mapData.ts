// 地形常量与地图数据（纯数据，前后端共用）

export const TILE = {
  EMPTY: 0,
  BRICK: 1, // 可破坏
  STEEL: 2, // 不可破坏
  WATER: 3, // 挡坦克、炮弹可飞越
  GRASS: 4, // 通行、视觉遮挡
} as const;
export type TileId = (typeof TILE)[keyof typeof TILE];

const CHAR_TO_TILE: Record<string, number> = {
  '.': TILE.EMPTY,
  B: TILE.BRICK,
  S: TILE.STEEL,
  W: TILE.WATER,
  G: TILE.GRASS,
};

// 左半 10 列图案，运行时镜像成 20x20，保证对称
const ART: string[] = [
  '..........',
  '.BB..S....',
  '.BB..S.BB.',
  '......S.BB',
  '.SS.......',
  '..GG..BB..',
  '...B..BB..',
  '...B......',
  '.WW....S..',
  '.WW.......',
  '.......WW.',
  '..S....WW.',
  '..S..B....',
  '.....B..GG',
  '.BB..B....',
  '.BB....S..',
  '.......S..',
  '..B...S...',
  '..B....S..',
  '..........',
];

/** 生成镜像后的 20x20 地形数组（行主序 index = r * GRID + c） */
export function buildTiles(): Uint8Array {
  const tiles = new Uint8Array(20 * 20);
  for (let r = 0; r < ART.length; r++) {
    const half = ART[r];
    for (let c = 0; c < 10; c++) {
      const t = CHAR_TO_TILE[half[c]] ?? 0;
      tiles[r * 20 + c] = t;
      tiles[r * 20 + (19 - c)] = t;
    }
  }
  return tiles;
}

/** 出生点（格坐标），四角 + 中路两处 */
export const SPAWN_CELLS: Array<[number, number]> = [
  [0, 0],
  [19, 0],
  [0, 19],
  [19, 19],
  [9, 9],
  [10, 10],
];