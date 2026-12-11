// 共享模拟层冒烟测试：跑 60 秒 4 机器人混战，验证移动/炮弹/拆墙/击杀/道具
import {
  createGame, addBot, stepGame, snapshot,
} from '../shared/simulation';
import { EMPTY_INPUT } from '../shared/protocol';

const gs = createGame({ mode: 'ffa', scoreLimit: 15 });
for (let i = 0; i < 4; i++) addBot(gs, 'bot' + i, 'B' + i, i % 2, ['easy', 'normal', 'hard', 'normal'][i] as any);

const inputs = new Map();
let wallsBroken = 0;
let kills = 0;
let bulletsSeen = 0;
const dt = 0.05;
for (let t = 0; t < 1200; t++) {
  const ev = stepGame(gs, dt, inputs);
  bulletsSeen = Math.max(bulletsSeen, gs.bullets.length);
  for (const e of ev) {
    if (e[0] === 'w') wallsBroken++;
    if (e[0] === 'k') kills++;
  }
  if (t % 40 === 0) {
    const snap = snapshot(gs, ev);
    JSON.parse(JSON.stringify(snap)); // 快照必须可序列化
    // 校验坐标合法
    for (const tk of snap.tk) {
      if (typeof tk[1] !== 'number' || Number.isNaN(tk[1])) throw new Error('NaN position');
      if (Math.abs(tk[1]) > 21 || Math.abs(tk[2]) > 21) throw new Error('out of bounds: ' + tk);
    }
  }
}
const scores = [...gs.tanks.values()].map((t) => `${t.name}:${t.score}/${t.deaths}杀/死`);
console.log('tanks:', scores.join(' '));
console.log('wallsBroken:', wallsBroken, 'kills:', kills, 'maxBullets:', bulletsSeen);
console.log('pickups alive:', gs.pickups.length);
if (kills === 0) throw new Error('60秒内无击杀，AI 可能有问题');
if (wallsBroken === 0) console.warn('警告：无拆墙发生');
console.log('SMOKE-OK');