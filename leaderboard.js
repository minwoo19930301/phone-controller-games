// 종목별 최고 기록판.
// TURSO_DATABASE_URL·TURSO_AUTH_TOKEN 이 있으면 Turso(libSQL) DB 하나에 저장해 서버 20대가 같은 기록판을 쓰고, 다시 배포해도 남습니다.
// 없으면 예전처럼 작은 JSON 파일(못 쓰면 메모리)에만 둡니다. 무료 서버 디스크는 배포 때 비워지므로 그때는 "최대한 남기는" 기록입니다.
// 점수는 큰 화면이 보내는 값이라 서버가 검증할 수 없습니다. 그래서 종목·범위·글자를 엄격히 거르고 요청 수를 제한합니다.
const fs = require('fs');
const path = require('path');

const MAX_ENTRIES = 20;
// 기록을 받는 종목. score 는 이 범위 밖이면 거절합니다. extra 는 함께 저장할 짧은 글자 칸입니다.
const BOARDS = {
  fishing: { min: 0.01, max: 200, decimals: 2, extra: ['fish', 'species'] }
};

const clean = (v, n) => (typeof v === 'string' ? v : '')
  // 제어 문자와 태그·따옴표에 쓰이는 글자를 지웁니다(화면은 textContent 로 쓰지만 한 번 더 막습니다).
  .replace(/[\u0000-\u001f\u007f<>"'`\\]/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, n);

// ---------- Turso(libSQL) HTTP ----------
// 패키지 없이 Hrana HTTP(v2/pipeline)로 SQL 을 보냅니다. libsql://이름.turso.io 주소는 https 로 바꿔 씁니다.
function createTurso({ url, token, fetchImpl = globalThis.fetch, timeoutMs = 4000 }) {
  const base = String(url).replace(/^libsql:\/\//, 'https://').replace(/\/+$/, '');
  const arg = (v) => (typeof v === 'number'
    ? (Number.isInteger(v) ? { type: 'integer', value: String(v) } : { type: 'float', value: v })
    : v == null ? { type: 'null' } : { type: 'text', value: String(v) });
  const val = (c) => (!c || c.type === 'null' ? null : c.type === 'integer' ? Number(c.value) : c.value);
  async function exec(statements) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetchImpl(`${base}/v2/pipeline`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ requests: [...statements.map(([sql, args = []]) => ({ type: 'execute', stmt: { sql, args: args.map(arg) } })), { type: 'close' }] }),
        signal: ctl.signal
      });
      if (!res.ok) throw new Error(`turso http ${res.status}`);
      const data = await res.json();
      return data.results.slice(0, statements.length).map((r) => {
        if (r.type !== 'ok') throw new Error(`turso: ${r.error && r.error.message || 'error'}`);
        const out = r.response.result;
        const cols = out.cols.map((c) => c.name);
        return out.rows.map((row) => Object.fromEntries(row.map((c, i) => [cols[i], val(c)])));
      });
    } finally {
      clearTimeout(timer);
    }
  }
  return { exec };
}

