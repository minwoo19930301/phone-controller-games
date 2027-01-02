// QR 에 넣을 주소를 정합니다.
// 선택 화면(pages.dev)은 게임 화면과 소켓을 이 서버로 중계합니다(?srv=번호).
// 게임 서버를 직접 열었을 때도(onrender.com) 폰에는 pages.dev 주소만 보이도록, 선택 화면에서 이 서버의 번호를 찾아 씁니다.
// 번호를 못 찾으면(선택 화면이 꺼짐, 목록에 없음) 예전처럼 연 주소를 그대로 씁니다.
const SELECTOR = process.env.PCG_SELECTOR_ORIGIN || 'https://phone-controller-games.pages.dev';
const KEEP_MS = 10 * 60 * 1000;
const RETRY_MS = 30 * 1000;
const TIMEOUT_MS = 2500;

// 선택 화면 HTML 에 적힌 서버 목록에서 host 의 번호를 찾습니다. 없으면 null.
function indexInPage(html, host) {
  const m = /PCG_RENDER_SERVERS\s*=\s*(\[[^\]]*\])/.exec(String(html));
  if (!m) return null;
  let list;
  try { list = JSON.parse(m[1]); } catch (e) { return null; }
  const i = list.indexOf(`https://${host}`);
  return i < 0 ? null : i;
}

function createJoinUrl({ selector = SELECTOR, fetcher = fetch, now = Date.now } = {}) {
  const found = new Map(); // host → { index, until }
  const asking = new Map();

  async function lookup(host) {
    const hit = found.get(host);
    if (hit && now() < hit.until) return hit.index;
    if (!asking.has(host)) {
      asking.set(host, (async () => {
        let index = null;
        try {
          const res = await fetcher(`${selector}/`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
          if (res.ok) index = indexInPage(await res.text(), host);
        } catch (e) {}
        // 잠깐 못 읽은 것이면 전에 알던 번호를 계속 씁니다.
        if (index === null && hit) index = hit.index;
        found.set(host, { index, until: now() + (index === null ? RETRY_MS : KEEP_MS) });
        asking.delete(host);
        return index;
      })());
    }
    return asking.get(host);
  }

  // headers: 요청 머리글, secure: 직접 https 로 받았는지, play: '/play/fishing/' 같은 폰 화면 경로
  return async function joinUrl({ headers, secure, play, code }) {
    const proto = headers['x-pcg-proto'] || headers['x-forwarded-proto'] || (secure ? 'https' : 'http');
    const host = headers['x-pcg-host'] || headers['x-forwarded-host'] || headers.host;
    const srv = headers['x-pcg-srv'];
    if (typeof srv === 'string' && /^\d+$/.test(srv)) return { url: `${proto}://${host}${play}?room=${code}&srv=${srv}`, proto };
    if (!headers['x-pcg-host'] && /^[a-z0-9-]+\.onrender\.com$/.test(host || '')) {
      const index = await lookup(host);
      if (index !== null) return { url: `${selector}${play}?room=${code}&srv=${index}`, proto: 'https' };
    }
    return { url: `${proto}://${host}${play}?room=${code}`, proto };
  };
}

module.exports = { createJoinUrl, indexInPage };
