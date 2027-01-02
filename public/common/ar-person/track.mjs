// 사람 추적: 가끔(초당 6~18번) 오는 검출과 매 장면의 움직임(flow.mjs)을 합쳐 상자가 사람에게 붙어 있게 합니다.
// 겹치거나 엇갈려도 옷 색과 움직임으로 같은 사람을 이어 가고, 누구인지는 여러 번 본 뒤에만 바꿉니다. DOM 없음.
import { identifyIn, similarity, averageDescriptors, regions } from './person.mjs';

const HIDE_MS = 900; // 기둥·다른 사람 뒤로 사라져도 이만큼은 자리를 기억
const NEW_MIN = 0.72, KEEP_MIN = 0.68; // 처음 알아볼 때와 이어서 알아볼 때 닮아야 하는 정도. 시험 영상에서 본인은 0.72 이상, 남은 0.69 이하였습니다
const AIM_MS = 650; // 검출이 비어도 움직임이 확실하면 이만큼은 겨눌 수 있음
const area = (b) => b.w * b.h;
const inter = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
export const iou = (a, b) => { const x = inter(a, b); return x / (area(a) + area(b) - x || 1); };
const cover = (a, b) => inter(a, b) / (Math.min(area(a), area(b)) || 1);
const copy = (b) => ({ x: b.x, y: b.y, w: b.w, h: b.h, tall: b.tall });

