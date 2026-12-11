import WebSocket from 'ws';
const BASE = 'ws://127.0.0.1:8787';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const connect = (url) => new Promise((res, rej) => { const ws = new WebSocket(url); ws.msgs=[]; ws.on('message',d=>ws.msgs.push(JSON.parse(d))); ws.on('open',()=>res(ws)); ws.on('error',rej); });
const wait = (ws, pred, label, t=8000) => new Promise((res, rej) => { const t0=Date.now(); const iv=setInterval(()=>{const m=[...ws.msgs].reverse().find(pred); if(m){clearInterval(iv);res(m);} else if(Date.now()-t0>t){clearInterval(iv);rej(new Error(label));}},50); });

const lobby = await connect(BASE + '/ws/lobby');
await wait(lobby, m => m.t === 'rooms', 'rooms');
lobby.send(JSON.stringify({ t: 'create', name: 'h', mode: 'team' }));
const { roomId } = await wait(lobby, m => m.t === 'created', 'created');
const host = await connect(`${BASE}/ws/room/${roomId}`);
host.send(JSON.stringify({ t: 'join', name: '房主' }));
await wait(host, m => m.t === 'welcome', 'welcome');
await sleep(1000); // 等 RoomDO → Lobby 上报
lobby.send(JSON.stringify({ t: 'list' }));
const rooms = await wait(lobby, m => m.t === 'rooms' && m.rooms.some(r => r.id === roomId), 'list');
const entry = rooms.rooms.find(r => r.id === roomId);
console.log('房间条目:', JSON.stringify(entry));
console.log(entry.n === 1 ? '✅ 人数上报正常' : '❌ 人数上报异常');
host.close();
process.exit(0);
