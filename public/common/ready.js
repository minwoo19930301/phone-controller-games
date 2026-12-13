// 모두 준비 표시: 큰 화면과 폰 모두에 붙는 작은 띠입니다.
// 게임 스크립트보다 먼저 불러서 io() 가 만드는 소켓에 'ready_state' 듣기를 붙입니다.
//
// 큰 화면에서는 "들어온 사람이 모두 준비를 눌러야 시작" 을 지킵니다.
// 서버는 폰의 start_game 을 모두 준비될 때까지 막아 두지만, 큰 화면의 Enter 는 게임 코드가 바로 시작해 버립니다.
// 그래서 대기실·결과 화면에서 폰이 한 대라도 들어와 있고 아직 모두 준비가 아니면 Enter 를 여기서 먼저 가로챕니다.
// 폰이 한 대도 없으면(봇·키보드 시험) Enter 는 그대로 통과합니다.
//
// 모두 준비가 되면 서버가 바로 시작하지 않고 몇 초(ready_state.startIn ms) 기다립니다. 그동안 이 띠가 남은 초를 셉니다.
// 그 사이 큰 화면 Enter 는 기다리지 않고 바로 시작합니다(서버에 ready_go → 같은 시작 길).
//
// 방 시간 제한(서버 ROOM_LIMITS)도 여기서 보여 줍니다.
//  room_closing { minutes, afterRound:true } → "이번 판이 끝나면 방이 닫혀요" 안내
//  room_closing { minutes, ms }               → "{n}초 뒤 이 방이 닫혀요" 경고
//  room_expired { minutes }                   → 전체 화면 안내. 큰 화면은 게임 고르는 화면으로 가는 버튼을 보여 줍니다.
// 시험용: 운영이 아닌 서버에서는 큰 화면 주소에 ?roomlimit=초 를 붙이면 제한 시간이 줄어듭니다.
(function () {
  const orig = window.io;
  if (!orig || orig.__ready) return;
  const isPhone = location.pathname.startsWith('/play');
  // 번역: 이 파일은 일반 스크립트라 import 를 못 씁니다. 번역 모듈(window.PCG.t)이 없으면 {이름} 자리만 채운 한국어를 씁니다.
  const T = (tpl, vars) => (window.PCG && typeof window.PCG.t === 'function' ? window.PCG.t(tpl, vars)
    : String(tpl).replace(/\{(\w+)\}/g, (all, k) => (vars && k in vars ? String(vars[k]) : all)));
  let bar = null;
  let mySlot = null;
  let last = null; // 마지막 ready_state
  let phase = 'lobby'; // 큰 화면이 보낸 마지막 game_state.phase
  let nagUntil = 0;
  let cdEnd = 0; // 카운트다운이 끝나는 시각(이 기기 시계). 0 이면 세는 중 아님
  let cdTimer = null;
  let sock = null; // io() 가 만든 소켓(큰 화면 Enter → ready_go)
  let expired = false;
  const counting = () => Boolean(cdEnd) && cdEnd > Date.now() && last && last.need > 0;
  function ensure() {
    if (bar) return bar;
    bar = document.createElement('div');
    bar.id = 'readyBar';
    bar.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);z-index:9999;pointer-events:none;' +
      'font:600 ' + (isPhone ? '15px' : '20px') + '/1.3 Pretendard,system-ui,sans-serif;color:#fff;' +
      'background:rgba(10,14,22,.82);border-radius:999px;padding:' + (isPhone ? '8px 16px' : '10px 22px') + ';' +
      (isPhone ? 'bottom:16px;' : 'top:18px;') + 'display:none;box-shadow:0 6px 24px rgba(0,0,0,.35);transition:box-shadow .2s;' +
      // 폰은 좁아서(10명이면 자리 표시만 한 줄) 줄을 바꿔 다 보이게 합니다.
      (isPhone ? 'white-space:normal;width:max-content;max-width:calc(100vw - 24px);text-align:center;border-radius:18px;line-height:1.6' : 'white-space:nowrap');
    document.body.appendChild(bar);
    return bar;
  }
  const COLORS = { 1: '#ff5a5f', 2: '#3ab4ff', 3: '#ffc93c', 4: '#5ee07a', 5: '#c77dff', 6: '#ff8fd1', 7: '#3ee6d6', 8: '#ff9b3d', 9: '#b6f03c', 10: '#f4f6fa', 11: '#88a5ff', 12: '#ff965f' };
  // 대기실·결과 화면만. 새 종목이 다른 단계 이름(곡 고르기 등)을 쓰면 game_state 에 waiting:true 를 같이 보내면 됩니다.
  let waitingFlag = false;
  const waiting = () => phase === 'lobby' || phase === 'over' || waitingFlag;
  const allReady = (st) => !st || !st.need || (st.ready && st.ready.length >= st.need);
  function show(st) {
    if (st && typeof st === 'object' && Array.isArray(st.players)) {
      last = st;
      cdEnd = st.startIn > 0 ? Date.now() + st.startIn : 0;
    }
    st = last;
    const b = ensure();
    clearTimeout(cdTimer);
    // 방이 닫히는 중(남은 초 안내)이거나 닫혔으면 준비 띠는 감춥니다.
    if (st?.hostStart || expired || (closeEnd && closeEnd > Date.now())) { b.style.display = 'none'; return; }
    // 카운트다운: 큰 화면과 폰 모두에 남은 초를 보여 줍니다.
    if (st && counting()) {
      const left = cdEnd - Date.now();
      b.innerHTML = T('{n}초 뒤 시작 · 더 들어올 사람 기다리는 중', { n: Math.max(1, Math.ceil(left / 1000)) }) + '&nbsp;&nbsp;' + dotsOf(st);
      b.style.boxShadow = '0 0 0 3px #5ee07a, 0 6px 24px rgba(0,0,0,.35)';
      b.style.display = 'block';
      cdTimer = setTimeout(show, Math.min(250, left + 20));
      return;
    }
    const nag = !isPhone && Date.now() < nagUntil;
    // 폰: 누군가 준비를 눌렀을 때만. 큰 화면: 대기 중이고 폰이 들어와 있으면 늘(아무도 안 눌렀어도) 보여 줍니다.
    const visible = st && st.need && !allReady(st) && (isPhone ? st.ready.length > 0 : waiting());
    if (!visible) { b.style.display = 'none'; return; }
    const dots = dotsOf(st);
    const mine = isPhone && mySlot != null && st.ready.includes(mySlot);
    let head;
    const cnt = { a: st.ready.length, b: st.need };
    if (isPhone) head = mine ? T('준비 완료 · 다른 사람 기다리는 중') : T('다른 사람이 준비했어요 · 준비를 누르세요');
    else if (nag) head = T('모두 준비해야 시작해요 · 준비 {a}/{b}', cnt);
    else head = T('준비 {a}/{b} · 폰에서 모두 준비를 누르면 시작', cnt);
    b.innerHTML = head + '&nbsp;&nbsp;' + dots;
    b.style.boxShadow = nag ? '0 0 0 3px #ffc93c, 0 6px 24px rgba(0,0,0,.35)' : '0 6px 24px rgba(0,0,0,.35)';
    b.style.display = 'block';
  }
  function dotsOf(st) {
    const away = st.away || [];
    return st.players.map((s) => {
      const on = st.ready.includes(s);
      const off = away.includes(s);
      return '<span style="display:inline-block;margin:0 3px;padding:1px 8px;border-radius:999px;' + (off ? 'opacity:.45;' : '') +
        (on ? 'background:' + COLORS[s] + ';color:#0b1420' : 'box-shadow:inset 0 0 0 1.5px ' + COLORS[s] + ';color:' + COLORS[s]) +
        '">' + s + 'P' + (off ? ' ' + T('끊김') : '') + '</span>';
    }).join('');
  }

  // ---------- 방 시간 제한 안내 ----------
  let note = null;
  let noteTimer = null;
  let closeEnd = 0;
  let noteMin = 15;
  function noteEl() {
    if (note) return note;
    note = document.createElement('div');
    note.id = 'roomLimitNote';
    note.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);z-index:9999;pointer-events:none;' +
      'font:700 ' + (isPhone ? '15px' : '22px') + '/1.3 Pretendard,system-ui,sans-serif;color:#0b1420;background:#ffc93c;' +
      'border-radius:999px;padding:' + (isPhone ? '8px 16px' : '12px 26px') + ';' + (isPhone ? 'top:14px;' : 'bottom:22px;') +
      'display:none;white-space:nowrap;box-shadow:0 6px 24px rgba(0,0,0,.35)';
    document.body.appendChild(note);
    return note;
  }
  function paintNote() {
    clearTimeout(noteTimer);
    const n = noteEl();
    if (expired) { n.style.display = 'none'; return; }
    if (closeEnd) {
      const left = closeEnd - Date.now();
      n.textContent = T('{n}초 뒤 이 방이 닫혀요', { n: Math.max(0, Math.ceil(left / 1000)) });
      n.style.background = '#ff5a5f';
      n.style.color = '#fff';
      n.style.display = 'block';
      if (left > 0) noteTimer = setTimeout(paintNote, Math.min(250, left + 20));
      return;
    }
    n.textContent = T('{m}분이 지났어요 · 이번 판이 끝나면 방이 닫혀요', { m: noteMin });
    n.style.display = 'block';
    noteTimer = setTimeout(() => { if (!closeEnd) n.style.display = 'none'; }, 10000);
  }
  function onClosing(p) {
    if (!p || expired) return;
    if (p.minutes) noteMin = p.minutes;
    if (p.ms > 0) closeEnd = Date.now() + p.ms;
    paintNote();
    show();
  }
  // 게임 고르는 화면(새 서버를 고르는 곳). 운영은 pages.dev 가 게임 화면을 같은 주소로 중계하므로(?srv=) 그 주소의 첫 화면입니다.
  const SELECTOR = 'https://phone-controller-games.pages.dev/';
  function selectorUrl() {
    try {
      if (new URLSearchParams(location.search).has('srv') || /\.pages\.dev$/.test(location.hostname) ||
        /(?:^|;\s*)pcg_srv=/.test(document.cookie)) return location.origin + '/';
      if (document.referrer) {
        const r = new URL(document.referrer);
        if (r.protocol === 'https:' && /\.pages\.dev$/.test(r.hostname)) return r.origin + '/';
      }
      // 내 컴퓨터·사내망에서 돌리는 서버는 그 서버의 첫 화면으로 갑니다.
      if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])|\.local(host)?$/.test(location.hostname)) return location.origin + '/';
    } catch (e) {}
    return SELECTOR;
  }
  function onExpired(p) {
    if (expired) return;
    expired = true;
    const m = (p && p.minutes) || noteMin;
    clearTimeout(cdTimer);
    if (bar) bar.style.display = 'none';
    paintNote();
    const o = document.createElement('div');
    o.id = 'roomExpired';
    o.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;align-items:center;justify-content:center;' +
      'gap:' + (isPhone ? '14px' : '26px') + ';padding:24px;box-sizing:border-box;text-align:center;background:rgba(8,11,18,.95);color:#fff;' +
      'font-family:Pretendard,system-ui,sans-serif;';
    const h = document.createElement('div');
    h.style.cssText = 'font-weight:800;font-size:' + (isPhone ? '24px' : '52px') + ';line-height:1.25;word-break:keep-all';
    const sub = document.createElement('div');
    sub.style.cssText = 'font-weight:500;font-size:' + (isPhone ? '17px' : '28px') + ';opacity:.85;word-break:keep-all';
    o.append(h, sub);
    if (isPhone) {
      h.textContent = T('{m}분이 지나 방이 닫혔어요', { m });
      sub.textContent = T('큰 화면을 봐 주세요');
    } else {
      h.textContent = T('{m}분이 지나 이 방은 닫혀요', { m });
      sub.textContent = T('새 방으로 다시 시작해 주세요');
      const go = document.createElement('button');
      go.type = 'button';
      go.textContent = T('게임 고르는 화면으로');
      go.style.cssText = 'margin-top:12px;font:800 34px/1 Pretendard,system-ui,sans-serif;color:#0b1420;background:#ffc93c;border:0;' +
        'border-radius:999px;padding:26px 56px;cursor:pointer;box-shadow:0 10px 36px rgba(0,0,0,.45)';
      go.addEventListener('click', () => { location.href = selectorUrl(); });
      const here = document.createElement('button');
      here.type = 'button';
      here.textContent = T('이 서버에서 새 방 열기');
      here.style.cssText = 'font:500 20px/1 Pretendard,system-ui,sans-serif;color:#cfd6e4;background:none;border:0;text-decoration:underline;cursor:pointer;padding:8px';
      here.addEventListener('click', () => location.reload());
      o.append(go, here);
      setTimeout(() => { try { go.focus(); } catch (e) {} }, 50);
    }
    document.body.appendChild(o);
    // 소켓을 닫아 자동 재접속으로 같은 방을 다시 열지 않게 합니다(새로고침하면 서버가 새 코드로 새 방을 줍니다).
    setTimeout(() => { try { sock && sock.disconnect(); } catch (e) {} }, 300);
  }
  if (!isPhone) {
    // 게임 코드의 keydown 보다 먼저 받도록 window 캡처 단계에 붙입니다.
    window.addEventListener('keydown', (e) => {
      // 방이 닫힌 뒤에는 게임이 키를 받지 않게 막습니다(Enter 는 안내 화면의 버튼).
      if (expired) {
        // 게임에는 어떤 키도 넘기지 않습니다. 기본 동작(Tab 이동, 새로 고침 단축키)은 그대로 둡니다.
        e.stopImmediatePropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          if (!e.repeat) location.href = selectorUrl();
        }
        return;
      }
      if (e.key !== 'Enter') return;
      // 카운트다운 중 Enter: 게임이 직접 시작하면 서버 카운트다운과 두 번 시작되므로, 서버에 바로 시작을 부탁합니다.
      if (counting()) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (sock) sock.emit('ready_go');
        return;
      }
      if (!waiting() || allReady(last)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      nagUntil = Date.now() + 2500;
      show();
      setTimeout(show, 2600);
    }, true);
  }
  // 언어를 바꾸면(새로 고침 없이) 띠를 다시 씁니다.
  window.addEventListener('pcg-langchange', () => { try { show(); } catch (e) {} });
  function wrap(...a) {
    const s = orig(...a);
    try {
      sock = s;
      s.on('ready_state', show);
      s.on('room_closing', onClosing);
      s.on('room_expired', onExpired);
      s.on('assigned', (d) => { if (d && d.slot != null) mySlot = Number(d.slot); });
      if (!isPhone) {
        // A remote ready can start playback only if this display already has permission.
        let inCountdown = false;
        const requestAudio = countdown => window.dispatchEvent(new CustomEvent('pcg-room-audio', {detail:{countdown}}));
        s.on('ready_state', state => {
          const next = state?.startIn > 0;
          if (state?.need > 0) requestAudio(next && !inCountdown);
          inCountdown = next;
        });
        s.on('start_game', () => { inCountdown = false; requestAudio(false); });
        // 큰 화면이 폰들에게 보내는 game_state 를 엿봐서 지금이 대기실인지 경기 중인지 압니다.
        const emit = s.emit.bind(s);
        const q = new URLSearchParams(location.search);
        const limitSec = Number(q.get('roomlimit'));
        s.emit = (ev, msg, ...rest) => {
          // 시험용 시간 제한(서버가 운영이 아닐 때만 받음)
          if (ev === 'join' && msg && msg.role === 'display' && limitSec > 0) msg = { ...msg, limitSec };
          if (ev === 'd2c' && msg && msg.event === 'game_state' && msg.data && typeof msg.data.phase === 'string') {
            phase = msg.data.phase;
            waitingFlag = msg.data.waiting === true;
            show();
          }
          return emit(ev, msg, ...rest);
        };
        s.on('room', (r) => { if (r && r.fresh) { phase = 'lobby'; show(); } });
      }
    } catch (e) {}
    return s;
  }
  Object.assign(wrap, orig);
  wrap.__ready = true;
  window.io = wrap;
  // startIn(): 모두 준비 카운트다운의 남은 ms(아니면 0). expired(): 시간 제한으로 방이 닫혔는지.
  window.__readyGate = {
    state: () => last, phase: () => phase, allReady: () => allReady(last),
    startIn: () => (counting() ? cdEnd - Date.now() : 0), expired: () => expired
  };
})();