export function createTracker({ onIdentity = () => {} } = {}) {
  let tracks = [], nextId = 1, rosterKey = '', W = 1, H = 1, roster = [], opts = { self: null, anyPerson: false };

  const full = (b) => regions(b, W, H).full;
  const foot = (b) => b.y + full(b);
  // tr 앞에 선 사람들: 발이 더 아래(가까움)에 있고 겹치는 상자
  const inFront = (tr) => tracks.filter((o) => o !== tr && !o.hidden && foot(o.box) > foot(tr.box) + 0.01 * H && inter(o.box, tr.box) > 0);

  // 가까이에 다른 사람(가려져 숨은 사람 포함)이 없는지. 옷 색으로 자리를 고칠 때 옆 사람에게 끌려가지 않게 합니다.
  const alone = (tr) => !tracks.some((o) => o !== tr && Math.abs(o.box.x + o.box.w / 2 - tr.box.x - tr.box.w / 2) < 0.75 * (o.box.w + tr.box.w));

  function judge(tr) {
    let r = identifyIn(tr.d, roster, opts.self, { anyPerson: opts.anyPerson });
    if (!opts.anyPerson && r.slot != null && r.score < (r.slot === tr.slot ? KEEP_MIN : NEW_MIN)) r = { slot: null, conf: 0, why: 'stranger', score: r.score };
    if (tr.slot === undefined || r.slot === tr.slot) { tr.slot = r.slot; tr.confidence = r.conf; tr.why = r.why; tr.votes = 0; tr.score = r.score; return; }
    // 한 번 어긋났다고 사람이 바뀌지 않습니다. 모르는 사람 → 아는 사람도 확실할 때만 바로.
    tr.votes++;
    const need = opts.anyPerson ? 1 : r.slot == null ? 3 : tr.slot == null ? (r.conf === 1 ? 2 : 3) : 4;
    if (tr.votes >= need) { tr.slot = r.slot; tr.confidence = r.conf; tr.why = r.why; tr.votes = 0; tr.score = r.score; }
  }
  // 한 사람은 한 곳에만 있습니다. 같은 자리로 둘이 보이면 훨씬 덜 닮은 쪽은 모르는 사람입니다.
  function settle() {
    if (opts.anyPerson) return;
    for (const a of tracks) for (const b of tracks) {
      if (a.id >= b.id || a.slot == null || a.slot !== b.slot || a.hidden || b.hidden) continue;
      const gap = (a.score || 0) - (b.score || 0);
      if (Math.abs(gap) < 0.06) continue;
      const loser = gap > 0 ? b : a;
      loser.slot = null; loser.confidence = 0; loser.why = 'stranger'; loser.votes = 0;
    }
  }

  // 새 장면마다. cam: 카메라가 돈 만큼, move(box, full, guess, front): 상자 움직임(없으면 null). 단위는 상자와 같은 좌표
  // span: 지난번 잰 뒤 지난 장면 수. 사이 장면을 glide 로 넘겼으면 그 짐작을 물리고 실제로 잰 값으로 바꿉니다.
  function advance(now, cam, move, span = 1) {
    for (const tr of tracks) {
      if (tr.gx || tr.gy) { tr.box.x -= tr.gx; tr.box.y -= tr.gy; tr.gx = tr.gy = 0; }
      const guess = { dx: cam.dx + tr.vx * span, dy: cam.dy + tr.vy * span };
      const m = tr.hidden ? null : move(tr.box, full(tr.box), guess, inFront(tr).map((o) => o.box));
      const ok = m && m.q > 0.3;
      tr.solid = Boolean(ok);
      if (ok) {
        const s = 1 + (m.s - 1) * 0.7, b = tr.box;
        b.x = m.cx + (b.x - m.cx) * s + m.dx; b.y = m.cy + (b.y - m.cy) * s + m.dy; b.w *= s; b.h *= s; b.tall *= s;
        tr.vx += ((m.dx - cam.dx) / span - tr.vx) * 0.35; tr.vy += ((m.dy - cam.dy) / span - tr.vy) * 0.2;
        if (tr.miss < 3 && now - tr.found < AIM_MS) tr.seen = now;
      } else { tr.box.x += guess.dx; tr.box.y += guess.dy; tr.vx *= 0.94; tr.vy *= 0.8; }
    }
    prune(now);
  }
  // 재지 않고 넘기는 장면: 지금까지의 속도로만 옮깁니다. cam: 한 장면에 카메라가 돈 만큼(짐작)
  function glide(cam) {
    for (const tr of tracks) { const x = cam.dx + tr.vx, y = cam.dy + tr.vy; tr.box.x += x; tr.box.y += y; tr.gx = (tr.gx || 0) + x; tr.gy = (tr.gy || 0) + y; }
  }
  function prune(now) {
    tracks = tracks.filter((tr) => {
      tr.hidden = now - tr.seen > (tr.miss < 2 ? 320 : 200);
      const b = tr.box, off = b.x + b.w < 0 || b.x > W || b.y > H || b.y + b.h < 0;
      return now - tr.found < (off ? 250 : HIDE_MS) && (tr.hits > 1 || tr.shaky || !tr.hidden);
    });
  }
  // 화면이 한참 멈칫한 뒤: 그 사이 얼마나 움직였는지 모르니 다음 검출에 바로 맞추고, 그때까지는 자리를 믿지 않습니다(tr.shaky).
  function jolt() { for (const tr of tracks) { tr.hits = Math.min(tr.hits, 1); tr.vx = tr.vy = 0; tr.shaky = true; } }
  // 검출을 시작한 순간의 상자를 기억해 두면, 늦게 온 결과를 그 뒤 움직인 만큼 옮겨 적용할 수 있습니다.
  const snapshot = () => new Map(tracks.map((tr) => [tr.id, copy(tr.box)]));

  // boxes: 검출, at: snapshot() 결과, look(box): 특징값 { d, cu, cl }
  function observe(boxes, at, look, now) {
    const found = boxes.filter((b) => b.w >= 10 && b.h >= 28).sort((a, b) => b.score - a.score);
    // 같은 사람을 상반신·전신으로 두 번 찾은 것은 하나로
    const kept = [];
    for (const b of found) if (!kept.some((k) => iou(k, b) > 0.6 || (cover(k, b) > 0.88 && Math.abs(k.x + k.w / 2 - b.x - b.w / 2) < 0.22 * Math.max(k.w, b.w) && Math.abs(k.y - b.y) < 0.12 * Math.max(k.h, b.h)))) kept.push(b);
    const views = kept.map((b) => look(b));
    const pairs = [];
    for (const tr of tracks) {
      const s = at.get(tr.id) || tr.box;
      kept.forEach((b, i) => {
        const far = Math.hypot(b.x + b.w / 2 - s.x - s.w / 2, (b.y - s.y) * 0.6) / Math.max(b.w, s.w), v = iou(s, body(b));
        if (v < 0.12 && far > (tr.hidden ? 1.1 : 0.6)) return;
        const like = views[i] && tr.d ? similarity(views[i].d, tr.d) : 0.7;
        if (like < 0.5 && tr.hist.length > 2) { if (v > 0.4) tr.blocked = true; return; }
        const grow = Math.abs(Math.log(b.h / s.h));
        pairs.push({ tr, i, v: v * 0.55 + like * 0.6 - far * 0.18 - grow * 0.12 - (tr.hidden ? 0.05 : 0) });
      });
    }
    pairs.sort((a, b) => b.v - a.v);
    const used = new Set(), done = new Set();
    // 같은 자리에 전혀 다른 옷이 보이면 그 사람은 가려진 것입니다. 상자를 넘겨주지 않습니다.
    for (const p of pairs) {
      if (used.has(p.i) || done.has(p.tr) || p.v < 0.3) continue;
      used.add(p.i); done.add(p.tr);
      correct(p.tr, kept[p.i], at.get(p.tr.id), now);
      // 다리가 가린 사람은 기억한 키로 몸통 자리를 다시 짚습니다.
      const b = kept[p.i], tall = p.tr.box.tall;
      p.tr.next = tall > b.h * 1.16 ? look({ ...b, tall }) : views[p.i]; p.tr.raw = b;
    }
    for (const tr of tracks) { if (!done.has(tr)) tr.miss += tr.blocked ? 3 : 1; tr.blocked = false; }
    kept.forEach((b, i) => {
      if (used.has(i)) return;
      // 이미 아는 사람의 조각이면 새 사람으로 세지 않습니다.
      if ([...done].some((tr) => cover(at.get(tr.id) || tr.box, b) > 0.8 && views[i] && tr.d && similarity(views[i].d, tr.d) > 0.8)) return;
      const tr = { id: nextId++, box: body(b), vx: 0, vy: 0, hits: 1, miss: 0, short: 0, odd: 0, seen: now, found: now, hist: [], votes: 0, confidence: 0, why: null, hidden: false, next: views[i], raw: b };
      tracks.push(tr);
    });
    for (const tr of tracks) {
      if (!tr.next) { if (tr.slot === undefined) judge(tr); continue; }
      const seen = tr.next, raw = tr.raw;
      tr.next = tr.raw = null;
      // 앞사람에게 몸통이 가렸으면 그 옷 색을 배우지 않습니다.
      const torso = regions(raw, W, H).torso;
      if (tr.d && kept.some((o) => o !== raw && o.y + o.h > raw.y + raw.h && inter(o, torso) > 0.12 * area(torso))) continue;
      if (!seen) continue;
      tr.sight = seen; tr.sightAt = now;
      // 갑자기 다른 옷으로 보이면 한 번은 넘기고, 이어지면 다른 사람으로 보고 처음부터 다시 알아봅니다.
      if (tr.hist.length > 2 && similarity(seen.d, tr.d) < 0.72) {
        if (++tr.odd < 2) continue;
        tr.hist = []; tr.slot = undefined; tr.votes = 0;
      }
      tr.odd = 0;
      tr.hist.push(seen.d); if (tr.hist.length > 4) tr.hist.shift();
      tr.d = averageDescriptors(tr.hist); tr.cu = seen.cu; tr.cl = seen.cl;
      judge(tr);
    }
    settle();
    onIdentity(tracks);
  }
  // 걸을 때마다 벌어지는 다리·팔에 맞춰 상자가 숨 쉬지 않게 몸통 폭만 씁니다.
  function body(b) {
    const f = full(b), w = Math.min(b.w, 0.34 * f);
    return { x: b.x + (b.w - w) / 2, y: b.y, w, h: b.h, tall: f };
  }
  function correct(tr, seen, snap, now) {
    const b = body(seen);
    const s = snap || tr.box, c = tr.box;
    const back = tr.hidden || tr.hits < 2 || now - tr.found > 500;
    const off = Math.hypot(b.x + b.w / 2 - s.x - s.w / 2, b.y - s.y) / s.w;
    // 작은 어긋남은 걸음에 따른 검출 흔들림이라 천천히, 크게 어긋나면 빨리 따라갑니다.
    const kp = back ? 1 : tr.hits < 5 ? 0.85 : tr.solid ? Math.min(0.55, 0.2 + off * 0.9) : 0.75, ks = back ? 1 : 0.32;
    const grow = c.h / s.h; // 검출하는 동안 커진 만큼
    const w = c.w + (b.w * grow - c.w) * ks, h = c.h + (b.h * grow - c.h) * ks;
    // 가운데와 머리 끝을 맞춥니다(발은 자주 가려집니다).
    const ex = (b.x + b.w / 2 - s.x - s.w / 2) * kp, ey = (b.y - s.y) * kp;
    const mx = c.x + c.w / 2 + ex, top = c.y + ey;
    if (back && tr.hidden) tr.vx = tr.vy = 0;
    // 발이 가려 짧아진 것인지 정말 멀어진 것인지: 머리 자리와 폭이 그대로면 가려진 것입니다.
    let tall = c.tall || h;
    const seenTall = b.tall * grow;
    if (back || seenTall > tall * 0.86) { tall += (seenTall - tall) * (back ? 1 : 0.35); tr.short = 0; }
    else if (++tr.short > 14) tall += (seenTall - tall) * 0.1;
    tr.box = { x: mx - w / 2, y: top, w, h, tall };
    tr.hits++; tr.miss = 0; tr.found = now; tr.seen = now; tr.hidden = false; tr.shaky = false;
  }
  return {
    advance, glide, snapshot, observe, prune, inFront, alone, jolt,
    size(w, h) { if (w !== W || h !== H) { W = w; H = h; tracks = []; } },
    setRoster(list, o) {
      // 상태만 바뀐 명단(맞을 때마다 옵니다)으로는 이미 알아본 사람을 다시 묻지 않습니다.
      const key = JSON.stringify([o.self, o.anyPerson, list.map((p) => [p.slot, Boolean(p.d)])]);
      roster = list; opts = o;
      if (key === rosterKey) return;
      rosterKey = key;
      for (const tr of tracks) { tr.slot = undefined; judge(tr); }
      settle();
    },
    clear() { tracks = []; },
    get all() { return tracks; },
    get tracks() { return tracks.filter((tr) => !tr.hidden); }
  };
}
