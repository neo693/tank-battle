// React UI 层：主菜单 / 等待室 / 游戏 HUD（shadcn/ui 组件）
import { useEffect, useRef, useSyncExternalStore, useState } from 'react';
import {
  Joystick, Plus, LogIn, Copy, Check, Crown, Bot, LogOut,
  Swords, Shield, Play, RotateCcw, Heart, Wifi, RefreshCw, CircleHelp, Maximize, Minimize,
  Zap, Flame, Eye, Crosshair,
} from 'lucide-react';

import { store, minimapData, type AppState } from './store';
import { useLang, setLang, type Lang } from './i18n';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';
import { Label } from './components/ui/label';
import { Badge } from './components/ui/badge';
import { Separator } from './components/ui/separator';
import { Progress } from './components/ui/progress';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from './components/ui/select';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from './components/ui/dialog';
import { isFullscreen, toggleFullscreen } from './fullscreen';
import type { DiffKey, ViewMode } from '../../../shared/protocol';

function useAppState(): AppState {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

export function App() {
  const s = useAppState();
  return (
    <div id="ui-shell" className="pointer-events-none fixed inset-0 z-30">
      {s.screen === 'menu' && <MenuScreen s={s} />}
      {s.screen === 'waiting' && <WaitingScreen s={s} />}
      {s.screen === 'game' && (
        <>
          <GameHud s={s} />
          <KillFeed s={s} />
        </>
      )}
    </div>
  );
}

// ================= 帮助 =================

const IS_TOUCH = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
// iPhone Safari 不支持 Fullscreen API，按钮无意义直接隐藏（iPad 支持则保留）
const FS_SUPPORTED = !!(
  document.documentElement.requestFullscreen ||
  (document.documentElement as unknown as { webkitRequestFullscreen?: unknown }).webkitRequestFullscreen
);

/** 语言切换按钮：中 / EN */
function LangToggle() {
  const lang = useLang();
  return (
    <div
      role="group"
      aria-label="Language"
      className="ui-block pointer-events-auto inline-flex items-center rounded-full border border-white/15 bg-background/70 p-0.5 text-xs font-semibold shadow-lg shadow-black/30 backdrop-blur-md"
    >
      {(['zh', 'en'] as Lang[]).map((code) => (
        <button
          key={code}
          type="button"
          onClick={() => setLang(code)}
          className={`cursor-pointer rounded-full px-2.5 py-1 transition-colors ${
            lang === code
              ? 'bg-white text-slate-950'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          {code === 'zh' ? '中文' : 'EN'}
        </button>
      ))}
    </div>
  );
}

/** 右下角/菜单悬浮的“?”按钮，点开规则弹窗 */
function HelpButton({ className }: { className?: string }) {
  const lang = useLang();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        aria-label={lang === 'en' ? 'Help' : '帮助'}
        onClick={() => setOpen(true)}
        className={`ui-block pointer-events-auto cursor-pointer rounded-full border border-white/15 bg-background/70 p-2 text-muted-foreground shadow-lg shadow-black/30 backdrop-blur-md transition-colors hover:bg-accent hover:text-foreground ${className ?? ''}`}
      >
        <CircleHelp className="size-5" />
      </button>
      <HelpDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

/** 全屏切换按钮：仅触屏显示，监听 fullscreenchange 同步图标 */
function FullscreenButton() {
  const lang = useLang();
  const [, force] = useState(0);
  useEffect(() => {
    const sync = () => force((n) => n + 1);
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync);
    };
  }, []);
  const fs = isFullscreen();
  return (
    <button
      aria-label={fs ? (lang === 'en' ? 'Exit Fullscreen' : '退出全屏') : (lang === 'en' ? 'Fullscreen' : '全屏')}
      onClick={() => void toggleFullscreen()}
      className="ui-block pointer-events-auto cursor-pointer rounded-full border border-white/15 bg-background/70 p-2 text-muted-foreground shadow-lg shadow-black/30 backdrop-blur-md transition-colors hover:bg-accent hover:text-foreground"
    >
      {fs ? <Minimize className="size-5" /> : <Maximize className="size-5" />}
    </button>
  );
}

/** 游戏规则弹窗：操作 / 战斗规则 / 道具 / 地形 */
function HelpDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const lang = useLang();
  const en = lang === 'en';
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="ui-block max-h-[86vh] overflow-y-auto sm:max-w-md short:max-h-[92vh] short:p-4">
        <DialogHeader>
          <DialogTitle>{en ? '📖 How to Play' : '📖 怎么玩'}</DialogTitle>
          <DialogDescription className="sr-only">
            {en ? 'Controls, combat rules, power-ups, and terrain' : '操作、战斗规则与道具说明'}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          <section>
            <h3 className="mb-1.5 font-semibold text-foreground">{en ? '🎮 Controls' : '🎮 操作'}</h3>
            {IS_TOUCH ? (
              en ? (
                <ul className="space-y-1 text-muted-foreground">
                  <li>Drag left half → Move</li>
                  <li>Drag right half → Aim (drag left/right to turn camera in 3D view)</li>
                  <li>Push right stick <span className="text-foreground">to the edge for rapid fire</span>, or release midway for a <span className="text-foreground">single shot</span></li>
                  <li>Landscape mode recommended</li>
                </ul>
              ) : (
                <ul className="space-y-1 text-muted-foreground">
                  <li>左半屏拖动 → 移动</li>
                  <li>右半屏拖动 → 瞄准（第三人称下左右拖动转视角）</li>
                  <li>右摇杆<span className="text-foreground">推到最边缘连射</span>，推一部分松手也能<span className="text-foreground">发射单炮</span></li>
                  <li>建议横屏游玩</li>
                </ul>
              )
            ) : (
              en ? (
                <ul className="space-y-1 text-muted-foreground">
                  <li><span className="text-foreground">WASD / Arrow Keys</span> to move</li>
                  <li>Top-down: <span className="text-foreground">Mouse</span> to aim, <span className="text-foreground">Left Click / Space</span> to fire</li>
                  <li>3D Third-Person: <span className="text-foreground">Click screen to lock mouse</span> (<span className="text-foreground">Q / E</span> also turns, <span className="text-foreground">ESC</span> to unlock)</li>
                </ul>
              ) : (
                <ul className="space-y-1 text-muted-foreground">
                  <li><span className="text-foreground">WASD / 方向键</span> 移动</li>
                  <li>俯视视角：<span className="text-foreground">鼠标</span> 瞄准，<span className="text-foreground">左键 / 空格</span> 开火</li>
                  <li>第三人称：<span className="text-foreground">点击画面锁定鼠标</span>转视角（<span className="text-foreground">Q / E</span> 也可转向，<span className="text-foreground">ESC</span> 释放）</li>
                </ul>
              )
            )}
          </section>
          <section>
            <h3 className="mb-1.5 font-semibold text-foreground">{en ? '⚔️ Combat Rules' : '⚔️ 战斗规则'}</h3>
            {en ? (
              <ul className="space-y-1 text-muted-foreground">
                <li>100 HP, 34 damage per shell — <span className="text-foreground">3 hits destroy</span> a tank</li>
                <li><span className="text-foreground">+1 point</span> per kill; first to 15 wins (5-min limit online)</li>
                <li>Respawn in 3 seconds with brief spawn invulnerability</li>
                <li>FFA: every tank for itself; Team: Red vs Blue <span className="text-foreground">total team score</span>, no friendly fire</li>
              </ul>
            ) : (
              <ul className="space-y-1 text-muted-foreground">
                <li>血量 100，一炮 34 伤害 —— <span className="text-foreground">三炮击毁</span>一辆坦克</li>
                <li>击毁对手 <span className="text-foreground">+1 分</span>，率先达到 15 分获胜（联机限时 5 分钟，到时按分结算）</li>
                <li>被击毁后 3 秒重生，附带短暂无敌保护</li>
                <li>混战：人人自危各自上分；团队：红蓝两队<span className="text-foreground">比团队总分</span>，队友不会掉血也不会掉分</li>
              </ul>
            )}
          </section>
          <section>
            <h3 className="mb-1.5 font-semibold text-foreground">{en ? '🎁 Power-Ups' : '🎁 道具'}</h3>
            {en ? (
              <ul className="space-y-1 text-muted-foreground">
                <li><span className="text-emerald-400">●</span> Repair: restores 50 HP</li>
                <li><span className="text-sky-400">●</span> Shield: 5s invulnerability</li>
                <li><span className="text-amber-300">●</span> Speed: ×1.5 move speed for 6s</li>
                <li><span className="text-pink-400">●</span> Rapid Fire: ×2 fire rate for 6s</li>
                <li>Spawns every 10s, up to 3 on the arena at once</li>
              </ul>
            ) : (
              <ul className="space-y-1 text-muted-foreground">
                <li><span className="text-emerald-400">●</span> 维修：回复 50 血量</li>
                <li><span className="text-sky-400">●</span> 护盾：5 秒无敌</li>
                <li><span className="text-amber-300">●</span> 加速：移速 ×1.5，持续 6 秒</li>
                <li><span className="text-pink-400">●</span> 连发：射速 ×2，持续 6 秒</li>
                <li>每 10 秒刷新一个，场上最多同时存在 3 个</li>
              </ul>
            )}
          </section>
          <section>
            <h3 className="mb-1.5 font-semibold text-foreground">{en ? '🗺️ Terrain' : '🗺️ 地形'}</h3>
            {en ? (
              <ul className="space-y-1 text-muted-foreground">
                <li>🧱 Brick: destructible—blast through to open paths or break cover</li>
                <li>⬜ Steel: indestructible solid cover</li>
                <li>💧 Water: impassable for tanks, but shells fly over</li>
                <li>🌿 Grass: completely invisible while stationary; moving or firing reveals you</li>
              </ul>
            ) : (
              <ul className="space-y-1 text-muted-foreground">
                <li>🧱 砖墙：可被击碎，用来开路或拆掩体</li>
                <li>⬜ 钢板：打不烂，可靠它挡子弹</li>
                <li>💧 水域：坦克过不去，但炮弹能飞越</li>
                <li>🌿 草丛：静止时完全隐身，移动或开火会暴露行踪</li>
              </ul>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ================= 主菜单 =================

function MenuScreen({ s }: { s: AppState }) {
  const lang = useLang();
  const en = lang === 'en';
  const [name, setName] = useState(s.name);
  const [diff, setDiff] = useState<DiffKey>('normal');
  const [bots, setBots] = useState('5');
  const [view, setView] = useState<ViewMode>(() =>
    localStorage.getItem('tb-view') === 'tps' ? 'tps' : 'topdown'
  );
  const [code, setCode] = useState('');

  const saveName = () => store.setName(name.trim() || (en ? 'Player' : '玩家'));
  const updateView = (v: ViewMode) => {
    setView(v);
    localStorage.setItem('tb-view', v);
  };

  return (
    <div className="ui-block pointer-events-auto absolute inset-0 flex items-center justify-center overflow-y-auto bg-[#161a3b] bg-gradient-to-br from-background via-[#101830] to-indigo-950/90 p-4 short:p-2">
      <div className="absolute top-[max(0.75rem,env(safe-area-inset-top))] right-[max(0.75rem,env(safe-area-inset-right))] z-10 flex items-center gap-2 short:top-2 short:right-2">
        <LangToggle />
        <HelpButton />
      </div>
      <div className="my-auto w-[min(430px,94vw)] rounded-2xl border bg-card/80 p-7 shadow-2xl shadow-black/60 backdrop-blur-xl short:w-[min(760px,97vw)] short:p-4 short:grid short:grid-cols-2 short:gap-5 short:items-start">
        {/* 左列：标题 + 本地对战 */}
        <div>
        <div className="mb-6 text-center short:mb-3">
          <Joystick className="mx-auto mb-2 size-10 text-primary short:hidden" />
          <h1 className="bg-gradient-to-r from-amber-300 via-orange-400 to-rose-400 bg-clip-text text-3xl font-black tracking-wide text-transparent short:text-2xl">
            {en ? '3D Tank Battle' : '3D 坦克大战'}
          </h1>
          <p className="mt-2 text-xs text-muted-foreground short:mt-1">
            {en ? 'Cross-Platform Web · FFA / Team · Instant Play' : 'Web 跨端联机 · 大乱斗 / 团队对抗 · 即开即玩'}
          </p>
        </div>

        <div className="mb-4 space-y-1.5 short:mb-2.5">
          <Label htmlFor="name" className="text-xs text-muted-foreground">{en ? 'Nickname' : '昵称'}</Label>
          <Input
            id="name" value={name} maxLength={12} placeholder={en ? 'Enter your nickname' : '输入你的昵称'}
            onChange={(e) => setName(e.target.value)} onBlur={saveName}
          />
        </div>

        <div className="mb-3 grid grid-cols-3 gap-2 short:mb-2">
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">{en ? 'Camera' : '视角'}</Label>
            <Select value={view} onValueChange={(v) => updateView(v as ViewMode)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="topdown">{en ? '🗺️ Top-Down' : '🗺️ 俯视'}</SelectItem>
                <SelectItem value="tps">{en ? '🎯 3D Chase' : '🎯 3D 追尾'}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">{en ? 'Bot AI' : '机器人难度'}</Label>
            <Select value={diff} onValueChange={(v) => setDiff(v as DiffKey)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="easy">{en ? '😌 Easy' : '😌 简单'}</SelectItem>
                <SelectItem value="normal">{en ? '🙂 Normal' : '🙂 普通'}</SelectItem>
                <SelectItem value="hard">{en ? '😈 Hard' : '😈 困难'}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">{en ? 'Bots' : '数量'}</Label>
            <Select value={bots} onValueChange={setBots}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="1">{en ? '1 Bot' : '1 个'}</SelectItem>
                <SelectItem value="2">{en ? '2 Bots' : '2 个'}</SelectItem>
                <SelectItem value="3">{en ? '3 Bots' : '3 个'}</SelectItem>
                <SelectItem value="5">{en ? '5 Bots' : '5 个'}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <Button
          className="mb-6 h-11 w-full text-base short:mb-0 short:h-10"
          onClick={() => { saveName(); store.actions.startLocal({ name, botCount: Number(bots), diff, view }); }}
        >
          <Play className="size-4" /> {en ? 'Solo Practice' : '单人练习'}
          <span className="font-normal opacity-70">{en ? 'vs Bots · Offline' : '打人机 · 离线可玩'}</span>
        </Button>
        </div>

        {/* 右列：联机（竖屏时为分隔线下方，横屏时为第二列） */}
        <div className="short:border-l short:border-white/10 short:pl-5">
        <Separator className="mb-5 short:hidden" />

        <div className="mb-3 flex gap-2.5 short:mb-2">
          <Button variant="secondary" className="flex-1" onClick={() => { saveName(); store.createRoom(); }}>
            <Plus className="size-4" /> {en ? 'Create Room' : '创建房间'}
          </Button>
          <Input
            value={code} maxLength={6} placeholder={en ? 'Code' : '房间码'}
            className="w-28 text-center uppercase tracking-widest"
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            onKeyDown={(e) => { if (e.key === 'Enter') { saveName(); store.joinByCode(code); } }}
          />
          <Button variant="secondary" onClick={() => { saveName(); store.joinByCode(code); }}>
            <LogIn className="size-4" /> {en ? 'Join' : '加入'}
          </Button>
        </div>

        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{en ? 'Public Rooms' : '公开房间'}</span>
          <RefreshCw className="size-3 text-muted-foreground/50" />
        </div>
        <div className="max-h-44 space-y-1.5 overflow-y-auto short:max-h-32 short:space-y-1">
          {s.rooms.length === 0 && (
            <div className="rounded-lg border border-dashed py-5 text-center text-xs text-muted-foreground">
              {en ? 'No public rooms yet — create one!' : '暂无公开房间，创建一个吧'}
            </div>
          )}
          {s.rooms.map((r) => (
            <button
              key={r.id}
              onClick={() => { saveName(); store.joinByCode(r.id); }}
              className="flex w-full cursor-pointer items-center justify-between rounded-lg border border-transparent bg-secondary/50 px-3.5 py-2.5 text-left transition hover:border-primary/50 hover:bg-accent"
            >
              <span className="flex items-center gap-2 text-sm">
                <span className="font-bold tracking-widest text-primary">{r.id}</span>
                <Badge variant="secondary" className={r.mode === 'team' ? 'bg-rose-500/15 text-rose-300' : 'bg-sky-500/15 text-sky-300'}>
                  {r.mode === 'team' ? <Shield className="size-3" /> : <Swords className="size-3" />}
                  {r.mode === 'team' ? (en ? 'Team' : '团队') : (en ? 'FFA' : '混战')}
                </Badge>
                {r.view === 'tps' && (
                  <Badge variant="secondary" className="bg-amber-500/15 text-amber-300">
                    <Crosshair className="size-3" />3D
                  </Badge>
                )}
              </span>
              <span className="text-xs text-muted-foreground">
                {r.n}/6 · {r.phase === 'playing' ? (en ? '⚔️ In Game' : '⚔️ 对战中') : (en ? '⏳ Waiting' : '⏳ 等待中')}
              </span>
            </button>
          ))}
        </div>
        {s.status && <p className="mt-3 text-center text-xs text-amber-300/80 short:mt-1.5">{s.status}</p>}
        </div>
      </div>
    </div>
  );
}

// ================= 等待室 =================

function WaitingScreen({ s }: { s: AppState }) {
  const lang = useLang();
  const en = lang === 'en';
  const [copied, setCopied] = useState(false);
  const [ready, setReady] = useState(false);
  const isOwner = s.selfId === s.owner;

  useEffect(() => { setReady(false); }, [s.roomId]);

  const copyLink = () => {
    navigator.clipboard?.writeText(`${location.origin}/?room=${s.roomId}`).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className="ui-block pointer-events-auto absolute inset-0 flex items-center justify-center overflow-y-auto bg-[#161a3b] bg-gradient-to-br from-background via-[#101830] to-indigo-950/90 p-4 short:p-2">
      <div className="absolute top-[max(0.75rem,env(safe-area-inset-top))] right-[max(0.75rem,env(safe-area-inset-right))] z-10 flex items-center gap-2 short:top-2 short:right-2">
        <LangToggle />
      </div>
      <div className="my-auto w-[min(430px,94vw)] rounded-2xl border bg-card/80 p-7 shadow-2xl shadow-black/60 backdrop-blur-xl short:grid short:w-[min(700px,97vw)] short:grid-cols-[1fr_1.3fr] short:gap-5 short:items-start short:p-4">
        <div className="mb-5 text-center short:mb-0">
          <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{en ? 'Room Code' : '房间码'}</p>
          <p className="mt-1 text-4xl font-black tracking-[0.3em] short:text-3xl short:tracking-[0.2em]">{s.roomId || '-----'}</p>
          <Button variant="outline" size="sm" className="mt-3 rounded-full short:mt-2" onClick={copyLink}>
            {copied ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
            {copied ? (en ? 'Copied' : '已复制') : (en ? 'Copy Invite Link' : '复制邀请链接')}
          </Button>
          <div className="mt-3 flex items-center justify-center gap-1.5 short:mt-2">
            <Badge variant="secondary" className={s.cfg.mode === 'team' ? 'bg-rose-500/15 text-rose-300' : 'bg-sky-500/15 text-sky-300'}>
              {s.cfg.mode === 'team' ? <Shield className="size-3" /> : <Swords className="size-3" />}
              {s.cfg.mode === 'team' ? (en ? 'Team' : '团队') : (en ? 'FFA' : '混战')}
            </Badge>
            <Badge variant="secondary" className={s.cfg.view === 'tps' ? 'bg-amber-500/15 text-amber-300' : 'bg-white/10 text-slate-200'}>
              {s.cfg.view === 'tps' ? <Crosshair className="size-3" /> : <Eye className="size-3" />}
              {s.cfg.view === 'tps' ? (en ? '3D Chase View' : '3D 追尾视角') : (en ? 'Top-Down View' : '全局俯视')}
            </Badge>
          </div>
        </div>

        <div>
        <div className="mb-5 max-h-64 space-y-1.5 overflow-y-auto short:mb-2.5 short:max-h-40 short:space-y-1">
          {s.players.map((p) => (
            <div key={p.id} className="flex items-center justify-between rounded-lg border border-transparent bg-secondary/50 px-3.5 py-2 text-sm short:px-3 short:py-1 short:text-xs">
              <span className="flex items-center gap-2">
                <span className={p.team === 0 ? 'text-sky-400' : 'text-rose-400'}>■</span>
                {p.id === s.owner && <Crown className="size-3.5 text-amber-300" />}
                {p.name}
                {p.bot && (
                  <Badge variant="secondary" className="gap-1">
                    <Bot className="size-3" />{p.diff}
                  </Badge>
                )}
              </span>
              {p.bot ? (
                <Bot className="size-4 text-muted-foreground" />
              ) : p.id === s.selfId ? (
                ready ? (
                  <Badge className="bg-emerald-500/15 text-emerald-300">{en ? 'Ready' : '已准备'}</Badge>
                ) : (
                  <Badge variant="secondary">{en ? 'Not Ready' : '未准备'}</Badge>
                )
              ) : p.ready ? (
                <Badge className="bg-emerald-500/15 text-emerald-300">✅</Badge>
              ) : (
                <Badge variant="secondary">⏳</Badge>
              )}
            </div>
          ))}
        </div>

        {isOwner && s.phase === 'waiting' && (
          <div className="mb-4 flex flex-wrap gap-2 short:mb-2">
            <Button
              variant="secondary" className="flex-1"
              onClick={() => store.actions.cfg({ mode: s.cfg.mode === 'team' ? 'ffa' : 'team' })}
            >
              {s.cfg.mode === 'team' ? <Shield className="size-4" /> : <Swords className="size-4" />}
              {s.cfg.mode === 'team' ? (en ? 'Team' : '团队') : (en ? 'FFA' : '混战')}
            </Button>
            <Button
              variant="secondary" className="flex-1"
              onClick={() => store.actions.cfg({ view: s.cfg.view === 'tps' ? 'topdown' : 'tps' })}
            >
              {s.cfg.view === 'tps' ? <Crosshair className="size-4 text-amber-300" /> : <Eye className="size-4" />}
              {s.cfg.view === 'tps' ? (en ? '3D Chase' : '3D 追尾') : (en ? 'Top-Down' : '俯视')}
            </Button>
            <Button variant="secondary" onClick={() => store.actions.cfg({ addBot: true })}>
              <Plus className="size-4" /> {en ? 'Bot' : '机器人'}
            </Button>
            <Button variant="secondary" onClick={() => store.actions.cfg({ delBot: true })}>{en ? 'Remove' : '移除'}</Button>
          </div>
        )}

        {s.status && <p className="mb-3 text-center text-xs text-amber-300/80 short:mb-1.5">{s.status}</p>}

        <div className="flex gap-2.5 short:gap-2">
          <Button variant="ghost" className="flex-1 short:h-9" onClick={() => store.actions.leave()}>
            <LogOut className="size-4" /> {en ? 'Leave' : '离开'}
          </Button>
          {!isOwner && (
            <Button
              className="flex-1"
              variant={ready ? 'secondary' : 'default'}
              onClick={() => { setReady(!ready); store.actions.ready(!ready); }}
            >
              {ready ? (en ? 'Unready' : '取消准备') : (en ? 'Ready' : '准备')}
            </Button>
          )}
          {isOwner && (
            <Button className="flex-[1.5] short:h-9" onClick={() => store.actions.start()}>
              <Play className="size-4" /> {s.phase === 'ended' ? (en ? 'Play Again' : '再来一局') : (en ? 'Start Match' : '开始对战')}
            </Button>
          )}
        </div>
        </div>
      </div>
    </div>
  );
}

/** 击杀横幅：顶部中间滚动提示（模式徽章下方），4 秒自动消失，最多同时显示两条避免遮挡视线 */
function KillFeed({ s }: { s: AppState }) {
  const [, force] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => force((n) => n + 1), 500);
    return () => clearInterval(iv);
  }, []);
  const now = Date.now();
  const items = s.feed.filter((f) => now - f.t < 4000).slice(-2); // 只留最新两条
  if (items.length === 0) return null;
  return (
    <div className="absolute top-3 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1 short:top-2">
      {items.map((f) => (
        <div
          key={f.id}
          className="rounded-full border border-white/10 bg-background/70 px-4 py-1 text-xs whitespace-nowrap backdrop-blur-md"
          style={{ opacity: Math.max(0.25, 1 - (now - f.t) / 4000) }}
        >
          💥 {f.text}
        </div>
      ))}
    </div>
  );
}

/** 小地图：120px 俯视缩略图（地形 + 全员位置 + 道具） */
function Minimap() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const g = cv.getContext('2d')!;
    const S = 128;
    const scale = S / 40; // 地图 40 单位
    const toMap = (v: number) => (v + 20) * scale;
    const draw = () => {
      g.clearRect(0, 0, S, S);
      g.fillStyle = 'rgba(10,14,24,0.85)';
      g.fillRect(0, 0, S, S);
      const tiles = minimapData.tiles;
      if (tiles) {
        for (let r = 0; r < 20; r++) {
          for (let c = 0; c < 20; c++) {
            const t = tiles[r * 20 + c];
            if (t === 0) continue;
            g.fillStyle =
              t === 1 ? '#b5533c' : t === 2 ? '#9aa4ad' : t === 3 ? '#3d7fd6' : 'rgba(47,143,58,0.7)';
            g.fillRect(c * 2 * scale, r * 2 * scale, 2 * scale, 2 * scale);
          }
        }
      }
      for (const p of minimapData.pickups) {
        g.fillStyle = '#ffd24a';
        g.beginPath();
        g.arc(toMap(p.x), toMap(p.z), 2, 0, Math.PI * 2);
        g.fill();
      }
      for (const t of minimapData.tanks) {
        if (!t.alive || t.stealth) continue; // 草丛静止隐身的敌人不上小地图
        const mx = toMap(t.x);
        const mz = toMap(t.z);
        if (t.isSelf && minimapData.selfYaw !== null) {
          // 第三人称视野扇形方向指示
          const a = minimapData.selfYaw - Math.PI / 2;
          g.fillStyle = 'rgba(124,252,0,0.22)';
          g.beginPath();
          g.moveTo(mx, mz);
          g.arc(mx, mz, 16, a - 0.45, a + 0.45);
          g.closePath();
          g.fill();
        }
        g.fillStyle = t.isSelf ? '#7CFC00' : t.team === 0 ? '#4a90d9' : '#d9534a';
        g.beginPath();
        g.arc(mx, mz, t.isSelf ? 3.5 : 2.5, 0, Math.PI * 2);
        g.fill();
        if (t.isSelf) {
          g.strokeStyle = '#fff';
          g.lineWidth = 1;
          g.stroke();
        }
      }
    };
    draw();
    const iv = setInterval(draw, 120);
    return () => clearInterval(iv);
  }, []);
  return (
    <canvas
      ref={ref}
      width={128}
      height={128}
      className="w-full rounded-xl border bg-background/60 shadow-lg shadow-black/30 backdrop-blur-md"
    />
  );
}

// ================= 游戏 HUD =================

/** 悬浮竖向排行榜：全员按分数降序，自己高亮 */
function ScoreBoard({ s }: { s: AppState }) {
  const en = useLang() === 'en';
  const sorted = [...s.scores].sort((a, b) => b.score - a.score);
  const local = s.mode === 'local';
  const pingColor =
    s.ping >= 150 ? 'text-rose-400' : s.ping < 80 ? 'text-emerald-400' : 'text-muted-foreground';
  return (
    <div className="w-full overflow-hidden rounded-xl border bg-background/60 text-xs shadow-lg shadow-black/30 backdrop-blur-md">
      {/* 面板头：模式 + Ping */}
      <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5">
        <span className="font-semibold tracking-wider">
          {s.cfg.mode === 'team' ? (en ? '🛡️ Team' : '🛡️ 团队') : (en ? '⚔️ FFA' : '⚔️ 混战')}
        </span>
        {local ? (
          <span className="text-muted-foreground">{en ? 'Solo' : '本地'}</span>
        ) : (
          <span className={`flex items-center gap-1 ${pingColor}`}>
            <Wifi className="size-3" /> {s.ping}ms
          </span>
        )}
      </div>
      {/* 全员榜单 */}
      <div className="py-1">
        {sorted.map((p, i) => {
          const self = p.id === s.selfId;
          return (
            <div
              key={p.id}
              className={`flex items-center gap-1.5 px-3 py-1 ${self ? 'bg-amber-400/10' : ''}`}
            >
              <span className="w-4 text-center font-mono text-muted-foreground">
                {i === 0 ? '👑' : i + 1}
              </span>
              <span className={`min-w-0 flex-1 truncate ${self ? 'font-bold text-foreground' : p.team === 0 ? 'text-sky-400' : 'text-rose-400'}`}>
                {self && '🎯'}{p.name}
                {p.bot && <span className="ml-0.5 opacity-60">🤖</span>}
              </span>
              <span className={`font-mono font-bold ${self ? 'text-amber-300' : 'text-foreground'}`}>{p.score}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BuffBadges({ s }: { s: AppState }) {
  const en = useLang() === 'en';
  const b = s.buffs;
  if (!b.shield && b.speed <= 0 && b.rapid <= 0) return null;
  return (
    <div
      className="absolute bottom-14 left-4 flex flex-col items-start gap-1"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      {b.shield && (
        <span className="flex items-center gap-1 rounded-full border border-sky-400/40 bg-sky-500/25 px-2 py-0.5 text-xs font-bold text-sky-300 backdrop-blur-sm">
          <Shield className="size-3.5" /> {en ? 'Shield' : '护盾'}
        </span>
      )}
      {b.speed > 0 && (
        <span className="flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-500/25 px-2 py-0.5 text-xs font-bold text-amber-300 backdrop-blur-sm">
          <Zap className="size-3.5" /> {en ? 'Speed' : '加速'} {b.speed}s
        </span>
      )}
      {b.rapid > 0 && (
        <span className="flex items-center gap-1 rounded-full border border-rose-400/40 bg-rose-500/25 px-2 py-0.5 text-xs font-bold text-rose-300 backdrop-blur-sm">
          <Flame className="size-3.5" /> {en ? 'Rapid' : '连射'} {b.rapid}s
        </span>
      )}
    </div>
  );
}

function GameHud({ s }: { s: AppState }) {
  const en = useLang() === 'en';
  const sorted = [...s.scores].sort((a, b) => b.score - a.score);
  const hpColor =
    s.selfHp > 60 ? 'bg-gradient-to-r from-emerald-500 to-lime-400'
      : s.selfHp > 30 ? 'bg-gradient-to-r from-amber-500 to-yellow-400'
        : 'bg-gradient-to-r from-rose-600 to-red-400';

  let title = en ? '🏆 Match Over' : '🏆 对局结束';
  if (s.cfg.mode === 'team' && s.scores.length) {
    const t = [0, 0];
    for (const p of s.scores) t[p.team] += p.score;
    title =
      t[0] === t[1]
        ? (en ? '🤝 Draw!' : '🤝 平局！')
        : t[0] > t[1]
          ? (en ? '🔵 Blue Team Wins!' : '🔵 蓝队获胜！')
          : (en ? '🔴 Red Team Wins!' : '🔴 红队获胜！');
  } else if (sorted.length) {
    title = en ? `🏆 Winner: ${sorted[0].name}` : `🏆 冠军：${sorted[0].name}`;
  }

  return (
    <>
      {/* 左上角：小地图 */}
      <div className="absolute top-3 left-3 w-32">
        <Minimap />
      </div>

      {/* 右上角：排行榜 */}
      <div className="absolute top-3 right-3 w-44">
        <ScoreBoard s={s} />
      </div>

      {/* 第三人称中心准星 */}
      {s.cfg.view === 'tps' && s.phase === 'playing' && s.selfAlive && (
        <div className="pointer-events-none fixed top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
          <div className="relative size-8">
            <span className="absolute top-1/2 left-0 h-0.5 w-2.5 -translate-y-1/2 rounded-full bg-white/85 shadow-[0_0_4px_rgba(0,0,0,0.9)]" />
            <span className="absolute top-1/2 right-0 h-0.5 w-2.5 -translate-y-1/2 rounded-full bg-white/85 shadow-[0_0_4px_rgba(0,0,0,0.9)]" />
            <span className="absolute top-0 left-1/2 h-2.5 w-0.5 -translate-x-1/2 rounded-full bg-white/85 shadow-[0_0_4px_rgba(0,0,0,0.9)]" />
            <span className="absolute bottom-0 left-1/2 h-2.5 w-0.5 -translate-x-1/2 rounded-full bg-white/85 shadow-[0_0_4px_rgba(0,0,0,0.9)]" />
            <span className="absolute top-1/2 left-1/2 size-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-rose-400 shadow-[0_0_4px_rgba(0,0,0,0.9)]" />
          </div>
        </div>
      )}

      {/* PC 第三人称鼠标锁定提示 */}
      {s.cfg.view === 'tps' && !IS_TOUCH && s.phase === 'playing' && !s.pointerLocked && (
        <div className="pointer-events-none fixed bottom-4 left-1/2 -translate-x-1/2 rounded-full border border-white/15 bg-slate-950/75 px-4 py-1.5 text-xs text-slate-200 backdrop-blur-md">
          {en ? '🖱️ Click screen to lock mouse · Q/E to turn · ESC to release' : '🖱️ 点击画面锁定鼠标瞄准 · Q/E 也可转向 · ESC 释放'}
        </div>
      )}

      {/* 死亡观战提示 */}
      {!s.selfAlive && s.phase === 'playing' && (
        <div className="absolute top-[30%] left-1/2 -translate-x-1/2 rounded-full border border-white/10 bg-background/70 px-5 py-2 text-sm font-semibold backdrop-blur-md">
          {en ? '💥 Destroyed · Spectating, respawning soon…' : '💥 已击毁 · 观战中，即将重生…'}
        </div>
      )}

      {/* 左下：血条（避让刘海/Home 指示器安全区） */}
      <div
        className="absolute bottom-4 left-4 flex items-center gap-2"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)', paddingLeft: 'env(safe-area-inset-left, 0px)' }}
      >
        <Heart className="size-5 fill-rose-500 text-rose-500 drop-shadow" />
        <Progress value={Math.max(0, s.selfHp)} indicatorClassName={hpColor} className="w-40 border border-white/15 bg-black/50" />
      </div>

      {/* 左下：增益状态（拾取道具后的护盾/加速/连射） */}
      <BuffBadges s={s} />

      {/* 右下：全屏 + 帮助（避让安全区） */}
      <div
        className="absolute right-3 bottom-3 flex items-center gap-2"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)', paddingRight: 'env(safe-area-inset-right, 0px)' }}
      >
        {IS_TOUCH && FS_SUPPORTED && <FullscreenButton />}
      </div>

      {/* 道具拾取提示（短暂显示后自动消失） */}
      {s.pickupMsg && (
        <div className="pointer-events-none absolute top-[22%] left-1/2 -translate-x-1/2 animate-pulse rounded-full border border-white/15 bg-slate-950/75 px-4 py-1.5 text-sm font-bold text-amber-200 backdrop-blur-md">
          {s.pickupMsg.text}
        </div>
      )}

      {/* 倒计时 */}
      {s.countdown > 0 && (
        <div className="absolute top-[38%] left-1/2 -translate-x-1/2 -translate-y-1/2 text-8xl font-black drop-shadow-[0_4px_20px_rgba(0,0,0,0.8)]">
          {s.countdown}
        </div>
      )}

      {/* 结算弹窗 */}
      <Dialog open={s.phase === 'ended'}>
        <DialogContent showCloseButton={false} className="ui-block sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-center text-xl">{title}</DialogTitle>
            <DialogDescription className="sr-only">{en ? 'Match Summary' : '对局结算'}</DialogDescription>
          </DialogHeader>
          <div className="divide-y divide-border/50 rounded-lg bg-secondary/40 px-4 py-2">
            {sorted.map((p, i) => (
              <div key={p.id} className={`flex items-center justify-between py-1.5 text-sm ${i === 0 ? 'font-bold text-amber-300' : ''}`}>
                <span className="flex items-center gap-1.5">
                  {['🥇', '🥈', '🥉'][i] ?? `${i + 1}.`} {p.name}
                  {p.bot && <Bot className="size-3.5 text-muted-foreground" />}
                </span>
                <span className="text-muted-foreground">
                  {en ? `${p.score} K / ${p.deaths} D` : `${p.score} 杀 / ${p.deaths} 死`}
                </span>
              </div>
            ))}
          </div>
          <DialogFooter className="flex-row gap-2.5 sm:justify-stretch">
            <Button className="flex-1" onClick={() => store.actions.restart()}>
              <RotateCcw className="size-4" /> {en ? 'Play Again' : '再来一局'}
            </Button>
            <Button variant="secondary" className="flex-1" onClick={() => store.actions.leave()}>
              {en ? 'Main Menu' : '返回主菜单'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}