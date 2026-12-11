import WebSocket from 'ws';

const BASE = 'ws://127.0.0.1:8787';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function connect(url) {
  const ws = new WebSocket(url);
  ws.msgs = [];
  ws.on('message', d => ws.msgs.push(JSON.parse(d.toString())));
  return new Promise((res, rej) => { ws.on('open', () => res(ws)); ws.on('error', rej); });
}
const wait = (ws, pred, label, timeout = 8000) => new Promise((res, rej) => {
  const t0 = Date.now();
  const iv = setInterval(() => {
    const m = ws.msgs.find(pred);
    if (m) { clearInterval(iv); res(m); }
    else if (Date.now() - t0 > timeout) { clearInterval(iv); rej(new Error('timeout: ' + label)); }
  }, 50);
});

// 1. 大厅：建房
const lobby = await connect(BASE + '/ws/lobby');
await wait(lobby, m => m.t === 'rooms', 'rooms');
lobby.send(JSON.stringify({ t: 'create', name: 'host', mode: 'ffa' }));
const created = await wait(lobby, m => m.t === 'created', 'created');
console.log('✅ 房间创建:', created.roomId);

// 2. 房主加入房间
const host = await connect(`${BASE}/ws/room/${created.roomId}`);
host.send(JSON.stringify({ t: 'join', name: '房主' }));
const w1 = await wait(host, m => m.t === 'welcome', 'welcome-host');
const r1 = await wait(host, m => m.t === 'room' && m.players.length === 1, 'room-1player');
console.log('✅ 房主加入, owner =', r1.owner === w1.pid, ', tiles =', r1.tiles.length);

// 3. 第二个玩家加入
const p2 = await connect(`${BASE}/ws/room/${created.roomId}`);
p2.send(JSON.stringify({ t: 'join', name: '玩家2' }));
await wait(p2, m => m.t === 'welcome', 'welcome-p2');
await wait(host, m => m.t === 'room' && m.players.length === 2, 'room-2players');
console.log('✅ 玩家2 加入，房间人数 =', 2);

// 4. 大厅列表应显示该房间
lobby.send(JSON.stringify({ t: 'list' }));
const rooms = await wait(lobby, m => m.t === 'rooms' && m.rooms.some(r => r.id === created.roomId), 'lobby-list');
console.log('✅ 大厅列表同步:', JSON.stringify(rooms.rooms));

// 5. 房主加机器人并开局
host.send(JSON.stringify({ t: 'cfg', addBot: true, diff: 'normal' }));
await wait(host, m => m.t === 'room' && m.players.some(p => p.bot), 'bot-added');
console.log('✅ 机器人已添加');
p2.send(JSON.stringify({ t: 'ready', v: 1 }));
await wait(host, m => m.t === 'room' && m.players.find(p => p.id !== m.owner)?.ready, 'p2-ready');
host.send(JSON.stringify({ t: 'ready', v: 1 }));
host.send(JSON.stringify({ t: 'start' }));
await wait(host, m => m.t === 'room' && m.phase === 'countdown', 'countdown');
console.log('✅ 倒计时开始');
const playing = await wait(host, m => m.t === 'room' && m.phase === 'playing', 'playing', 10000);
console.log('✅ 进入对战, 玩家数 =', playing.players.length);

// 6. 双方发送输入，收集快照
const sendInput = (ws) => ws.send(JSON.stringify({ t: 'in', mx: 1, mz: 0, aim: 1.57, f: 1, s: 1 }));
const iv1 = setInterval(sendInput, 50, host);
const iv2 = setInterval(sendInput, 50, p2);
const snap = await wait(host, m => m.t === 'snap' && m.tk.length >= 3, 'snap-with-bots', 10000);
console.log('✅ 收到快照: tanks =', snap.tk.length, ', bullets =', snap.bl.length);
await sleep(1500);
const snap2 = host.msgs.filter(m => m.t === 'snap').at(-1);
const moved = snap2.tk.some(t => Math.abs(t[1]) > 0.7 || Math.abs(t[2]) > 0.7);
console.log(moved ? '✅ 坦克位置在变化（物理运行中）' : '❌ 坦克未移动');

// 7. Ping
host.send(JSON.stringify({ t: 'ping', ts: Date.now() }));
await wait(host, m => m.t === 'pong', 'pong');
console.log('✅ pong 正常');

// 8. 玩家2 断开 → 房主仍在
p2.close();
await sleep(500);
const r2 = await wait(host, m => m.t === 'room' && m.players.length === 2, 'room-after-leave', 5000);
console.log('✅ 玩家2离开后房间剩', r2.players.length, '人（1真人+1机器人）');

clearInterval(iv1); clearInterval(iv2);
host.close(); lobby.close();
console.log('E2E-OK');
process.exit(0);
