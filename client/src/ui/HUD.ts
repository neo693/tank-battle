// 游戏内 HUD：血条、战绩榜、Ping、倒计时、结算弹窗（Tailwind 风格）
import type { PlayerInfo, RoomPhase, RoomCfg } from '../../../shared/protocol';
import type { RenderState } from '../core/types';

const GLASS = 'rounded-2xl border border-white/10 bg-slate-950/60 backdrop-blur-md';

export class HUD {
  private root: HTMLDivElement;
  private hpFill: HTMLDivElement;
  private scoreBar: HTMLDivElement;
  private pingEl: HTMLDivElement;
  private phaseEl: HTMLDivElement;
  private countEl: HTMLDivElement;
  private endPanel: HTMLDivElement;
  onRestart: (() => void) | null = null;
  onLeave: (() => void) | null = null;

  constructor(container: HTMLElement) {
    this.root = mk('div');
    this.root.className = 'pointer-events-none fixed inset-0 z-10 hidden';
    container.appendChild(this.root);

    // 顶部：模式徽章 + 比分榜
    const top = mk('div');
    top.className = 'absolute top-3 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1.5';
    this.phaseEl = mk('div');
    this.phaseEl.className = `${GLASS} px-3 py-1 text-[11px] font-semibold tracking-wider text-slate-300`;
    this.scoreBar = mk('div');
    this.scoreBar.className = `${GLASS} flex items-center gap-2.5 px-4 py-1.5 text-sm font-bold`;
    top.appendChild(this.phaseEl);
    top.appendChild(this.scoreBar);
    this.root.appendChild(top);

    // 左下：血条
    const hpWrap = mk('div');
    hpWrap.className = 'absolute bottom-4 left-4 flex items-center gap-2';
    const hpIcon = mk('div');
    hpIcon.className = 'text-lg drop-shadow';
    hpIcon.textContent = '❤️';
    const hpTrack = mk('div');
    hpTrack.className = 'h-3.5 w-40 overflow-hidden rounded-full border border-white/15 bg-black/50 backdrop-blur-sm';
    this.hpFill = mk('div');
    this.hpFill.className = 'h-full w-full rounded-full bg-gradient-to-r from-emerald-500 to-lime-400 transition-all duration-150';
    hpTrack.appendChild(this.hpFill);
    hpWrap.appendChild(hpIcon);
    hpWrap.appendChild(hpTrack);
    this.root.appendChild(hpWrap);

    // 右上：Ping
    this.pingEl = mk('div');
    this.pingEl.className = `${GLASS} absolute top-3 right-3 px-2.5 py-1 text-[11px] text-slate-400`;
    this.root.appendChild(this.pingEl);

    // 中央倒计时
    this.countEl = mk('div');
    this.countEl.className =
      'absolute top-[38%] left-1/2 hidden -translate-x-1/2 -translate-y-1/2 text-8xl font-black text-white drop-shadow-[0_4px_20px_rgba(0,0,0,0.8)]';
    this.root.appendChild(this.countEl);

    // 结算面板
    this.endPanel = mk('div');
    this.endPanel.className = `ui-block pointer-events-auto absolute top-1/2 left-1/2 hidden w-[min(340px,90vw)] -translate-x-1/2 -translate-y-1/2 rounded-3xl border border-white/10 bg-slate-900/90 p-6 shadow-2xl shadow-black/70 backdrop-blur-xl`;
    this.root.appendChild(this.endPanel);
  }

  show(v: boolean) {
    this.root.classList.toggle('hidden', !v);
    if (!v) this.endPanel.classList.add('hidden');
  }

