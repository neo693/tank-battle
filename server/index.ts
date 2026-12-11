// Worker 入口：静态资源托管 + WebSocket 路由分发
export { LobbyDO } from './LobbyDO';
export { RoomDO } from './RoomDO';

export interface Env {
  LOBBY: DurableObjectNamespace;
  ROOM: DurableObjectNamespace;
  ASSETS: Fetcher;
  /** 可选：Cloudflare Turnstile Secret，配置后建房需验证人机 */
  TURNSTILE_SECRET?: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/ws/lobby') {
      const stub = env.LOBBY.get(env.LOBBY.idFromName('global'));
      return stub.fetch(request);
    }

    const m = url.pathname.match(/^\/ws\/room\/([A-Z0-9]{4,6})$/);
    if (m) {
      const roomId = m[1];
      const stub = env.ROOM.get(env.ROOM.idFromName(roomId));
      const u = new URL(request.url);
      u.searchParams.set('code', roomId);
      return stub.fetch(new Request(u.toString(), request));
    }

    // 其余请求交给静态资源
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;