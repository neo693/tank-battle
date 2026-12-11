# 3D 俯视坦克大战（Web 跨端联机版）

纯 Web 的 3D 斜俯视坦克对战：PC 键鼠 + 手机双虚拟摇杆，支持自由混战 / 红蓝团队对抗、
可破坏地形、战场道具、真人联机（房间码 / 邀请链接 / 公开大厅）、联机机器人补位，
以及完全离线的单人打人机模式。

## 架构

```
tank-battle/
├── wrangler.toml        # Cloudflare 配置（Static Assets + LobbyDO/RoomDO 绑定）
├── shared/              # 前后端共用纯 TS（禁止 three/DOM/CF API）
│   ├── protocol.ts      # WebSocket 消息协议（短键名快照）
│   ├── constants.ts     # 全部数值配置
│   ├── mapData.ts       # 20x20 镜像对称地图 + 出生点
│   ├── physics.ts       # 2D 移动/圆-矩碰撞滑动/射线 DDA
│   ├── botAI.ts         # 机器人状态机 + BFS 寻路 + 3 档难度
│   └── simulation.ts    # 权威对局模拟（RoomDO 与 LocalEngine 共用）
├── server/              # Cloudflare Workers
│   ├── index.ts         # 路由：/ws/lobby、/ws/room/:code、静态资源
│   ├── LobbyDO.ts       # 大厅单例：公开房间列表
│   └── RoomDO.ts        # 房间：等待室管理 + 20Hz 权威循环（真人数为 0 即停）
├── client/              # Three.js + Vite 前端
│   └── src/
│       ├── main.ts          # 主循环与模式切换
│       ├── network/NetClient.ts   # 20Hz 输入上报、快照插值、本地预测
│       ├── core/            # SceneManager / InputManager / LocalEngine / Sound
│       ├── render/          # TankView / MapView(InstancedMesh) / Effects(对象池)
│       └── ui/              # LobbyUI / HUD / VirtualSticks
└── scripts/             # smoke（模拟层冒烟）与 e2e（联机端到端）测试
```

## 本地开发

```bash
npm install

# 方式 A：完整本地环境（构建前端 + wrangler dev，含 DO）
npm run dev            # http://localhost:8787

# 方式 B：前端热更新（另开终端跑 wrangler dev）
npm run dev:client     # http://localhost:5173，/ws 自动代理到 8787
```

手机同网段访问 `http://<电脑IP>:8787` 即可实测触屏双摇杆。

## 测试

```bash
# 模拟层冒烟（4 机器人 60 秒混战：击杀/拆墙/道具/快照合法性）
npx esbuild scripts/smoke.ts --bundle --outfile=/tmp/smoke.mjs --format=esm --platform=node && node /tmp/smoke.mjs

# 联机端到端（需先起 wrangler dev）
node scripts/e2e.mjs
```

## 部署

```bash
npm run deploy         # vite build → wrangler deploy（需 wrangler login）
```

### 可选：Turnstile 防刷

1. Cloudflare 控制台创建 Turnstile widget，拿到 SiteKey / Secret
2. 部署时配置 Secret：`wrangler secret put TURNSTILE_SECRET`
3. 前端 `client/index.html` 加入 widget 脚本与容器，回调里设置 `window.turnstileToken = token`

服务端检测到 `TURNSTILE_SECRET` 后，建房必须携带有效 token，未配置时零影响。

## 核心设计要点

- **权威服务器**：客户端只上报 `{mx, mz, aim, f, s}` 意图，位置/命中/拆墙全由 RoomDO 裁决。
- **本地预测 + 远端插值**：自己坦克用 shared/physics 外推 ≤150ms 保手感，误差 >1.5 直接信快照；
  其他实体缓存快照在 ~100ms 延迟上线性插值。
- **机器人复用**：与真人输出同构的 Input，经同一份 physics 结算，不会穿墙/作弊；
  决策降频至 4-5Hz，决策间隙保持上次指令。
- **防 DO 空转**：`humanCount === 0` 立即 clearInterval 并清理机器人。
- **防切后台穿墙**：所有物理 `dt = Math.min(dt, 0.05)`。

## 画面与手感特性

- 黄昏天空穹顶 + 飘动云层 + 外围树木/岩石/围墙 + ACES 色调映射
- 程序化 Low-Poly 坦克（倾斜前装甲/负重轮/炮口制退器/悬挂颠簸）
- 倒角砖墙/钢板、风动草叶（顶点着色器）、出生点标记、道具光柱
- 曳光炮弹 + 动态点光源、履带印、炮口火焰、爆炸碎片、击杀顿帧（hitstop）
- 镜头冲击（开火/被击杀 FOV punch）、受击闪白、屏幕震动
- 音效：动态压缩防爆音 + 同类音效冷却去重 + 程序化胜利 BGM
- UI：React + shadcn/ui，手机横屏（矮屏）双列适配
- 游戏内：悬浮竖向排行榜、小地图、击杀横幅、死亡观战提示

详细开发方案见 `PLAN.md`，AI 编程约束见 `.cursorrules`。