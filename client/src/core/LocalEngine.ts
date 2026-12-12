// 单人本地引擎：纯浏览器运行，直接调用 shared 物理与 botAI，零网络零延迟
import {
  createGame, addPlayer, addBot, stepGame, snapshot,
} from '../../../shared/simulation';
import type { GameState } from '../../../shared/simulation';
import type { Input, GameEvent, DiffKey, ViewMode } from '../../../shared/protocol';
import type { RenderState } from './types';

const LOCAL_BOT_NAMES = ['钢铁威利', '履带-R1', '炮塔二号', '铁皮憨憨', '弹壳先生'];

export interface LocalConfig {
  botCount: number;
  diff: DiffKey;
  mode: 'ffa' | 'team';
  view: ViewMode;
  name: string;
}

export class LocalEngine {
  gs: GameState;
  readonly selfId = 'local-me';
  private inputs = new Map<string, Input>();
  lastEvents: GameEvent[] = [];

  constructor(cfg: LocalConfig) {
    this.gs = createGame({ mode: cfg.mode, scoreLimit: 15 });
    addPlayer(this.gs, this.selfId, cfg.name || '玩家', 0);
    for (let i = 0; i < cfg.botCount; i++) {
      addBot(
        this.gs,
        'bot' + i,
        LOCAL_BOT_NAMES[i % LOCAL_BOT_NAMES.length],
        (i + 1) % 2,
        cfg.diff
      );
    }
    this.inputs.set(this.selfId, { mx: 0, mz: 0, aim: 0, f: 0, s: 0 });
  }

  step(dt: number, input: Input) {
    this.inputs.set(this.selfId, input);
    this.lastEvents = stepGame(this.gs, dt, this.inputs);
  }

  toRenderState(): RenderState {
    const rs: RenderState = { tanks: [], bullets: [], pickups: [], };
    for (const t of this.gs.tanks.values()) {
      rs.tanks.push({
        id: t.id, name: t.name, x: t.x, z: t.z,
        hull: t.hull, turret: t.turret, hp: t.hp,
        alive: t.alive,
        protect: this.gs.time < t.protectUntil,
        speedLeft: Math.max(0, Math.ceil(t.speedUntil - this.gs.time)),
        rapidLeft: Math.max(0, Math.ceil(t.rapidUntil - this.gs.time)),
        team: t.team, score: t.score, deaths: t.deaths,
        isSelf: t.id === this.selfId, bot: t.bot,
      });
    }
    for (const b of this.gs.bullets) {
      rs.bullets.push({ id: b.id, x: b.x, z: b.z, dir: b.dir });
    }
    for (const p of this.gs.pickups) {
      rs.pickups.push({ id: p.id, type: p.type, x: p.x, z: p.z });
    }
    return rs;
  }
}

export { snapshot };