  update(
    rs: RenderState | null,
    players: PlayerInfo[],
    phase: RoomPhase,
    cfg: RoomCfg,
    countdown: number,
    ping: number,
    online: boolean
  ) {
    this.phaseEl.textContent = cfg.mode === 'team' ? '🛡️ 团队对抗' : '⚔️ 自由混战';

    const sorted = [...players].sort((p, q) => q.score - p.score).slice(0, 4);
    this.scoreBar.innerHTML = sorted
      .map((p, i) => {
        const color = p.team === 0 ? 'text-sky-400' : 'text-rose-400';
        const name = p.name.length > 6 ? p.name.slice(0, 6) : p.name;
        const medal = i === 0 ? '👑' : '';
        return `<span class="${color}">${medal}${name} <span class="text-white">${p.score}</span></span>`;
      })
      .join('<span class="text-slate-600">·</span>');

    const self = rs?.tanks.find((t) => t.isSelf);
    if (self) {
      this.hpFill.style.width = `${Math.max(0, self.hp)}%`;
      this.hpFill.className =
        'h-full rounded-full transition-all duration-150 bg-gradient-to-r ' +
        (self.hp > 60
          ? 'from-emerald-500 to-lime-400'
          : self.hp > 30
            ? 'from-amber-500 to-yellow-400'
            : 'from-rose-600 to-red-400');
    }

    this.pingEl.textContent = online ? `Ping ${ping}ms` : '🖥️ 本地模式';
    this.pingEl.classList.toggle('text-emerald-400/80', online && ping < 80);
    this.pingEl.classList.toggle('text-rose-400/90', online && ping >= 150);

    if (phase === 'countdown' && countdown > 0) {
      this.countEl.classList.remove('hidden');
      this.countEl.textContent = String(countdown);
    } else {
      this.countEl.classList.add('hidden');
    }

    if (phase === 'ended' && this.endPanel.classList.contains('hidden')) {
      this.renderEnd(rs, players, cfg);
    }
  }

  private renderEnd(rs: RenderState | null, players: PlayerInfo[], cfg: RoomCfg) {
    const sorted = [...players].sort((p, q) => q.score - p.score);
    let title = '对局结束';
    if (cfg.mode === 'team') {
      const s = [0, 0];
      for (const p of players) s[p.team] += p.score;
      title = s[0] === s[1] ? '🤝 平局！' : s[0] > s[1] ? '🔵 蓝队获胜！' : '🔴 红队获胜！';
    } else {
      title = `🏆 冠军：${sorted[0]?.name ?? '-'}`;
    }
    const rows = sorted
      .map((p, i) => {
        const d = rs?.tanks.find((t) => t.id === p.id);
        const medal = ['🥇', '🥈', '🥉'][i] ?? `${i + 1}.`;
        return `<div class="flex items-center justify-between py-1.5 text-sm ${i === 0 ? 'font-bold text-amber-300' : 'text-slate-300'}">
          <span>${medal} ${p.name}${p.bot ? ' 🤖' : ''}</span>
          <span class="text-slate-400">${p.score} 杀 / ${d?.deaths ?? p.deaths} 死</span>
        </div>`;
      })
      .join('');
    this.endPanel.innerHTML = `
      <div class="mb-4 text-center text-xl font-black text-white">${title}</div>
      <div class="mb-5 divide-y divide-white/5 rounded-xl bg-white/5 px-4 py-2">${rows}</div>
      <div class="flex gap-2.5">
        <button id="hud-restart" class="flex-1 rounded-xl bg-gradient-to-r from-indigo-500 to-violet-500 px-4 py-2.5 text-sm font-bold text-white transition hover:from-indigo-400 hover:to-violet-400 active:scale-95">再来一局</button>
        <button id="hud-leave" class="flex-1 rounded-xl border border-white/10 bg-white/10 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-white/20 active:scale-95">返回主菜单</button>
      </div>`;
    this.endPanel.classList.remove('hidden');
    this.endPanel.querySelector('#hud-restart')!.addEventListener('click', () => this.onRestart?.());
    this.endPanel.querySelector('#hud-leave')!.addEventListener('click', () => this.onLeave?.());
  }
}

function mk(tag: string): HTMLDivElement {
  return document.createElement(tag) as HTMLDivElement;
}