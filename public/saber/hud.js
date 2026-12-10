// 화면 분할 HUD: 칸마다 선수 배지(점수·체력·연속 막기), 웨이브 표시, 판정 글자, 득점 알림, 피격 번쩍임,
// 슬로우 연출(비네트·채도), 화면 밖에서 충전 중인 드론 방향 화살표, 쓰러짐/끝 배너. 글자 크기는 칸 크기에 맞춰 줄어듭니다.
// 로봇 검투에서는 로봇 체력 띠, 공격 예고(방향 화살표 + 남은 시간), 빈틈 시간, 칼 부딪힘 번쩍임, 피해 숫자를 더 그립니다.

import { t as tr } from '/common/i18n.js';

function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const HP_SEG = 10;
// 로봇 공격 예고 그림: 왼쪽·오른쪽은 그쪽 가장자리를 가리키는 겹화살, 위는 위쪽 겹화살, 찌르기는 과녁
const WARN_ICON = {
  left: '<svg viewBox="0 0 64 64"><path d="M38 10L14 32l24 22"/><path d="M54 10L30 32l24 22"/></svg>',
  right: '<svg viewBox="0 0 64 64"><path d="M26 10l24 22-24 22"/><path d="M10 10l24 22-24 22"/></svg>',
  overhead: '<svg viewBox="0 0 64 64"><path d="M10 38L32 14l22 24"/><path d="M10 54L32 30l22 24"/></svg>',
  thrust: '<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="24"/><circle cx="32" cy="32" r="13"/><circle cx="32" cy="32" r="3.5" class="dot"/></svg>'
};

