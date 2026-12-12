// WebSocket 消息协议：前后端共用，全部为可 JSON 序列化的短结构。
// 客户端 → 服务端输入意图（严禁上报坐标）
export interface Input {
  mx: number; // 移动向量 x [-1,1]
  mz: number; // 移动向量 z [-1,1]
  aim: number; // 炮塔目标角（弧度，0 = -Z）
  f: 0 | 1; // 开火意图
  s: number; // 客户端序列号
}

export const EMPTY_INPUT: Input = { mx: 0, mz: 0, aim: 0, f: 0, s: 0 };

// ---------- 大厅（LobbyDO） ----------
export type LobbyMsg =
  | { t: 'list' }
  | { t: 'create'; name: string; mode: 'ffa' | 'team' }
  | { t: 'rooms'; rooms: LobbyRoomInfo[] }
  | { t: 'created'; roomId: string }
  | { t: 'err'; msg: string };

export type ViewMode = 'topdown' | 'tps';

export interface LobbyRoomInfo {
  id: string;
  n: number; // 当前人数
  mode: 'ffa' | 'team';
  view?: ViewMode;
  phase: string;
}

// ---------- 房间（RoomDO） ----------
export type RoomClientMsg =
  | { t: 'join'; name: string; token?: string }
  | { t: 'in'; mx: number; mz: number; aim: number; f: 0 | 1; s: number }
  | { t: 'ready'; v: 0 | 1 }
  | { t: 'cfg'; mode?: 'ffa' | 'team'; view?: ViewMode; addBot?: boolean; delBot?: boolean; diff?: DiffKey }
  | { t: 'start' }
  | { t: 'restart' }
  | { t: 'ping'; ts: number };

export type DiffKey = 'easy' | 'normal' | 'hard';

export type RoomServerMsg =
  | { t: 'welcome'; pid: string; token: string }
  | { t: 'room'; phase: RoomPhase; players: PlayerInfo[]; owner: string; cfg: RoomCfg; tiles: number[]; count?: number }
  | { t: 'snap'; s: number; tk: TankSnap[]; bl: BulletSnap[]; pk: PickupSnap[]; ev: GameEvent[] }
  | { t: 'pong'; ts: number }
  | { t: 'err'; msg: string };

export type RoomPhase = 'waiting' | 'countdown' | 'playing' | 'ended';

export interface RoomCfg {
  mode: 'ffa' | 'team';
  view: ViewMode;
  diff: DiffKey;
  scoreLimit: number;
}

export interface PlayerInfo {
  id: string;
  name: string;
  ready: boolean;
  bot: boolean;
  diff?: DiffKey;
  team: number;
  score: number;
  deaths: number;
}

// 快照短键名：坐标与角度保留 2 位小数
export type TankSnap = [string, number, number, number, number, number, 0 | 1, 0 | 1, number, number, number, number];
// [id, x, z, hull, turret, hp, alive, protect, score, team, speedLeft, rapidLeft]（后两项为增益剩余秒数，取整）
export type BulletSnap = [number, number, number, number];
export type PickupSnap = [number, number, number, number];

export type GameEvent =
  | ['k', string, string] // 击杀：受害者, 击杀者
  | ['w', number] // 砖墙销毁：格子 index
  | ['h', string] // 坦克受击：id
  | ['s', number, number, string]; // 道具拾取：pickupId, type, 拾取者 id