function createLeaderboard({ file = null, remote = null, now = () => Date.now(), writeDelay = 400, refreshMs = 20000 } = {}) {
  const boards = {}; // game -> entries[]
  const db = remote && remote.url && remote.token ? createTurso(remote) : null;
  const loadedAt = {}; // game -> 마지막으로 DB 에서 읽은 시각
  let ready = null; // 표 만들기(한 번)
  const unsent = new Map(); // id -> DB 에 못 쓴 기록. 다음에 읽을 때 먼저 다시 보냅니다
  let persist = Boolean(file);
  let timer = null;

  if (file) {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const game of Object.keys(BOARDS)) {
        if (Array.isArray(data[game])) boards[game] = data[game].map((e) => sanitize(game, e)).filter(Boolean).sort(order).slice(0, MAX_ENTRIES);
      }
    } catch (e) {
      if (e.code !== 'ENOENT') console.warn('[leaderboard] 기록 파일을 읽지 못해 비어 있는 상태로 시작합니다:', e.message);
    }
  }

  function order(a, b) {
    return b.score - a.score || a.at - b.at;
  }

  function sanitize(game, input) {
    const cfg = BOARDS[game];
    if (!cfg || !input || typeof input !== 'object') return null;
    const score = Number(input.score);
    if (!Number.isFinite(score) || score < cfg.min || score > cfg.max) return null;
    const p = 10 ** cfg.decimals;
    const entry = {
      id: clean(input.id, 40).replace(/[^\w-]/g, ''),
      name: clean(input.name, 16) || '?',
      score: Math.round(score * p) / p,
      at: Number.isFinite(input.at) && input.at > 0 ? Math.min(Math.floor(input.at), now()) : now()
    };
    for (const k of cfg.extra) {
      const v = clean(input[k], 24);
      if (v) entry[k] = v;
    }
    return entry;
  }

  function save() {
    if (!persist || timer) return;
    timer = setTimeout(() => {
      timer = null;
      const tmp = `${file}.${process.pid}.tmp`;
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(tmp, JSON.stringify(boards));
        fs.renameSync(tmp, file);
      } catch (e) {
        persist = false; // 이후로는 메모리에만 둡니다.
        console.warn('[leaderboard] 파일에 쓰지 못해 메모리에만 보관합니다:', e.message);
      }
    }, writeDelay);
    if (timer.unref) timer.unref();
  }

  // 같은 id(같은 판의 같은 자리)는 한 줄만 두고 더 큰 기록으로 바꿉니다. 한 판이 기록판을 다 채우지 못하게 합니다.
  function submit(game, input) {
    const entry = sanitize(game, input);
    if (!entry) return { ok: false, error: 'invalid' };
    const list = boards[game] || (boards[game] = []);
    if (entry.id) {
      const i = list.findIndex((e) => e.id === entry.id);
      if (i >= 0) {
        if (list[i].score >= entry.score) return { ok: true, rank: i + 1, entries: view(game) };
        list.splice(i, 1);
      }
    }
    list.push(entry);
    list.sort(order);
    list.length = Math.min(list.length, MAX_ENTRIES);
    const idx = list.indexOf(entry);
    if (idx >= 0) save();
    return { ok: true, rank: idx >= 0 ? idx + 1 : null, entries: view(game) };
  }

  // 밖으로는 id 를 내보내지 않습니다.
  function view(game) {
    return (boards[game] || []).map(({ id, ...rest }) => rest);
  }

  // ---------- DB 동기화 ----------
  const newId = () => `r${now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  function setup() {
    if (!ready) {
      ready = db.exec([[`CREATE TABLE IF NOT EXISTS pcg_leaderboard (
        game TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, score REAL NOT NULL, at INTEGER NOT NULL, extra TEXT,
        PRIMARY KEY (game, id))`], ['CREATE INDEX IF NOT EXISTS pcg_leaderboard_rank ON pcg_leaderboard (game, score DESC, at)']])
        .catch((e) => { ready = null; throw e; });
    }
    return ready;
  }
  // DB 의 상위 기록을 읽어 이 서버의 기록판을 바꿉니다(다른 서버에서 올라온 기록도 보이게).
  async function refresh(game) {
    if (!db || !BOARDS[game]) return;
    await setup();
    for (const [id, u] of unsent) {
      if (u.game !== game) continue;
      await write(game, u.entry);
      if (unsent.get(id) === u) unsent.delete(id);
    }
    const [rows] = await db.exec([['SELECT id, name, score, at, extra FROM pcg_leaderboard WHERE game = ? ORDER BY score DESC, at ASC LIMIT ?', [game, MAX_ENTRIES]]]);
    const list = rows.map((r) => {
      let extra = {};
      try { extra = r.extra ? JSON.parse(r.extra) : {}; } catch (e) {}
      return sanitize(game, { ...extra, id: r.id, name: r.name, score: Number(r.score), at: Number(r.at) });
    }).filter(Boolean).sort(order);
    boards[game] = list;
    loadedAt[game] = now();
  }
  // DB 에는 같은 (종목, id) 를 한 줄로 두고 더 큰 기록일 때만 바꿉니다. id 가 없으면 하나 만들어 줍니다.
  async function write(game, entry) {
    await setup();
    const extra = {};
    for (const k of BOARDS[game].extra) if (entry[k]) extra[k] = entry[k];
    await db.exec([[`INSERT INTO pcg_leaderboard (game, id, name, score, at, extra) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (game, id) DO UPDATE SET name = excluded.name, score = excluded.score, at = excluded.at, extra = excluded.extra
      WHERE excluded.score > pcg_leaderboard.score`,
    [game, entry.id || newId(), entry.name, entry.score, entry.at, JSON.stringify(extra)]]]);
  }
  // 기록판 보기: DB 를 쓰면 오래된(refreshMs) 경우 먼저 다시 읽습니다. DB 가 느리거나 안 되면 이 서버에 있는 것을 그대로 줍니다.
  async function listFresh(game) {
    if (db && BOARDS[game] && !(now() - (loadedAt[game] || 0) < refreshMs)) {
      try { await refresh(game); } catch (e) { console.warn('[leaderboard] DB 를 읽지 못해 이 서버의 기록을 보여 줍니다:', e.message); }
    }
    return view(game);
  }
  // 기록 올리기: 이 서버 기록판에 바로 넣고(순위 응답), DB 에도 씁니다.
  async function submitFresh(game, input) {
    if (db && BOARDS[game] && !(now() - (loadedAt[game] || 0) < refreshMs)) {
      try { await refresh(game); } catch (e) {}
    }
    const out = submit(game, input);
    if (out.ok && db) {
      const entry = sanitize(game, input);
      if (!entry.id) entry.id = newId();
      try { await write(game, entry); } catch (e) {
        const old = unsent.get(entry.id);
        if (unsent.size < 200 && (!old || entry.score > old.entry.score)) unsent.set(entry.id, { game, entry });
        console.warn('[leaderboard] DB 에 쓰지 못해 다음에 다시 보냅니다:', e.message);
      }
    }
    return out;
  }

  return {
    has: (game) => Object.hasOwn(BOARDS, game),
    list: view,
    submit,
    listFresh,
    submitFresh,
    get persistent() { return persist; },
    get shared() { return Boolean(db); }
  };
}

// 아주 작은 고정 창 요청 제한. key 마다 windowMs 동안 limit 번까지 받습니다.
function createRateLimit({ limit, windowMs, now = () => Date.now() }) {
  const hits = new Map();
  return function allow(key) {
    const t = now();
    if (hits.size > 5000) for (const [k, v] of hits) if (t - v.start >= windowMs) hits.delete(k);
    const h = hits.get(key);
    if (!h || t - h.start >= windowMs) {
      hits.set(key, { start: t, n: 1 });
      return true;
    }
    h.n += 1;
    return h.n <= limit;
  };
}

module.exports = { createLeaderboard, createRateLimit, createTurso, BOARDS, MAX_ENTRIES };
