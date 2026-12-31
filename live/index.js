// Live updates for KvK Rally Command. Everyone who has a board open holds a WebSocket to that board's object here, and
// lib/rallies.js posts each new version to it. It stores nothing: the board itself is in D1.
//
// Cloudflare Pages can't hold a Durable Object of its own, so this is a small Worker beside the site. It has no public
// address; only the site's own functions can reach it.
import { DurableObject } from 'cloudflare:workers';

export class RallyLive extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));   // answered without waking it up
  }

  async fetch(req) {
    const what = new URL(req.url).pathname;
    if (what === '/join') {
      const { 0: page, 1: here } = new WebSocketPair();
      this.ctx.acceptWebSocket(here);
      return new Response(null, { status: 101, webSocket: page });
    }
    const text = await req.text();
    for (const ws of this.ctx.getWebSockets()) {
      try { if (what === '/kick') { ws.send('rejoin'); ws.close(4001, 'link changed'); } else ws.send(text); } catch { /* already gone */ }
    }
    return new Response(null, { status: 204 });
  }

  webSocketClose(ws, code) { try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch { /* already closed */ } }
}

export default { fetch: () => new Response('Not found', { status: 404 }) };
