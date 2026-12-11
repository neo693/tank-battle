// 无头 Chrome + CDP 泄漏实测：开一局 5 bot 单机，每 5s 采样一次资源
import { spawn } from 'node:child_process';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9333;
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`,
  '--user-data-dir=/tmp/tb-chrome-prof', '--no-first-run',
  '--window-size=1280,800', 'http://localhost:8787/',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getTarget() {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page' && t.url.includes('localhost:8787'));
      if (page) return page;
    } catch {}
    await sleep(500);
  }
  throw new Error('chrome target not found');
}

const page = await getTarget();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));

let seq = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
};
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const id = ++seq;
    pending.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });

const evalJs = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
  return r.result?.result?.value;
};

await send('Runtime.enable');
await sleep(2500); // 等 three.js 场景初始化

await evalJs('window.__tbStart && window.__tbStart()');
console.log('已自动开始单机对局，采样 N 次 / 每 5 秒：');
console.log('t(s)  heapMB  geos  tex  progs  calls  bullets  views');

const samples = [];
for (let i = 0; i < +(process.argv[2] ?? 12); i++) {
  const s = await evalJs('JSON.stringify(window.__tbStats ? window.__tbStats() : null)');
  if (!s) { console.log('probe missing'); break; }
  const o = JSON.parse(s);
  samples.push({ t: i * 5, ...o });
  console.log(
    String(i * 5).padStart(4),
    String(o.heapMB).padStart(7),
    String(o.geometries).padStart(5),
    String(o.textures).padStart(4),
    String(o.programs).padStart(5),
    String(o.drawCalls).padStart(6),
    String(o.knownBullets).padStart(8),
    String(o.tankViews).padStart(6)
  );
  await sleep(5000);
}

const first = samples[0], last = samples[samples.length - 1];
console.log('\n增量: heap', (last.heapMB - first.heapMB).toFixed(1), 'MB | geometries', last.geometries - first.geometries,
  '| textures', last.textures - first.textures, '| programs', last.programs - first.programs);

ws.close();
chrome.kill();
process.exit(0);