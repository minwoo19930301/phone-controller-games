// AR 마피아의 순수 계산: 겨눈 사람 분류, 지목 단추 굳히기, 밤 진행 순서, 심판 장면. DOM 없음(node 시험용).
// 밤 화면에 쓰는 함수는 역할을 인자로 받지 않습니다. 모든 폰이 똑같이 보여야 하기 때문입니다.

export const HOLD_MS = 1500;
export const GRACE_MS = 300; // 검출이 잠깐 끊겨도 이만큼은 같은 사람으로
export const NIGHT_RAISE = 4; // 폰을 드는 시간(초)
export const NIGHT_LOWER = 3; // 폰을 내리는 시간(초)

// 같은 사람을 holdMs 동안 겨누면 한 번만 fire. 다른 사람이 잡히면 처음부터.
export function createDwell({ holdMs = HOLD_MS, graceMs = GRACE_MS } = {}) {
  let slot = null, since = 0, seen = 0, done = false, last = 0;
  const reset = () => { slot = null; done = false; };
  return {
    reset,
    step(target, now) {
      // 화면이 잠깐 멈췄던 시간은 버틴 것으로 치지 않습니다(느린 폰도 이어서 채워지게 처음으로 돌리지는 않음).
      const gap = now - last;
      if (gap > 2000) reset();
      else if (gap > graceMs) { since += gap; seen += gap; }
      last = now;
      if (target != null && target !== slot) { slot = target; since = now; seen = now; done = false; }
      else if (target != null) seen = now;
      else if (slot != null && now - seen > graceMs) reset();
      if (slot == null) return { slot: null, progress: 0, fire: false };
      const progress = done ? 1 : Math.min(1, (seen - since) / holdMs);
      const fire = !done && target === slot && now - since >= holdMs;
      if (fire) done = true;
      return { slot, progress: fire ? 1 : progress, fire };
    }
  };
}

// ar-person 의 aim() 결과를 게임 말로. sure: 확실(버티면 확정) · maybe: 헷갈림(두 번 확인) · view: 보이지만 고를 수 없음
export function aimKind(hit, { selectable = [], dead = [] } = {}) {
  if (!hit) return { kind: 'none', slot: null };
  if (hit.slot == null) return { kind: hit.why === 'stranger' ? 'stranger' : 'unsure', slot: null };
  if (dead.includes(hit.slot)) return { kind: 'dead', slot: hit.slot };
  if (!selectable.includes(hit.slot)) return { kind: 'view', slot: hit.slot };
  return { kind: hit.confidence >= 1 ? 'sure' : 'maybe', slot: hit.slot };
}

// 밤: 폰 들기 → 훑기 → 내리기. 걸린 시간만으로 정합니다.
export function nightCue(elapsed, dur) {
  const lowerAt = Math.max(NIGHT_RAISE + 1, dur - NIGHT_LOWER);
  if (elapsed < NIGHT_RAISE) return { name: 'raise', left: Math.ceil(NIGHT_RAISE - elapsed) };
  if (elapsed < lowerAt) return { name: 'sweep', left: Math.ceil(lowerAt - elapsed) };
  return { name: 'lower', left: Math.max(0, Math.ceil(dur - elapsed)) };
}
export const NIGHT_TEXT = {
  raise: ['폰을 들어요', '꾹 눌러 확인으로 내 할 일을 봐요'], // 모두에게 시켜야 누가 보는지 티가 나지 않습니다
  sweep: ['천천히 모두를 훑어요', '고를 때는 멈추지 말고 화면을 살짝 눌러요'],
  lower: ['폰을 내려요', '모두 같이 내려요']
};

// ---------- 지목: 겨눔은 고를 이름을 정해 주기만 하고, 표는 이름이 적힌 단추를 눌러야 들어갑니다 ----------
export const LOCK_MS = 600; // 이만큼 겨누면 그 사람에게 조명이 떨어지고 단추에 이름이 적힘
export const KEEP_MS = 6000; // 단추를 누르려고 폰이 내려가도 이만큼은 이름을 남김
export const OFF_MS = 100; // 겨눈 이름이 단추와 다르면 이만큼만 봐줌
export const FRESH_MS = 350; // 단추 이름이 바뀐 바로 뒤의 누름은 앞 이름을 누르려던 것일 수 있어 받지 않음

