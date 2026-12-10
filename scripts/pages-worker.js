// Cloudflare Pages Advanced Mode Worker (_worker.js)
// Proxies game routes, /api/*, and /socket.io/* (including WebSocket) to the selected Render backend
// while keeping the browser URL and QR codes on pages.dev (hiding *.onrender.com completely).

import QRCode from 'qrcode';

const SERVERS = __PCG_RENDER_SERVERS__;

const STATIC_PATHS = new Set([
  '/',
  '/index.html',
  '/selector-router.js',
  '/favicon.ico',
  '/favicon.svg',
]);

function isSelectorAsset(pathname) {
  if (STATIC_PATHS.has(pathname)) return true;
  if (pathname.startsWith('/previews/')) return true;
  return false;
}

function parseServerIndex(request, url) {
  const fromQuery = url.searchParams.get('srv') ?? url.searchParams.get('s');
  if (fromQuery !== null && /^\d+$/.test(fromQuery)) {
    const idx = Number(fromQuery);
    if (idx >= 0 && idx < SERVERS.length) return { idx, fromQuery: true };
  }
  const cookie = request.headers.get('cookie') || '';
  const match = cookie.match(/(?:^|;\s*)pcg_srv=(\d+)/);
  if (match) {
    const idx = Number(match[1]);
    if (idx >= 0 && idx < SERVERS.length) return { idx, fromQuery: false };
  }
  return { idx: 0, fromQuery: false };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    // 1. Selector static assets (try ASSETS first for /common/ and /vendor/ too)
    if (isSelectorAsset(pathname)) {
      return env.ASSETS.fetch(request);
    }
    if (pathname.startsWith('/common/') || pathname.startsWith('/vendor/')) {
      const assetRes = await env.ASSETS.fetch(request);
      if (assetRes.status !== 404) return assetRes;
    }

    // 2. Wake/healthz endpoint for custom loading screen polling
    if (pathname === '/api/wake') {
      const { idx } = parseServerIndex(request, url);
      const target = SERVERS[idx];
      try {
        const res = await fetch(`${target}/healthz`, {
          method: 'GET',
          headers: { 'user-agent': 'pcg-pages-proxy' },
        });
        const ready = res.ok;
        return new Response(JSON.stringify({ ready, srv: idx, status: res.status }), {
          status: ready ? 200 : 503,
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
          },
        });
      } catch (err) {
        return new Response(JSON.stringify({ ready: false, srv: idx, error: String(err) }), {
          status: 503,
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'cache-control': 'no-store',
          },
        });
      }
    }

    // 3. Load probe endpoint (/api/load?s=<idx>)
    if (pathname === '/api/load' && (url.searchParams.has('s') || url.searchParams.has('srv'))) {
      const { idx } = parseServerIndex(request, url);
      const target = SERVERS[idx];
      try {
        const res = await fetch(`${target}/api/load`, {
          method: 'GET',
          headers: { 'user-agent': 'pcg-pages-proxy' },
        });
        const body = await res.text();
        return new Response(body, {
          status: res.status,
          headers: {
            'content-type': res.headers.get('content-type') || 'application/json',
            'cache-control': 'no-store',
          },
        });
      } catch (_) {
        return new Response(JSON.stringify({ error: 'unreachable' }), {
          status: 502,
          headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
        });
      }
    }

    // 4. Reverse proxy all game routes, /api/*, /socket.io/* (HTTP + WebSocket)
    const { idx, fromQuery } = parseServerIndex(request, url);
    const targetOrigin = SERVERS[idx];
    const upstreamUrl = new URL(url.pathname + url.search, targetOrigin);

    const headers = new Headers(request.headers);
    headers.set('x-forwarded-host', url.host);
    headers.set('x-forwarded-proto', url.protocol.replace(':', ''));
    headers.set('x-pcg-host', url.host);
    headers.set('x-pcg-proto', url.protocol.replace(':', ''));
    headers.set('x-pcg-srv', String(idx));
    if (headers.has('origin')) headers.set('origin', targetOrigin);
    if (headers.has('referer')) headers.set('referer', `${targetOrigin}/`);
    headers.delete('host');

    const upstreamReq = new Request(upstreamUrl.toString(), {
      method: request.method,
      headers,
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
      redirect: 'manual',
    });

    const upstreamRes = await fetch(upstreamReq);

    // WebSocket upgrade (101 Switching Protocols) must be returned as-is
    if (upstreamRes.status === 101) {
      return upstreamRes;
    }

    const resHeaders = new Headers(upstreamRes.headers);
    // Strip X-Frame-Options / frame-ancestors so same-origin iframe always works
    resHeaders.delete('x-frame-options');
    if (fromQuery) {
      resHeaders.append('set-cookie', `pcg_srv=${idx}; Path=/; SameSite=Lax; Secure`);
    }

    // Rewrite /api/qr so QR image and URL always use the public pages.dev host even if Render overwrites x-forwarded-host
    if (pathname === '/api/qr' && upstreamRes.ok) {
      try {
        const data = await upstreamRes.json();
        if (data && typeof data.url === 'string') {
          const parsed = new URL(data.url);
          if (parsed.host !== url.host || !parsed.searchParams.has('srv')) {
            parsed.protocol = url.protocol;
            parsed.host = url.host;
            if (!parsed.searchParams.has('srv')) {
              parsed.searchParams.set('srv', String(idx));
            }
            const publicUrl = parsed.toString();
            const svg = await QRCode.toString(publicUrl, { type: 'svg', margin: 1, width: 360 });
            data.url = publicUrl;
            data.qr = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
            data.secure = url.protocol === 'https:';
          }
        }
        resHeaders.set('content-type', 'application/json; charset=utf-8');
        resHeaders.delete('content-length');
        return new Response(JSON.stringify(data), {
          status: upstreamRes.status,
          headers: resHeaders,
        });
      } catch (_) {
        // Fallback to upstream response if JSON parsing fails
      }
    }

    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      statusText: upstreamRes.statusText,
      headers: resHeaders,
    });
  },
};
