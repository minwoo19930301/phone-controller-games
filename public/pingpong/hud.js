// 중계 화면 HUD(화면 하나): 팀 점수판, 라켓 이름표, 타구 판정, 득점·합류 알림, 타이밍 링, 슬로우 모드 해제 알림.

function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function createHud(root) {
  let c = null;
  const timers = {};
  const tagEls = new Map();

  function build() {
    const box = el('div', 'vp');
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', 'ring');
    const [halo, outer, inner] = ['ring-halo', 'ring-o', 'ring-i'].map((cls) => {
      const e = document.createElementNS(svgNS, 'circle');
      e.setAttribute('class', cls);
      svg.append(e);
      return e;
    });
    const tags = el('div', 'tags');
    const bar = el('div', 'scorebar',
      '<div class="team a"><span></span><i class="dot-s"></i><b>0</b></div><i class="colon">:</i><div class="team z"><b>0</b><i class="dot-s"></i><span></span></div>');
    const sub = el('div', 'subline', '<span class="srv"></span><span class="slowtag"></span>');
    const top = el('div', 'hudtop');
    const note = el('div', 'note');
    top.append(bar, sub, note);
    const calls = [el('div', 'call left', '<b></b><span></span>'), el('div', 'call right', '<b></b><span></span>')];
    const toast = el('div', 'toast', '<b></b><span></span>');
    const joins = el('div', 'joins');
    const banner = el('div', 'banner', '<b></b><span></span>');
    const big = el('div', 'bigmsg', '<b></b><span></span>');
    const handtag = el('div', 'handtag');
    box.append(tags, svg, handtag, top, ...calls, toast, joins, banner, big);
    root.appendChild(box);
    c = { el: box, svg, halo, outer, inner, tags, bar, sub, note, calls, toast, joins, banner, big, handtag, last: {} };
  }
  const ui = () => c || (build(), c);

  function flashOn(e, id, ms) {
    e.classList.remove('on');
    void e.offsetWidth;
    e.classList.add('on');
    clearTimeout(timers[id]);
    if (ms) timers[id] = setTimeout(() => e.classList.remove('on'), ms);
  }
  const put = (e, b, span) => {
    e.querySelector('b').textContent = b;
    e.querySelector('span').textContent = span || '';
  };

  return {
    show(on) {
      ui().el.classList.toggle('hidden', !on);
    },
    clear() {
      for (const id of Object.values(timers)) clearTimeout(id);
      tagEls.clear();
      c = null;
      root.innerHTML = '';
    },
    score(s) {
      const u = ui();
      const k = JSON.stringify(s);
      if (u.last.score === k) return;
      const prev = u.last.obj;
      u.last.score = k;
      u.last.obj = s;
      const [a, z] = u.bar.querySelectorAll('.team');
      const fill = (e, name, color, n, serving, changed) => {
        e.style.setProperty('--c', color);
        e.querySelector('span').textContent = name;
        const b = e.querySelector('b');
        b.textContent = n;
        e.classList.toggle('serving', serving);
        if (changed) flashOn(b, `sc${color}`, 700);
      };
      fill(a, s.a, s.ca, s.s0, s.serve === 0, prev && prev.s0 !== s.s0);
      fill(z, s.b, s.cb, s.s1, s.serve === 1, prev && prev.s1 !== s.s1);
      u.sub.querySelector('.srv').textContent = s.server;
      u.sub.querySelector('.slowtag').textContent = s.slow;
    },
    tags(list) {
      const u = ui();
      const keep = new Set(list.map((x) => x.key));
      for (const [k, e] of tagEls) if (!keep.has(k)) {
        e.remove();
        tagEls.delete(k);
      }
      for (const x of list) {
        let e = tagEls.get(x.key);
        if (!e) {
          e = el('div', 'ptag');
          u.tags.appendChild(e);
          tagEls.set(x.key, e);
        }
        if (e.textContent !== x.name) e.textContent = x.name;
        e.style.setProperty('--c', x.color);
        e.style.setProperty('--team', x.team);
        e.classList.toggle('away', Boolean(x.away));
        e.style.transform = `translate(${x.x.toFixed(1)}px, ${x.y.toFixed(1)}px) translate(-50%, -100%)`;
      }
    },
    /** 타구 판정: 친 팀 쪽(0 왼쪽, 1 오른쪽)에 띄웁니다. */
    call(side, who, text, cls, ms = 1400) {
      const e = ui().calls[side];
      e.className = `call ${side ? 'right' : 'left'} ${cls || ''}`;
      put(e, who, text);
      flashOn(e, `call${side}`, ms);
    },
    note(text, ms = 1800) {
      const e = ui().note;
      e.textContent = text;
      flashOn(e, 'note', ms);
    },
    toast(title, sub, color, ms = 1700) {
      const e = ui().toast;
      e.style.setProperty('--c', color);
      put(e, title, sub);
      flashOn(e, 'toast', ms);
    },
    join(text, color, ms = 3200) {
      const e = el('div', 'join', esc(text));
      e.style.setProperty('--c', color);
      ui().joins.appendChild(e);
      setTimeout(() => e.remove(), ms);
    },
    banner(title, sub, color) {
      const e = ui().banner;
      e.style.setProperty('--c', color);
      put(e, title, sub);
      flashOn(e, 'banner', 0);
    },
    slowOff(title, sub, ms = 2400) {
      const e = ui().big;
      put(e, title, sub);
      flashOn(e, 'big', ms);
    },
    /**
     * 타이밍 링: 공 둘레에서 줄어들다가 이상적인 타점에 공 크기와 같아집니다.
     * r = { x, y, ball(공 반지름 px), R(지금 링 반지름 px), p(남은 비율 0~1), after(타점 지남), color, label, side } 또는 null
     */
    ring(r) {
      const u = ui();
      if (!r) {
        if (u.last.ring) {
          u.svg.classList.remove('on');
          u.handtag.classList.remove('on');
        }
        u.last.ring = false;
        return;
      }
      u.last.ring = true;
      u.el.style.setProperty('--c', r.color);
      u.svg.classList.add('on');
      u.svg.classList.toggle('late', Boolean(r.after));
      u.svg.classList.toggle('close', r.p < 0.18);
      const set = (e, rad) => {
        e.setAttribute('cx', r.x.toFixed(1));
        e.setAttribute('cy', r.y.toFixed(1));
        e.setAttribute('r', Math.max(1, rad).toFixed(1));
      };
      set(u.outer, r.R);
      set(u.halo, r.R);
      set(u.inner, r.ball + 2);
      // 칠 손 글씨: 링 바로 아래. side −1 = 왼쪽(백핸드) 화살표, +1 = 오른쪽
      if (r.label) {
        u.handtag.innerHTML = r.side < 0 ? `<i>←</i>${esc(r.label)}` : r.side > 0 ? `${esc(r.label)}<i>→</i>` : esc(r.label);
        u.handtag.style.transform = `translate(${r.x.toFixed(1)}px, ${(r.y + r.R + 10).toFixed(1)}px) translate(-50%, 0)`;
        u.handtag.classList.add('on');
      } else u.handtag.classList.remove('on');
    }
  };
}