// 겨눈 사람(aimKind 결과에 추적 번호 id 를 더한 것)을 굳힙니다. 이름을 모르는 사람은 추적 번호로 굳힙니다.
export function createLock({ lockMs = LOCK_MS, keepMs = KEEP_MS } = {}) {
  const dwell = createDwell({ holdMs: lockMs });
  let lock = null, seenAt = 0, offAt = 0;
  const can = (k) => k && (k.kind === 'sure' || k.kind === 'maybe' || ((k.kind === 'unsure' || k.kind === 'stranger') && k.id != null));
  const key = (k) => (k.slot != null ? `s${k.slot}` : `t${k.id}`);
  return {
    get now() { return lock; },
    reset() { lock = null; dwell.reset(); },
    // 헷갈리던 사람의 이름을 단추로 골라 줬을 때
    name(slot, now) { if (lock) lock = { key: `s${slot}`, slot, kind: 'sure', id: lock.id, at: now }; },
    // held: 손가락이 단추 위에 있는 동안에는 이름을 바꾸지 않습니다.
    step(k, now, held = false) {
      if (held) { seenAt = now; dwell.reset(); return { lock, progress: 0 }; }
      const t = can(k) ? key(k) : null, d = dwell.step(t, now);
      if (lock && t && (t === lock.key || (k.slot == null && lock.id === k.id))) {
        seenAt = now;
        if (k.kind === 'sure' && lock.kind === 'maybe') { lock.sure = (lock.sure || 0) + 1; if (lock.sure > 12) lock = { ...lock, kind: 'sure', at: now }; }
      }
      // 다른 사람을 겨누기 시작하면 앞 이름의 단추는 바로 거둡니다(화면의 이름과 단추의 이름이 달라지지 않게).
      const other = lock && t && t !== lock.key && !(k.slot == null && lock.id === k.id);
      if (!other) offAt = 0; else if (!offAt) offAt = now; else if (now - offAt > OFF_MS) { lock = null; offAt = 0; }
      // 같은 몸을 보고 있는데 이름만 잠깐 흐려진 것이면 이미 굳힌 이름을 지키고, 다른 이름이 굳으면 바꿉니다.
      const blur = lock && k && lock.slot != null && k.slot == null && lock.id === k.id;
      if (d.fire && !blur && (!lock || lock.key !== t)) { lock = { key: t, slot: k.slot, kind: k.kind, id: k.id, at: now }; seenAt = now; }
      if (lock && now - seenAt > keepMs) lock = null;
      return { lock, progress: lock && lock.key === d.slot ? 0 : d.progress };
    }
  };
}
export const tapCounts = (changedAt, now) => now - changedAt >= FRESH_MS;

// 떠 있는 이름이 언제 바뀌었는지. 같은 이름이 잠깐 사라졌다 다시 뜬 것은 바뀐 것으로 치지 않습니다(눌러도 안 먹는 일이 없게).
export function createNameClock({ gapMs = 900 } = {}) {
  let name = '', at = -1e9, gone = 0;
  return {
    step(next, now) {
      if (next && next !== name) { name = next; at = now; } else if (next && gone && now - gone > gapMs) at = now;
      gone = next ? 0 : gone || now;
      return at;
    },
    get at() { return at; }
  };
}

// ---------- 폰을 홱 돌린 뒤 ----------
// 추적은 빨리 돌리는 동안 앞사람의 번호와 이름을 옆 사람에게 잠깐 넘겨줍니다. 멈춘 뒤 새로 두 번 확인된 사람만 믿습니다.
export const SWING = 0.2; // 이 시간(WINDOW_MS) 안에 화면 폭의 이만큼 돌면 '홱 돌린 것'
const WINDOW_MS = 130;
export function createSettle() {
  let path = [], marks = new Map(), good = new Set(), movedAt = -1e9;
  // 돌린 뒤에 새로 본 옷 특징값들. 추적이 가진 목록(hist)에서 돌릴 때의 마지막 것 다음부터입니다.
  const since = (t) => { const h = t.hist || [], m = marks.get(t.id), k = m ? h.indexOf(m) : -1; return k < 0 ? h : h.slice(k + 1); };
  return {
    get movedAt() { return movedAt; },
    // x·y: 카메라가 돈 만큼의 합(화면 폭 1 기준), tracks: [{ id, hist, odd, votes, shaky }]
    step(now, x, y, tracks) {
      if (path.length && now - path[path.length - 1].t > 400) path = []; // 쉬었다 온 것은 돌린 것이 아님
      path.push({ t: now, x, y });
      while (now - path[0].t > WINDOW_MS) path.shift();
      const moved = Math.hypot(x - path[0].x, y - path[0].y) > SWING;
      if (moved) { movedAt = now; good.clear(); marks = new Map(tracks.map((t) => [t.id, t.hist && t.hist[t.hist.length - 1]])); }
      for (const t of tracks) {
        if (t.odd) good.delete(t.id); // 같은 번호인데 옷이 달라 보임: 다른 사람으로 넘어가는 중일 수 있습니다
        else if (!moved && !t.shaky && (t.hist ? since(t).length >= 2 : now - movedAt > 400)) good.add(t.id);
      }
      for (const id of [...marks.keys(), ...good]) if (!tracks.some((t) => t.id === id)) { marks.delete(id); good.delete(id); }
      return moved;
    },
    // 돌리기 전부터 있던 번호이고 옛 옷 값이 아직 섞여 있으면, 돌린 뒤에 본 값만 돌려줍니다(없으면 null).
    again(t) { const m = marks.get(t.id); return m && t.hist && t.hist.includes(m) ? since(t) : null; },
    trusts: (t) => Boolean(t && !t.shaky && good.has(t.id)) // shaky: 화면이 멈칫한 직후. 잠깐만 쉬고 이어 갑니다
  };
}

