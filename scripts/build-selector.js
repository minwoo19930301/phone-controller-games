// Build a standalone selection page. Game sessions remain on the chosen server.
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const output = path.join(root, 'dist-selector');
const pages = process.argv.includes('--pages');
// 무료 Render 서버 20대(워크스페이스 셋에 나눠 둠). 선택창은 고를 때마다 이 중 3대만 골라 방 수를 묻습니다.
const defaultServers = [
  'https://phone-controller-games.onrender.com',
  'https://phone-controller-games-2.onrender.com',
  'https://phone-controller-games-replica.onrender.com',
  ...Array.from({ length: 17 }, (_, i) => `https://phone-controller-games-${i + 3}.onrender.com`),
].join(',');
const configured = process.env.RENDER_GAME_SERVERS || defaultServers;
const servers = [...new Set(configured.split(',').map((s) => {
  const value = s.trim();
  let url;
  try { url = new URL(value); } catch { throw new Error(`Invalid Render server URL: ${value}`); }
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error(`Render server must be an HTTPS origin without a path: ${value}`);
  }
  return url.origin;
}))];
if (!servers.length) throw new Error('At least one Render server is required');

const source = fs.readFileSync(path.join(root, 'public/index.html'), 'utf8');
// Non-scripted links stay on server zero. On Pages the Worker forwards
// the game, QR request and socket to the same server.
let count = 0;
const html = source.replace(/(<a class="card [^"]+" href=")\/(\w+)\/("\s*>)/g, (_, before, game, after) => {
  count++;
  return pages ? `${before}/${game}/?srv=0${after}` : `${before}${servers[0]}/${game}/${after}`;
});
if (!count) throw new Error('No game cards found in public/index.html');
const config = JSON.stringify(servers).replace(/</g, '\\u003c');
const settings = pages ? `window.PCG_SERVER_COUNT = ${servers.length}` : `window.PCG_RENDER_SERVERS = ${config}`;
const router = `<script>${settings};</script>\n<script src="/selector-router.js" defer></script>\n`;
if (!html.includes('</body>')) throw new Error('Selection page is missing </body>');

fs.rmSync(output, { recursive: true, force: true });
fs.mkdirSync(output, { recursive: true });
fs.writeFileSync(path.join(output, 'index.html'), html.replace('</body>', `${router}</body>`));
fs.copyFileSync(path.join(root, 'scripts/selector-router.js'), path.join(output, 'selector-router.js'));
fs.copyFileSync(path.join(root, 'public/favicon.ico'), path.join(output, 'favicon.ico'));
fs.mkdirSync(path.join(output, 'previews'));
for (const [,name] of html.matchAll(/(?:src|data-clip)="\/previews\/([a-z0-9_.-]+)"/gi)) {
  fs.copyFileSync(path.join(root, 'public/previews', name), path.join(output, 'previews', name));
}
// Keep shared touch behavior and translations on the standalone selector.
fs.mkdirSync(path.join(output, 'common'), { recursive: true });
for (const f of ['touch.css', 'i18n.js', 'i18n-common.js', 'i18n-wait.js']) fs.copyFileSync(path.join(root, 'public/common', f), path.join(output, 'common', f));
const fontRoot = path.join(output, 'vendor');
fs.mkdirSync(path.join(fontRoot, 'pretendard/variable'), { recursive: true });
fs.cpSync(path.join(root, 'node_modules/pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'), path.join(fontRoot, 'pretendard/variable/pretendardvariable-dynamic-subset.css'));
fs.cpSync(path.join(root, 'node_modules/pretendard/dist/web/variable/woff2-dynamic-subset'), path.join(fontRoot, 'pretendard/variable/woff2-dynamic-subset'), { recursive: true });
fs.cpSync(path.join(root, 'node_modules/@fontsource/anton'), path.join(fontRoot, 'anton'), { recursive: true });
if (pages) {
  const worker = fs.readFileSync(path.join(__dirname, 'pages-worker.js'), 'utf8');
  fs.writeFileSync(path.join(output, '_worker.js'), worker.replace('__PCG_RENDER_SERVERS__', () => config));
  // No SPA fallback. A missing JS module must never receive the selector HTML.
  fs.writeFileSync(path.join(output, '404.html'), '<!doctype html><title>404</title><a href="/">게임 목록</a>');
}
console.log(`Built ${count} game cards for ${servers.length} configured server(s).`);
