// Fishing opens on join. Other games wait for the host after all phones are ready.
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
  let bar, start, caption, toggle, last, sock, tucked = false;
  let phase = 'lobby', waitingFlag = false, expired = false;
  const gameId = location.pathname.split('/').filter(Boolean).filter(p => p !== 'play')[0] || 'baseball';
  const openOnJoin = gameId === 'fishing' || gameId === 'smoke';
  const messages = {
    start: ['게임 시작','Start game','ゲーム開始','开始游戏'],
    over: ['다시 시작','Play again','もう一度','再来一局'],
    decorate: ['꾸미기 시작','Decorate','デコ開始','开始装饰'],
    select: ['곡 선택으로','Choose a song','曲選択へ','选曲'],
    perform: ['연주 시작','Start performance','演奏開始','开始演奏'],
    ready: ['준비','Ready','準備','准备'],
    done: ['준비 완료','Ready','準備完了','准备就绪'],
    fold: ['시작 버튼을 위로 접기','Move start button to top','開始ボタンを上に移動','将开始按钮移到顶部'],
    expand: ['시작 버튼을 중앙에 표시','Show start button in center','開始ボタンを中央に表示','在中央显示开始按钮'],
  };
  function label(key) {
    // html lang 은 늘 원문(ko)이라 고른 언어는 번역 모듈에 묻습니다.
    const now = window.PCG?.i18n?.lang?.() || document.documentElement.lang;
    const i = ['ko','en','ja','zh'].indexOf(String(now).slice(0,2));
    return messages[key][i < 0 ? 0 : i];
  }
  const waiting = () => phase === 'lobby' || phase === 'over' || waitingFlag;
  const allReady = st => !!st?.need && st.ready.length === st.need && !st.players.some(s => st.away?.includes(s));
  // 큰 화면 시작 버튼은 폰 준비 없이도 붙어 있는 폰이 한 대라도 있으면 누를 수 있습니다(폰 준비는 선택).
  const canStart = st => !!st?.need && st.players.some(s => !st.away?.includes(s));
  // The orchestra song chooser has its own Enter shortcut. Restore the
  // start button when the host returns to the stage.
  const choosing = () => gameId === 'orchestra' && document.body.dataset.phase === 'select';
  let lastGo = 0;
  function go() {
    if (!sock?.connected || isPhone || openOnJoin || expired || closeEnd || choosing() || !waiting() || !canStart(last)) return;
    // 시작을 연달아 눌러도(두 번 클릭·Enter) 한 번만 보냅니다.
    if (Date.now() - lastGo < 1200) return;
    lastGo = Date.now();
    window.dispatchEvent(new CustomEvent('pcg-room-audio', { detail: { countdown: true } }));
    sock.emit('ready_go');
  }
  function ensure() {
    if (bar) return;
    const style = document.createElement('style');
    style.textContent = `
      #pcgHostControls {
        position:fixed; z-index:10001; left:50%; top:max(6px, env(safe-area-inset-top));
        transform:translateX(-50%); display:flex; align-items:center; justify-content:center;
        gap:10px; padding:4px 4px 4px 14px; box-sizing:border-box; max-width:calc(100vw - 12px);
        color:#fff; background:#091421f5; border:1px solid #ffffff45;
        border-radius:30px; box-shadow:0 3px 16px #0004;
        font:800 clamp(12px,1.15vw,16px)/1.2 "Pretendard Variable",system-ui,sans-serif;
        white-space:nowrap; letter-spacing:0; text-align:center; pointer-events:auto;
      }
      #pcgHostControls[hidden], #pcgHostControls #pcgHostFold[hidden] { display:none !important }
      #pcgHostControls button {
        all:unset; box-sizing:border-box; display:flex; align-items:center; justify-content:center;
        cursor:pointer; touch-action:manipulation; transition:filter .15s;
      }
      #pcgHostControls button:focus-visible { outline:3px solid #fff; outline-offset:3px }
      #pcgHostControls button:hover:enabled { filter:brightness(1.11) }
      #pcgHostControls #pcgHostStart {
        min-height:34px; padding:8px 18px; border-radius:28px; background:#ffda58; color:#101a23;
      }
      #pcgHostControls #pcgHostStart:disabled { background:#9ba9b9; cursor:default }
      #pcgHostControls #pcgHostFold {
        width:32px; height:32px; border-radius:50%; background:#ffffff16; color:#e1eeff;
      }
      #pcgHostFold::before {
        content:""; width:8px; height:8px; border:solid currentColor; border-width:0 2px 2px 0;
        transform:translateY(-2px) rotate(45deg);
      }
      #pcgHostControls.center {
        --head:clamp(36px,4.6vh,52px); --offset:0px;
        top:calc(50% - var(--head)/2 + var(--offset)); transform:translate(-50%,-50%);
        display:grid; grid-template-columns:1fr auto; gap:0; padding:8px;
        background:linear-gradient(145deg,#182b40,#08111f 87%); border-color:#ffffff50;
        border-radius:26px; box-shadow:0 12px 36px #0007,0 2px 8px #0005;
      }
      #pcgHostControls.center > span {
        display:flex; align-items:center; gap:.48em; height:var(--head); padding:0 10px 6px;
        font-weight:750; font-size:clamp(14px,1.2vw,20px); font-variant-numeric:tabular-nums;
      }
      #pcgHostControls.center > span::before {
        content:""; width:.68em; height:.36em; border:solid #76efb2; border-width:0 0 .17em .17em;
        transform:translateY(-.1em) rotate(-45deg);
      }
      #pcgHostControls.center #pcgHostFold { margin:0 1px 6px 0 }
      #pcgHostControls.center #pcgHostFold::before { transform:translateY(2px) rotate(225deg) }
      #pcgHostControls.center #pcgHostStart {
        grid-column:1/-1; min-width:min(clamp(186px,17vw,338px),calc(100vw - 32px));
        height:clamp(48px,7.2vh,90px); padding:0 .92em; gap:.46em; border-radius:18px;
        background:linear-gradient(#ffe887,#ffce42);
        box-shadow:inset 0 1px 0 #fff8,inset 0 -3px 0 #a6590040;
        font-size:clamp(22px,min(2.22vw,3.7vh),44px); font-weight:900; letter-spacing:-.025em;
      }
      #pcgHostControls.center #pcgHostStart::before {
        content:""; width:0; height:0; border-block:.32em solid transparent;
        border-left:.5em solid currentColor;
      }
      #pcgHostControls.center #pcgHostStart:active { filter:brightness(.92) }
      /* Leave the album carousel and leaderboard visible. */
      #pcgHostControls.center.slim { --head:0px; display:flex; gap:7px; padding:5px; border-radius:21px }
      #pcgHostControls.center.slim > span { display:none }
      #pcgHostControls.center.slim #pcgHostFold {
        position:absolute; left:calc(100% + 6px); margin:0; background:#14243a; border:1px solid #ffffff50;
      }
      #pcgHostControls.center.slim #pcgHostStart { border-radius:16px }
      @media (max-width:460px), (max-height:500px) {
        #pcgHostControls.center { --head:35px; padding:5px; border-radius:20px }
        #pcgHostControls.center #pcgHostStart { height:43px; min-width:164px; font-size:19px; border-radius:15px }
        #pcgHostControls:not(.center) { font-size:12px; gap:6px; padding-left:10px }
        #pcgHostControls:not(.center) #pcgHostStart { padding-inline:10px }
      }
    `;
    document.head.appendChild(style);
    bar = document.createElement('div');
    bar.id = 'pcgHostControls';
    bar.translate = false;
    caption = document.createElement('span');
    caption.setAttribute('aria-live','polite');
    start = document.createElement('button');
    start.type = 'button';
    start.id = 'pcgHostStart';
    start.addEventListener('click', go);
    toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.id = 'pcgHostFold';
    toggle.setAttribute('aria-controls',start.id);
    toggle.addEventListener('click', () => { tucked = !tucked; show(); });
    bar.append(caption, toggle, start);
    document.body.appendChild(bar);
    window.addEventListener('resize', place);
    if (window.ResizeObserver) {
      const observer = new ResizeObserver(place);
      observer.observe(bar);
      const qr = document.getElementById('qr');
      if (qr) observer.observe(qr);
    }
  }

  // Keep the action centred horizontally. On stacked or shorter lobbies the
  // QR or difficulty controls may cross the centre line. Use the nearest gap.
  function place() {
    if (bar.hidden || !bar.classList.contains('center')) return;
    const {width,height} = bar.getBoundingClientRect();
    const cx = innerWidth / 2, cy = innerHeight / 2 - caption.offsetHeight/2;
    const left = cx-width/2-8, right = cx+width/2+8, pad = height/2+8;
    const targets = document.querySelectorAll('#qr, #code, #setBox, #settingsBox, .dp-info, .song-open, #closePicker');
    const occupied = Array.from(targets, el => el.getBoundingClientRect())
      .filter(r => r.width && r.height && r.left<right && r.right>left);
    const choices = [cy];
    for (const r of occupied) choices.push(r.top-pad,r.bottom+pad);
    const rank = y => {
      let cost = Math.abs(y-cy);
      for (const r of occupied) {
        const overlap = Math.min(y+pad,r.bottom)-Math.max(y-pad,r.top);
        if(overlap>0) cost += overlap * (r.width===r.height ? 20 : 2);
      }
      return cost;
    };
    const fit = choices.filter(y => y>=pad && y<=innerHeight-pad).sort((a,b)=>rank(a)-rank(b))[0];
    bar.style.setProperty('--offset', Math.round((fit??cy)-cy)+'px');
  }
  function show(st) {
    if (st && Array.isArray(st.players)) last = st;
    if (isPhone || openOnJoin || gameId === 'bowling' || gameId === 'seoul') return;
    const visible = !expired && !closeEnd && waiting() && last?.need > 0;
    if (!visible) {
      tucked = false;
      if (bar) bar.hidden = true;
      return;
    }
    ensure();
    const ready = canStart(last) && !!sock?.connected;
    if (!ready) tucked = false;
    const center = ready && !tucked;
    bar.hidden = !!choosing();
    bar.classList.toggle('center',center);
    bar.classList.toggle('slim',gameId === 'rhythm' || phase === 'over');
    toggle.hidden = !ready;
    toggle.title = label(center ? 'fold' : 'expand');
    toggle.setAttribute('aria-label',toggle.title);
    toggle.setAttribute('aria-expanded',String(center));
    const action = phase === 'review' ? 'decorate' :
      gameId === 'orchestra' ? 'perform' : (gameId === 'rhythm' && phase === 'over') ? 'select' :
      phase === 'over' ? 'over' : 'start';
    const n = last.ready.filter(s => !last.away?.includes(s)).length;
    const title = label(action), status = label(allReady(last)?'done':'ready') + ' ' + n + ' / ' + last.need;
    if (caption.textContent !== status) caption.textContent = status;
    if (start.textContent !== title) start.textContent = title;
    start.disabled = !ready;
    if (center && !window.ResizeObserver) place();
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
    if (bar) bar.hidden = true;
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
      if (e.key !== 'Enter' || openOnJoin || !last?.need || !waiting() || choosing() || gameId === 'bowling') return;
      if (e.target?.closest?.('input,select,textarea,button,a,[contenteditable]')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) go();
    }, true);
  }
  // 언어를 바꾸면(새로 고침 없이) 띠를 다시 씁니다.
  window.addEventListener('pcg-langchange', () => { try { show(); } catch (e) {} });
  // ---------- 폰: 이름(선택) ----------
  // 처음 들어오면 이름을 한 번 물어봅니다. 비워 두거나 건너뛰면 '3P' 같은 자리 이름을 그대로 씁니다.
  // 정한 이름은 이 폰에 기억해 두고, 들어올 때마다 서버(set_name)로 보내 모든 큰 화면이 이름을 씁니다.
  const NAME_KEY = 'pcg_player_name', ASKED_KEY = 'pcg_name_asked';
  const askOwnName = gameId !== 'spot' && gameId !== 'seoul'; // 틀린 그림 찾기는 자기 이름 화면이 있습니다
  function savedName() { try { return localStorage.getItem(NAME_KEY) || ''; } catch (e) { return ''; } }
  function sendName(s, name) { try { s.emit('set_name', { name: String(name || '').slice(0, 10) }); } catch (e) {} }
  let wantName = false, phonePhase = 'lobby';
  function maybeAsk(s) {
    let asked = false; try { asked = sessionStorage.getItem(ASKED_KEY) === '1'; } catch (e) {}
    if (wantName && !asked && !savedName() && phonePhase !== 'playing') askName(s);
  }
  function askName(s) {
    if (document.getElementById('pcgName')) return;
    const box = document.createElement('div');
    box.id = 'pcgName';
    box.style.cssText = 'position:fixed;inset:0;z-index:10050;display:flex;align-items:center;justify-content:center;padding:20px;box-sizing:border-box;' +
      'background:rgba(6,10,18,.82);font:600 16px/1.35 Pretendard,system-ui,sans-serif;color:#fff';
    const card = document.createElement('div');
    card.style.cssText = 'width:min(360px,100%);background:#141c2b;border:1px solid #ffffff2a;border-radius:20px;padding:22px;box-sizing:border-box;display:grid;gap:12px';
    const h = document.createElement('div');
    h.textContent = T('이름을 적어 주세요');
    h.style.cssText = 'font-size:21px;font-weight:800';
    const sub = document.createElement('div');
    sub.textContent = T('큰 화면에 이 이름으로 나와요. 안 적어도 돼요.');
    sub.style.cssText = 'opacity:.75;font-size:14px';
    const input = document.createElement('input');
    input.maxLength = 10; input.placeholder = T('이름 (10자까지)'); input.value = savedName(); input.autocomplete = 'nickname';
    input.style.cssText = 'font:700 19px Pretendard,system-ui,sans-serif;padding:13px 14px;border-radius:12px;border:2px solid #7cf3ff;background:#0b111c;color:#fff;outline:none;' +
      '-webkit-user-select:text;user-select:text;touch-action:manipulation;width:100%;box-sizing:border-box'; // 게임 CSS 의 user-select:none 이 걸리면 아이폰에서 글자가 안 써집니다
    const row = document.createElement('div');
    row.style.cssText = 'display:grid;grid-template-columns:1fr 1.4fr;gap:10px';
    const skip = document.createElement('button'), ok = document.createElement('button');
    skip.textContent = T('건너뛰기'); ok.textContent = T('확인');
    const btn = 'font:800 17px Pretendard,system-ui,sans-serif;padding:14px;border-radius:12px;border:0;';
    skip.style.cssText = btn + 'background:#2a3446;color:#fff'; ok.style.cssText = btn + 'background:#7cf3ff;color:#06121c';
    const close = (name) => {
      try { sessionStorage.setItem(ASKED_KEY, '1'); if (name != null) localStorage.setItem(NAME_KEY, name); } catch (e) {}
      if (name != null) sendName(s, name);
      box.remove();
    };
    skip.onclick = () => close(null);
    ok.onclick = () => close(input.value.replace(/\s+/g, ' ').trim().slice(0, 10));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok.click(); });
    row.append(skip, ok); card.append(h, sub, input, row); box.append(card);
    document.body.append(box);
  }
  function wrap(...a) {
    const s = orig(...a);
    try {
      sock = s;
      if (isPhone) {
        s.on('assigned', () => {
          const name = savedName();
          if (name) sendName(s, name);
          let asked = false; try { asked = sessionStorage.getItem(ASKED_KEY) === '1'; } catch (e) {}
          wantName = askOwnName && !name && !asked;
          setTimeout(() => maybeAsk(s), 300);
        });
        // 경기 중에 들어온 폰은 화면을 막지 않습니다(이름 창에 가려 쏘지도 못하고 맞던 문제). 다음 대기실이나 결과 화면에서 묻습니다.
        s.on('game_state', (g) => {
          if (!g || typeof g.phase !== 'string') return;
          phonePhase = g.phase;
          if (phonePhase === 'playing') {
            const box = document.getElementById('pcgName');
            if (box?.querySelector('input')?.value.trim()) box.querySelector('button:last-child')?.click(); // 적던 이름은 살립니다
            else box?.remove();
          }
          else maybeAsk(s);
        });
        // 틀린 그림 찾기처럼 게임이 이름을 따로 받으면 그 이름도 서버에 알립니다.
        const emitP = s.emit.bind(s);
        s.emit = (ev, msg, ...rest) => {
          if (ev === 'c2d' && msg && msg.event === 'name' && msg.data && typeof msg.data.n === 'string') {
            try { localStorage.setItem(NAME_KEY, msg.data.n.slice(0, 10)); } catch (e) {}
            emitP('set_name', { name: msg.data.n });
          }
          return emitP(ev, msg, ...rest);
        };
      }
      s.on('ready_state', show);
      s.on('room_closing', onClosing);
      s.on('room_expired', onExpired);
      if (!isPhone) {
        s.on('disconnect', () => show());
        s.on('start_game', () => window.dispatchEvent(new CustomEvent('pcg-room-audio', { detail: { countdown: false } })));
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
        s.on('room', (r) => { if (r && r.fresh) { phase = 'lobby'; waitingFlag = false; last = null; show(); } });
      }
    } catch (e) {}
    return s;
  }
  Object.assign(wrap, orig);
  wrap.__ready = true;
  window.io = wrap;
  // Legacy controllers still read the remaining pre-start time.
  window.__readyGate = {
    state: () => last, phase: () => phase, allReady: () => allReady(last),
    startIn: () => 0, expired: () => expired
  };
})();
