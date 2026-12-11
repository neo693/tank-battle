// 客户端渲染状态类型：LocalEngine 与 NetClient 统一产出，main.ts 消费
export interface RenderTank {
  id: string;
  name: string;
  x: number;
  z: number;
  hull: number;
  turret: number;
  hp: number;
  alive: boolean;
  protect: boolean;
  speedLeft: number; // 加速剩余秒数
  rapidLeft: number; // 连射剩余秒数
  team: number;
  score: number;
  deaths: number;
  isSelf: boolean;
  bot: boolean;
}

export interface RenderBullet {
  id: number;
  x: number;
  z: number;
  dir: number;
}

export interface RenderPickup {
  id: number;
  type: number;
  x: number;
  z: number;
}

export interface RenderState {
  tanks: RenderTank[];
  bullets: RenderBullet[];
  pickups: RenderPickup[];
}