export function createHud(root) {
  let key = '';
  let cells = [];

  function playerCell(v) {
    const c = el('div', 'vp');
    c.style.setProperty('--c', v.color);
    const fx = el('div', 'fx');
    const hurt = el('div', 'hurt');
    const arrows = el('div', 'arrows');
    const arrowEls = [];
    for (let k = 0; k < 6; k++) {
      const a = el('div', 'arrow', '<i></i>');
      arrows.appendChild(a);
      arrowEls.push(a);
    }
    const badge = el('div', 'badge');
    let segs = '';
    for (let k = 0; k < HP_SEG; k++) segs += '<i></i>';
    badge.style.setProperty('--away', JSON.stringify(tr('연결 끊김'))); // CSS ::after 가 쓰는 번역 글자
    badge.innerHTML =
      `<div class="who">${esc(v.name)}</div>` +
      '<div class="sc"><b class="score">0</b><span>점</span></div>' +
      `<div class="hp"><div class="hp-k">체력</div><div class="hp-bar">${segs}</div></div>` +
      '<div class="streak"><b>0</b><span>연속</span></div>';
    const wave = el('div', 'wave', '<span>WAVE <b class="wn">1</b></span><b class="tm">1:30</b>');
    const slow = el('div', 'slowtag', '<i></i>SLOW');
    const call = el('div', 'call', '<b></b><span></span>');
    const toast = el('div', 'toast', '<b></b><span></span>');
    const banner = el('div', 'banner', '<b></b><span></span><em></em>');
    const note = el('div', 'note');
    const hint = el('div', 'guide');
    // 로봇 검투: 로봇 체력, 공격 예고, 빈틈(베기) 시간, 칼 부딪힘 번쩍, 피해 숫자
    const rhp = el('div', 'rhp', '<div class="rhp-top"><span class="rhp-n"></span><span class="rhp-lv"></span><b class="rhp-v"></b></div>' +
      '<div class="rhp-bar"><i class="g"></i><i class="f"></i><s></s><s></s><s></s></div>');
    const warn = el('div', 'warn', '<div class="w-ic"></div><div class="w-tx"><b></b><span></span></div><div class="w-bar"><i></i></div><em class="w-cb"></em>');
    const open = el('div', 'openx', '<b>지금 베기!</b><span></span><div class="o-bar"><i></i></div><div class="o-pips"></div>');
    const clash = el('div', 'clashfx');
    const dmg = el('div', 'dmgs');
    c.append(fx, hurt, clash, arrows, badge, wave, rhp, warn, open, dmg, slow, call, toast, banner, note, hint);
    return {
      el: c, kind: 'player', fx, hurt, arrowEls, badge, wave, slow, call, toast, banner, note, hint, rhp, warn, open, clash, dmg,
      score: badge.querySelector('.score'), segs: [...badge.querySelectorAll('.hp-bar i')], streak: badge.querySelector('.streak'),
      timers: {}, last: {}
    };
  }
  function overviewCell() {
    const c = el('div', 'vp ov');
    const tag = el('div', 'ov-tag', '<i></i>TRAINING HALL');
    const boards = el('div', 'ov-boards');
    c.append(tag, boards);
    return { el: c, kind: 'overview', boards, last: '' };
  }

  // 한 공간(5~10명): 화면 하나. 위쪽에 시간·난이도, 양옆 위에 점수판 두 줄, 선수 머리 위에 이름표(체력·예고·알림)
  function arenaCell() {
    const c = el('div', 'vp ar');
    const top = el('div', 'ar-top', '<span class="ar-lv"></span><b class="ar-tm"></b><span class="ar-wv"></span>');
    const left = el('div', 'ar-board l');
    const right = el('div', 'ar-board r');
    const tags = el('div', 'ar-tags');
    const call = el('div', 'ar-call', '<b></b><span></span>');
    c.append(tags, top, left, right, call);
    return { el: c, kind: 'arena', top, left, right, tags, call, tagEls: new Map(), last: {}, timers: {} };
  }
  function arenaTag(c, key) {
    let t = c.tagEls.get(key);
    if (t) return t;
    const e = el('div', 'tg', '<div class="tg-w"></div><b class="tg-n"></b><div class="tg-hp"><i></i></div><div class="tg-rhp"><i></i></div><div class="tg-pops"></div>');
    c.tags.appendChild(e);
    t = { e, n: e.querySelector('.tg-n'), hp: e.querySelector('.tg-hp i'), rhp: e.querySelector('.tg-rhp'), rhpI: e.querySelector('.tg-rhp i'),
      w: e.querySelector('.tg-w'), pops: e.querySelector('.tg-pops'), last: {} };
    c.tagEls.set(key, t);
    return t;
  }
  const arenaOf = () => cells.find((c) => c.kind === 'arena') || null;

  function layout(views) {
    const k = views.map((v) => `${v.kind}:${v.slot ?? ''}:${v.color ?? ''}`).join('|');
    if (k !== key) {
      key = k;
      root.innerHTML = '';
      cells = views.map((v) => (v.kind === 'overview' ? overviewCell() : v.kind === 'arena' ? arenaCell() : playerCell(v)));
      for (const c of cells) root.appendChild(c.el);
    }
    views.forEach((v, i) => {
      const s = cells[i].el.style;
      s.left = `${v.x}px`;
      s.top = `${v.y}px`;
      s.width = `${v.w}px`;
      s.height = `${v.h}px`;
      cells[i].el.classList.toggle('split', views.length > 1);
      cells[i].el.classList.toggle('duel', Boolean(v.duel));
    });
  }

  const cell = (i) => cells[i];
  const isP = (c) => c && c.kind === 'player';
  function setText(e, t) {
    if (e.textContent !== t) e.textContent = t;
  }
  function flashOn(c, part, ms) {
    const e = c[part];
    e.classList.remove('on');
    void e.offsetWidth;
    e.classList.add('on');
    clearTimeout(c.timers[part]);
    if (ms) c.timers[part] = setTimeout(() => e.classList.remove('on'), ms);
  }

  return {
    layout,
    clear() {
      key = '';
      cells = [];
      root.innerHTML = '';
    },
    /** s: { score, hp(0~100), streak, wave, time('1:23'), urgent, away, down, tag?('DUEL' 처럼 WAVE 대신 쓸 글자) } */
    player(i, s) {
      const c = cell(i);
      if (!isP(c)) return;
      const k = `${s.score}|${Math.ceil(s.hp)}|${s.streak}|${s.wave}|${s.time}|${s.urgent}|${s.away}|${s.down}|${s.tag || ''}`;
      if (c.last.k === k) return;
      const prev = c.last.s;
      c.last.k = k;
      c.last.s = { ...s };
      setText(c.score, s.score.toLocaleString('ko-KR'));
      if (prev && prev.score !== s.score) {
        c.score.classList.remove('bump');
        void c.score.offsetWidth;
        c.score.classList.add('bump');
      }
      const lit = Math.ceil((Math.max(0, s.hp) / 100) * HP_SEG);
      c.segs.forEach((e, n) => {
        e.className = n < lit ? (lit <= 3 ? 'on low' : 'on') : '';
      });
      if (prev && s.hp < prev.hp) {
        const bar = c.badge.querySelector('.hp');
        bar.classList.remove('shake');
        void bar.offsetWidth;
        bar.classList.add('shake');
      }
      c.streak.querySelector('b').textContent = String(s.streak);
      c.streak.classList.toggle('on', s.streak >= 3);
      if (s.tag) setText(c.wave.querySelector('span'), s.tag);
      else if (!c.wave.querySelector('.wn')) c.wave.querySelector('span').innerHTML = 'WAVE <b class="wn">1</b>';
      if (c.wave.querySelector('.wn')) setText(c.wave.querySelector('.wn'), String(s.wave));
      setText(c.wave.querySelector('.tm'), s.time || '');
      c.wave.classList.toggle('urgent', Boolean(s.urgent));
      c.badge.classList.toggle('away', Boolean(s.away));
      c.el.classList.toggle('down', Boolean(s.down));
    },
    callout(i, main, sub, cls, ms = 1100) {
      const c = cell(i);
      if (!isP(c)) return;
      c.call.className = `call ${cls || ''}`;
      c.call.querySelector('b').textContent = main;
      c.call.querySelector('span').textContent = sub || '';
      flashOn(c, 'call', ms);
    },
    toast(i, main, sub, cls, ms = 1500) {
      const c = cell(i);
      if (!isP(c)) return;
      c.toast.className = `toast ${cls || ''}`;
      c.toast.querySelector('b').textContent = main;
      c.toast.querySelector('span').textContent = sub || '';
      flashOn(c, 'toast', ms);
    },
    banner(i, main, sub, extra, cls) {
      const c = cell(i);
      if (!isP(c)) return;
      if (!main) {
        c.banner.classList.remove('on');
        return;
      }
      c.banner.className = `banner ${cls || ''}`;
      c.banner.querySelector('b').textContent = main;
      c.banner.querySelector('span').textContent = sub || '';
      c.banner.querySelector('em').textContent = extra || '';
      void c.banner.offsetWidth;
      c.banner.classList.add('on');
    },
    note(i, text, ms = 1800) {
      const c = cell(i);
      if (!isP(c) || !text) return;
      c.note.textContent = text;
      flashOn(c, 'note', ms);
    },
    // 계속 떠 있는 안내(빈 글자면 숨김)
    hint(i, text) {
      const c = cell(i);
      if (!isP(c) || c.last.hint === text) return;
      c.last.hint = text;
      if (text) c.hint.textContent = text;
      c.hint.classList.toggle('on', Boolean(text));
    },
    wave(i) {
      const c = cell(i);
      if (!isP(c)) return;
      flashOn(c, 'wave', 1600);
    },
    hurt(i) {
      const c = cell(i);
      if (!isP(c)) return;
      flashOn(c, 'hurt', 420);
    },
    // 슬로우 연출 세기(0~1)
    slow(i, amt) {
      const c = cell(i);
      if (!isP(c)) return;
      const a = Math.round(amt * 100) / 100;
      if (c.last.slow === a) return;
      c.last.slow = a;
      c.fx.style.opacity = String(a);
      c.slow.classList.toggle('on', a > 0.35);
    },
    /** list: [{ x, y, ang(라디안, 화면 기준), hot(0~1) }] — 칸 가장자리 위치 */
    arrows(i, list) {
      const c = cell(i);
      if (!isP(c)) return;
      c.arrowEls.forEach((a, n) => {
        const it = list[n];
        if (!it) {
          if (a.style.display !== 'none') a.style.display = 'none';
          return;
        }
        a.style.display = '';
        a.style.transform = `translate(${it.x.toFixed(0)}px, ${it.y.toFixed(0)}px) rotate(${it.ang.toFixed(3)}rad)`;
        a.classList.toggle('hot', it.hot > 0.6);
      });
    },
    /**
     * 로봇 검투 표시. st 가 없으면 모두 숨깁니다.
     * st: { name, hp, max, ghost, level('쉬움'…), warn(left|right|overhead|thrust|null), main, sub, prog(0~1), hitNow,
     *       comboN, combo, open(bool), openK(0~1), hits, maxHits }
     */
    duel(i, st) {
      const c = cell(i);
      if (!isP(c)) return;
      if (!st) {
        if (c.last.duel) {
          c.last.duel = null;
          c.rhp.classList.remove('on');
          c.warn.classList.remove('on');
          c.open.classList.remove('on');
        }
        return;
      }
      c.last.duel = st;
      c.rhp.classList.add('on');
      const pct = Math.max(0, st.hp / st.max) * 100;
      const g = Math.max(pct, Math.max(0, st.ghost / st.max) * 100);
      const L = c.last;
      if (L.rn !== st.name) {
        L.rn = st.name;
        c.rhp.querySelector('.rhp-n').textContent = st.name;
      }
      if (L.rlv !== st.level) {
        L.rlv = st.level;
        c.rhp.querySelector('.rhp-lv').textContent = st.level || '';
      }
      const v = String(Math.ceil(st.hp));
      if (L.rv !== v) {
        if (L.rv != null && Number(v) < Number(L.rv)) {
          c.rhp.classList.remove('hit');
          void c.rhp.offsetWidth;
          c.rhp.classList.add('hit');
        }
        L.rv = v;
        c.rhp.querySelector('.rhp-v').textContent = v;
        c.rhp.querySelector('.f').style.width = `${pct.toFixed(1)}%`;
        c.rhp.classList.toggle('low', pct <= 30);
      }
      c.rhp.querySelector('.g').style.width = `${g.toFixed(1)}%`;
      // 공격 예고
      const w = c.warn;
      if (st.warn) {
        if (L.wk !== st.warn || L.wid !== st.id) {
          L.wk = st.warn;
          L.wid = st.id;
          w.className = `warn on ${st.warn}`;
          w.querySelector('.w-ic').innerHTML = WARN_ICON[st.warn] || '';
          w.querySelector('b').textContent = st.main || '';
          w.querySelector('span').textContent = st.sub || '';
          void w.offsetWidth;
          w.classList.add('pop');
        }
        w.classList.toggle('now', Boolean(st.hitNow));
        w.querySelector('.w-bar i').style.transform = `scaleX(${Math.max(0, Math.min(1, st.prog)).toFixed(3)})`;
        const cb = st.combo > 1 ? tr('연속 {n}/{c}', { n: st.comboN + 1, c: st.combo }) : '';
        if (L.cb !== cb) {
          L.cb = cb;
          w.querySelector('.w-cb').textContent = cb;
        }
      } else if (L.wk) {
        L.wk = null;
        w.classList.remove('on', 'pop', 'now');
      }
      // 빈틈(베기)
      const o = c.open;
      if (st.open) {
        if (!o.classList.contains('on')) {
          o.classList.add('on');
          L.pips = -1;
        }
        o.querySelector('.o-bar i').style.transform = `scaleX(${Math.max(0, Math.min(1, st.openK)).toFixed(3)})`;
        const pk = `${st.hits}/${st.maxHits}`;
        if (L.pips !== pk) {
          L.pips = pk;
          let h = '';
          for (let n = 0; n < st.maxHits; n++) h += `<i class="${n < st.hits ? 'on' : ''}"></i>`;
          o.querySelector('.o-pips').innerHTML = h;
        }
      } else if (o.classList.contains('on')) o.classList.remove('on');
    },
    /** 순간 효과: 'clash'(칼끼리 부딪힘 번쩍), 'dmg'(로봇 피해 숫자 {dmg, hits}) */
    fx(i, kind, data = {}) {
      const c = cell(i);
      if (!isP(c)) return;
      if (kind === 'clash') {
        flashOn(c, 'clash', 380);
        return;
      }
      if (kind === 'dmg') {
        const n = el('b', `dmg h${Math.min(3, data.hits || 1)}`, `-${Math.round(data.dmg || 0)}`);
        // 로봇 가슴 근처(칸 가운데 조금 위)에서 떠오릅니다.
        n.style.left = `${50 + (Math.random() - 0.5) * 16}%`;
        n.style.top = `${48 + (Math.random() - 0.5) * 8}%`;
        c.dmg.appendChild(n);
        setTimeout(() => n.remove(), 1000);
      }
    },
    /**
     * 한 공간 화면. s: { time, urgent, level('어려움 · 10P'), wave(숫자 또는 null),
     *   rows: [{ key, name, color, score, hp, down, rhp? }],
     *   tags: [{ key, x, y, show, name, color, hp, down, away, warn(left|right|overhead|thrust|null), open, rhp? }] }
     */
    arena(i, s) {
      const c = cell(i);
      if (!c || c.kind !== 'arena') return;
      const L = c.last;
      if (L.level !== s.level) { L.level = s.level; c.top.querySelector('.ar-lv').textContent = s.level || ''; }
      if (L.time !== s.time) { L.time = s.time; c.top.querySelector('.ar-tm').textContent = s.time || ''; }
      const wv = s.wave ? `WAVE ${s.wave}` : '';
      if (L.wave !== wv) { L.wave = wv; c.top.querySelector('.ar-wv').textContent = wv; }
      c.top.classList.toggle('urgent', Boolean(s.urgent));
      // 점수판: 앞 절반은 왼쪽, 나머지는 오른쪽
      const half = Math.ceil(s.rows.length / 2);
      const row = (r) => `<div class="ovr${r.down ? ' down' : ''}"><i style="background:${r.color}"></i><span class="n" style="color:${r.color}">${esc(r.name)}</span>` +
        `<b>${r.score.toLocaleString('ko-KR')}</b><span class="hpm"><span style="width:${Math.max(0, r.hp)}%;background:${r.color}"></span></span>` +
        (r.rhp != null ? `<span class="hpm rob"><span style="width:${Math.max(0, r.rhp)}%"></span></span>` : '') + '</div>';
      const lh = s.rows.slice(0, half).map(row).join('');
      const rh = s.rows.slice(half).map(row).join('');
      if (L.lh !== lh) { L.lh = lh; c.left.innerHTML = lh; }
      if (L.rh !== rh) { L.rh = rh; c.right.innerHTML = rh; }
      // 이름표
      const keep = new Set();
      for (const g of s.tags) {
        keep.add(g.key);
        const t = arenaTag(c, g.key);
        t.e.style.display = g.show ? '' : 'none';
        if (!g.show) continue;
        t.e.style.transform = `translate(${g.x.toFixed(0)}px, ${g.y.toFixed(0)}px) translate(-50%, -100%)`;
        const k = `${g.name}|${g.color}|${Math.ceil(g.hp)}|${g.down}|${g.away}|${g.warn || ''}|${g.open}|${g.rhp ?? ''}`;
        if (t.last.k === k) continue;
        t.last.k = k;
        t.e.style.setProperty('--c', g.color);
        if (t.n.textContent !== g.name) t.n.textContent = g.name;
        t.hp.style.width = `${Math.max(0, Math.min(100, g.hp))}%`;
        t.hp.classList.toggle('low', g.hp <= 30);
        t.rhp.style.display = g.rhp != null ? '' : 'none';
        if (g.rhp != null) t.rhpI.style.width = `${Math.max(0, g.rhp)}%`;
        t.e.classList.toggle('down', Boolean(g.down));
        t.e.classList.toggle('away', Boolean(g.away));
        t.e.classList.toggle('open', Boolean(g.open));
        const w = g.open ? 'open' : g.warn || '';
        if (t.last.w !== w) {
          t.last.w = w;
          t.w.innerHTML = g.open ? `<em>${esc(tr('지금 베기!'))}</em>` : g.warn ? WARN_ICON[g.warn] || '' : '';
          t.w.className = `tg-w ${w}`;
        }
      }
      for (const [key, t] of c.tagEls) {
        if (keep.has(key)) continue;
        t.e.remove();
        c.tagEls.delete(key);
      }
    },
    /** 한 공간: 그 사람 이름표 위로 떠오르는 짧은 글자(막기·격추·맞음 등) */
    pop(key, main, sub, cls, ms = 1000) {
      const c = arenaOf();
      if (!c || !main) return;
      const t = arenaTag(c, key);
      while (t.pops.children.length >= 2) t.pops.firstChild.remove();
      const n = el('div', `pp ${cls || ''}`, `<b>${esc(main)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}`);
      n.style.animationDuration = `${Math.max(600, ms)}ms`;
      t.pops.appendChild(n);
      setTimeout(() => n.remove(), Math.max(600, ms));
    },
    /** 한 공간: 맞았을 때 이름표가 붉게 번쩍 */
    tagHurt(key) {
      const c = arenaOf();
      if (!c) return;
      const t = arenaTag(c, key);
      t.e.classList.remove('hit');
      void t.e.offsetWidth;
      t.e.classList.add('hit');
    },
    /** 한 공간: 가운데 큰 글자(WAVE·시작 같은 모두에게 하는 말) */
    arenaCall(main, sub, cls, ms = 1500) {
      const c = arenaOf();
      if (!c) return;
      c.call.className = `ar-call ${cls || ''}`;
      c.call.querySelector('b').textContent = main;
      c.call.querySelector('span').textContent = sub || '';
      void c.call.offsetWidth;
      c.call.classList.add('on');
      clearTimeout(c.timers.call);
      c.timers.call = setTimeout(() => c.call.classList.remove('on'), ms);
    },
    overview(i, rows) {
      const c = cell(i);
      if (!c || c.kind !== 'overview') return;
      const html = rows
        .map((r) => `<div class="ovr${r.down ? ' down' : ''}"><i style="background:${r.color}"></i><span class="n" style="color:${r.color}">${esc(r.name)}</span>` +
          `<b>${r.score.toLocaleString('ko-KR')}</b><span class="hpm"><span style="width:${Math.max(0, r.hp)}%;background:${r.color}"></span></span>` +
          (r.rhp != null ? `<span class="hpm rob" title="로봇 체력"><span style="width:${Math.max(0, r.rhp)}%"></span></span>` : '') + '</div>')
        .join('');
      if (html !== c.last) {
        c.last = html;
        c.boards.innerHTML = html;
      }
    }
  };
}
