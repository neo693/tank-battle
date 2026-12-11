// 游戏内 HUD：血条、战绩榜、Ping、倒计时、结算弹窗
import type { PlayerInfo, RoomPhase, RoomCfg } from '../../../shared/protocol';
import type { RenderState } from '../core/types';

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
    Object.assign(this.root.style, {
      position: 'fixed', inset: '0', pointerEvents: 'none', zIndex: '10',
      display: 'none',
    });
    container.appendChild(this.root);

    // 顶部：模式/阶段 + 比分榜
    const top = mk('div');
    Object.assign(top.style, {
      position: 'absolute', top: '8px', left: '50%', transform: 'translateX(-50%)',
      textAlign: 'center',
    });
    this.phaseEl = mk('div');
    Object.assign(this.phaseEl.style, { fontSize: '13px', opacity: '0.85' });
    this.scoreBar = mk('div');
    Object.assign(this.scoreBar.style, {
      display: 'flex', gap: '10px', justifyContent: 'center', marginTop: '4px',
      fontSize: '14px', fontWeight: '600',
    });
    top.appendChild(this.phaseEl);
    top.appendChild(this.scoreBar);
    this.root.appendChild(top);

    // 左下：血条
    const hpWrap = mk('div');
    Object.assign(hpWrap.style, {
      position: 'absolute', left: '12px', bottom: '12px', width: '160px',
      height: '14px', background: 'rgba(0,0,0,0.5)', borderRadius: '7px',
      overflow: 'hidden',
    });
    this.hpFill = mk('div');
    Object.assign(this.hpFill.style, {
      width: '100%', height: '100%', background: '#5cb85c',
      transition: 'width 0.15s, background 0.3s',
    });
    hpWrap.appendChild(this.hpFill);
    this.root.appendChild(hpWrap);

    // 右上：Ping
    this.pingEl = mk('div');
    Object.assign(this.pingEl.style, {
      position: 'absolute', right: '12px', top: '10px',
      fontSize: '12px', opacity: '0.7',
    });
    this.root.appendChild(this.pingEl);

    // 中央倒计时
    this.countEl = mk('div');
    Object.assign(this.countEl.style, {
      position: 'absolute', left: '50%', top: '38%', transform: 'translate(-50%,-50%)',
      fontSize: '72px', fontWeight: '800', textShadow: '0 4px 12px rgba(0,0,0,0.6)',
      display: 'none',
    });
    this.root.appendChild(this.countEl);

    // 结算面板
    this.endPanel = mk('div');
    this.endPanel.className = 'ui-block';
    Object.assign(this.endPanel.style, {
      position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%,-50%)',
      background: 'rgba(15,20,32,0.95)', borderRadius: '14px', padding: '20px 28px',
      minWidth: '280px', pointerEvents: 'auto', display: 'none',
      boxShadow: '0 8px 40px rgba(0,0,0,0.6)',
    });
    this.root.appendChild(this.endPanel);
  }

  show(v: boolean) {
    this.root.style.display = v ? 'block' : 'none';
    if (!v) this.endPanel.style.display = 'none';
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
    this.phaseEl.textContent =
      cfg.mode === 'team' ? '团队对抗' : '自由混战';

    // 比分榜（前 4）
    const sorted = [...players].sort((p, q) => q.score - p.score).slice(0, 4);
    this.scoreBar.innerHTML = sorted
      .map((p) => {
        const color = p.team === 0 ? '#4a90d9' : '#d9534a';
        const name = p.name.length > 6 ? p.name.slice(0, 6) : p.name;
        return `<span style="color:${color}">${name} ${p.score}</span>`;
      })
      .join('<span style="opacity:0.4">|</span>');

    const self = rs?.tanks.find((t) => t.isSelf);
    if (self) {
      this.hpFill.style.width = `${Math.max(0, self.hp)}%`;
      this.hpFill.style.background =
        self.hp > 60 ? '#5cb85c' : self.hp > 30 ? '#f0ad4e' : '#d9534a';
    }

    this.pingEl.textContent = online ? `Ping ${ping}ms` : '本地模式';

    // 倒计时
    if (phase === 'countdown' && countdown > 0) {
      this.countEl.style.display = 'block';
      this.countEl.textContent = String(countdown);
    } else {
      this.countEl.style.display = 'none';
    }

    // 结算
    if (phase === 'ended') {
      if (this.endPanel.style.display === 'none') {
        this.renderEnd(rs, players, cfg);
      }
    }
  }

  private renderEnd(rs: RenderState | null, players: PlayerInfo[], cfg: RoomCfg) {
    const sorted = [...players].sort((p, q) => q.score - p.score);
    const self = rs?.tanks.find((t) => t.isSelf) ?? sorted.find((p) => p.id === sorted[0]?.id);
    let title = '对局结束';
    if (cfg.mode === 'team') {
      const s = [0, 0];
      for (const p of players) s[p.team] += p.score;
      title = s[0] === s[1] ? '平局！' : s[0] > s[1] ? '蓝队获胜！' : '红队获胜！';
    } else {
      title = `冠军：${sorted[0]?.name ?? '-'}`;
    }
    const rows = sorted
      .map((p, i) => {
        const d = rs?.tanks.find((t) => t.id === p.id);
        return `<div style="display:flex;justify-content:space-between;gap:16px;padding:3px 0">
          <span>${i + 1}. ${p.name}${p.bot ? ' 🤖' : ''}</span>
          <span>${p.score} 杀 / ${d?.deaths ?? p.deaths} 死</span></div>`;
      })
      .join('');
    this.endPanel.innerHTML = `
      <div style="font-size:20px;font-weight:700;margin-bottom:10px;text-align:center">${title}</div>
      <div style="font-size:14px;margin-bottom:14px">${rows}</div>
      <div style="display:flex;gap:10px">
        <button id="hud-restart" style="flex:1">再来一局</button>
        <button id="hud-leave" style="flex:1">返回主菜单</button>
      </div>`;
    this.endPanel.style.display = 'block';
    this.endPanel.querySelector('#hud-restart')!.addEventListener('click', () => this.onRestart?.());
    this.endPanel.querySelector('#hud-leave')!.addEventListener('click', () => this.onLeave?.());
    void self;
  }
}

function mk(tag: string): HTMLDivElement {
  return document.createElement(tag) as HTMLDivElement;
}