// 그 몸이 한 이름으로 얼마나 오래 불렸는지. 조명·밧줄·유령은 잠깐 잘못 불린 사람에게 붙으면 안 되므로 이어서 확인된 뒤에만 씁니다.
export function createSteady({ blurMs = 700 } = {}) {
  const held = new Map(); // 추적 번호 -> { slot, since, seen }
  return {
    step(now, list) { // list: [추적 번호, 자리 또는 null]
      for (const [id, slot] of list) {
        const h = held.get(id);
        if (slot != null && (!h || h.slot !== slot)) held.set(id, { slot, since: now, seen: now });
        else if (slot != null) h.seen = now;
        else if (h && now - h.seen > blurMs) held.delete(id);
      }
      for (const id of held.keys()) if (!list.some((l) => l[0] === id)) held.delete(id);
    },
    is(id, slot, ms, now) { const h = held.get(id); return Boolean(h && h.slot === slot && now - h.since >= ms); }
  };
}

// 심판 장면에서 이름이 확실하지 않은 사람을 지목된 사람으로 볼지. 연출이라도 엉뚱한 사람에게 밧줄을 감지 않게 까다롭게 봅니다.
export function looksLike(d, roster, slot, rank) {
  const mine = roster.find((p) => p.slot === slot && p.d);
  if (!d || !mine) return false;
  const v = rank(d, mine.d);
  return v >= 0.72 && roster.every((p) => p.slot === slot || !p.d || rank(d, p.d) < v);
}

// 헷갈리는 사람일 때 단추로 보여 줄 이름들. rank: (특징값, 명단의 특징값) → 닮은 정도(0~1)
export function suspects(d, roster, selectable, kind, rank, n = 3) {
  const known = roster.filter((p) => selectable.includes(p.slot) && p.d).map((p) => ({ slot: p.slot, v: d ? rank(d, p.d) : 0 })).sort((a, b) => b.v - a.v);
  const blank = selectable.filter((s) => s && !roster.some((p) => p.slot === s && p.d));
  if (kind === 'maybe') return known.slice(0, 2).map((p) => p.slot);
  // 명단에 없는 옷이면 옷을 등록하지 않은 사람이 먼저입니다.
  const near = known.map((p) => p.slot);
  return (kind === 'stranger' ? [...blank, ...near] : [...near, ...blank]).slice(0, n);
}

// 개표 뒤: 지목된 사람을 카메라에 세우는 순서. 'on' 조명 · 'bound' 끈까지 · 'out' 추방 · 'free' 풀려남
export function trialBeat(stage, candidate, alive) {
  if (candidate == null) return null;
  if (stage === 'tally') return 'on';
  if (stage === 'defense' || stage === 'verdict') return 'bound';
  if (stage === 'exec') return alive ? 'free' : 'out';
  return null;
}

// 카메라로 고를 수 없는 까닭. 있으면 그 폰만 조용히 목록으로 바꿉니다.
export function cameraTrouble({ camera, stalled }) {
  if (camera === 'denied') return '카메라가 꺼져 있어요';
  if (camera === 'failed') return '카메라를 켜지 못했어요';
  if (camera !== 'ready') return '카메라를 아직 안 켰어요';
  if (stalled) return '카메라가 멈췄어요';
  return '';
}
