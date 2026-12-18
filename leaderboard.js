// 종목별 최고 기록판. 작은 JSON 파일 하나에 저장하고, 파일을 못 쓰면 메모리에만 둡니다.
// 무료 서버는 다시 배포하면 디스크가 비워질 수 있으므로 "최대한 남기는" 기록입니다(정확한 영구 저장소가 아님).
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

function createLeaderboard({ file = null, now = () => Date.now(), writeDelay = 400 } = {}) {
  const boards = {}; // game -> entries[]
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

  return {
    has: (game) => Object.hasOwn(BOARDS, game),
    list: view,
    submit,
    get persistent() { return persist; }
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

module.exports = { createLeaderboard, createRateLimit, BOARDS, MAX_ENTRIES };
