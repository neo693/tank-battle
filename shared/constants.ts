// 全局数值配置：前后端共用，禁止引入任何平台 API

/** 地图格数（20x20） */
export const GRID = 20;
/** 每格世界尺寸 */
export const CELL = 2;
/** 地图半宽（世界坐标以地图中心为原点） */
export const HALF = (GRID * CELL) / 2;

/** 坦克碰撞半径 */
export const TANK_R = 0.65;
/** 坦克移动速度（单位/秒） */
export const TANK_SPEED = 4.6;
/** 车体旋转速度（弧度/秒） */
export const HULL_ROT = 8;
/** 炮塔旋转速度（弧度/秒）——调快以保证指向手感 */
export const TURRET_ROT = 16;

/** 炮弹速度 */
export const BULLET_SPEED = 13;
/** 炮弹存活时间（秒） */
export const BULLET_LIFE = 2.6;
/** 开火冷却（秒） */
export const FIRE_CD = 0.55;

/** 初始/回复血量 */
export const MAX_HP = 100;
/** 炮弹伤害 */
export const DMG = 34;
/** 砖墙耐打数 */
export const BRICK_HP = 2;

/** 重生等待（秒） */
export const RESPAWN = 3;
/** 重生保护（秒） */
export const PROTECT = 2.5;

/** 草丛隐身距离：目标贴近此距离内时草丛不再遮蔽视线（防贴脸仍隐形） */
export const GRASS_SIGHT = 3;

/** 暴露窗口（秒）：草丛中移动或开火后，此时长内会被看见 */
export const GRASS_REVEAL = 0.8;

/** 权威物理频率 */
export const TICK = 20;
export const TICK_MS = 1000 / TICK;

/** 道具刷新间隔与同屏上限 */
export const PICKUP_EVERY = 10;
export const PICKUP_MAX = 3;

/** 单局时长上限（秒），到时按分数结算 */
export const MATCH_TIME = 300;
/** 击杀分上限 */
export const SCORE_LIMIT = 15;

/** 道具类型 */
export const PICKUP = {
  MED: 1, // 维修回血 +50
  SHIELD: 2, // 5 秒护盾
  SPEED: 3, // 6 秒移速 x1.5
  RAPID: 4, // 6 秒射速 x2
} as const;

/** 房间人数上限（真人 + 机器人） */
export const MAX_PLAYERS = 6;

/** 快照/插值：客户端远端渲染延迟（秒） */
export const INTERP_DELAY = 0.1;