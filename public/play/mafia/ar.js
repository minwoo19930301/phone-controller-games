// AR 마피아 폰: 옷 등록, 카메라 지목 화면. 큰 화면이 '카메라(AR)'로 정했을 때만 불러옵니다.
// 사람 찾기는 /common/ar-person 그대로. 사진·영상은 폰 밖으로 나가지 않고 옷 색 숫자만 큰 화면에 보냅니다.
// 밤 화면에는 역할에 따라 달라지는 것이 없어야 합니다(꾹 눌러야 보이는 칸만 예외).
import { createArPerson } from '/common/ar-person/ar-person.js';
import { validDescriptor, lookalikes } from '/common/ar-person/person.mjs';
import { createDwell, createSpare, gestureMayVote, aimKind, nightCue, NIGHT_TEXT, cameraTrouble } from '/mafia/ar-logic.mjs';

const STORE = 'pcg-mafia-profile';

export function createMafiaAr(api) {
  const { T, esc } = api;
  const params = new URLSearchParams(location.search);
  const FAKE = params.has('fakecam');
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('./ar.css', import.meta.url).href;
  document.head.appendChild(css);

  const root = document.createElement('div');
  root.id = 'ar';
  root.setAttribute('translate', 'no'); // 글자는 모두 T 로 옮긴 것이라, 자동 번역이 사람 이름까지 바꾸지 않게 합니다
  root.className = 'idle'; // display:none 이면 일부 브라우저가 영상 프레임을 멈춥니다
  root.innerHTML = `
    <div class="arStage"><video id="arCam" playsinline muted autoplay></video><canvas id="arFake"></canvas></div>
    <div class="arShade"></div>
    <canvas id="arOv"></canvas>
    <div class="arTop"><div class="arHead"><b id="arTitle"></b><span id="arTime"></span></div><div class="arCue" id="arCue"></div><div class="arSub" id="arSub"></div></div>
    <div class="arNote" id="arNote"></div>
    <div class="arList hidden" id="arList"></div>
    <div class="arBottom">
      <div class="arPeek" id="arPeek"></div>
      <div class="arStatus" id="arStatus"></div>
      <div class="arActs" id="arActs"></div>
      <div class="arTools" id="arTools"></div>
    </div>`;
  document.body.appendChild(root);
  const $ = (id) => root.querySelector(`#${id}`);

  const video = $('arCam'), fake = $('arFake'), ov = $('arOv'), og = ov.getContext('2d');
  fake.classList.toggle('hidden', !FAKE);
  video.classList.toggle('hidden', FAKE);
  const look = (params.get('look') || '0.5,0.4').split(',').map(Number);
  let ap = null;
  let camera = 'off'; // off | loading | ready | denied | failed
  let progress = 0;
  let mode = null; // null | night | vote | verdict | look | reg
  let listOpen = false;
  let roster = [];
  let rosterSeen = null; // ap 에 마지막으로 넣은 명단
  let profile = null;
  try { const p = JSON.parse(sessionStorage.getItem(STORE) || 'null'); if (p && validDescriptor(p.d)) profile = p; } catch (e) { /* 저장소 없음 */ }
  let stageKey = '';
  let closedKey = ''; // 이 단계에서는 스스로 목록으로 돌아간 경우
  let hit = null, lastHit = null, lastHitAt = 0;
  let ask = null; // 헷갈릴 때 한 번 더 확인 { slot, until }
  let lockedAt = 0;
  let stageAt = 0; // 이 단계가 시작된 시각
  let peeking = false;
  let beta = null;
  let reg = null; // { self }
  let reopenAt = 0, opening = false;
  let lastProtect = null; // 의사: 어젯밤 지킨 사람(폰만 기억)
  let raf = 0;
  const dwell = createDwell();
  const spare = createSpare();

  // ---------- 카메라 ----------
  function askTilt() {
    const D = window.DeviceOrientationEvent;
    const listen = () => window.addEventListener('deviceorientation', (e) => { beta = e.beta; });
    if (D && typeof D.requestPermission === 'function') D.requestPermission().then((r) => r === 'granted' && listen()).catch(() => {});
    else if (D) listen();
  }
  let tiltAsked = false;
  async function enable() {
    if (camera === 'loading' || camera === 'ready') return;
    if (!tiltAsked) { tiltAsked = true; askTilt(); } // 아이폰은 탭 안에서만 허락을 물을 수 있습니다
    camera = 'loading'; progress = 0; paint();
    if (!ap) ap = createArPerson({ video, canvas: fake, fake: FAKE ? { scene: params.get('scene') || 1, look, zoom: Number(params.get('zoom')) || 1.3 } : null });
    try {
      await ap.openCamera('environment');
    } catch (e) {
      camera = e.name === 'NotAllowedError' ? 'denied' : 'failed'; paint(); return;
    }
    try {
      await ap.load((p) => { if (Math.abs(p - progress) > 0.02) { progress = p; paint(); } });
    } catch (e) {
      console.warn('[mafia-ar] model', e.message);
      ap.stop(); ap = null; camera = 'failed'; paint(); return;
    }
    ap.start();
    camera = 'ready'; rosterSeen = null; paint();
  }
  function disable() {
    if (ap) ap.stop();
    ap = null; camera = 'off';
  }
  const stalled = () => Boolean(ap && camera === 'ready' && ap.cameraStalled);
  function watchCamera(now) {
    if (!stalled() || opening || document.hidden || now - reopenAt < 4000) return;
    reopenAt = now; opening = true;
    ap.openCamera(reg && reg.self ? 'user' : 'environment').catch((e) => { if (e.name === 'NotAllowedError') camera = 'denied'; }).finally(() => { opening = false; });
  }
  function syncRoster() {
    const me = api.me();
    if (!ap || !me || rosterSeen === `${roster.length}:${me.slot}`) return;
    // 명단이 두 명이어도 '보이는 사람 = 상대'로 치지 않습니다(엉뚱한 사람에게 표가 가지 않게).
    ap.setRoster(roster.map((p) => ({ slot: p.s, d: p.d })), { self: me.slot, anyPerson: false });
    rosterSeen = `${roster.length}:${me.slot}`;
  }

  // ---------- 옷 등록 ----------
  async function register(self) {
    if (camera !== 'ready' || reg) return;
    reg = { self };
    mode = 'reg'; paint();
    try { await ap.openCamera(self ? 'user' : 'environment'); } catch (e) {
      reg = null; mode = null; api.toast('카메라를 켜지 못했어요'); paint();
      if (ap) ap.openCamera('environment').catch(() => { camera = 'failed'; paint(); });
      return;
    }
    root.classList.toggle('mirror', self && !FAKE);
    const mine = reg;
    // 친구가 찍을 때는 폰을 건네고 물러날 시간이 필요합니다. 찍기를 누르기 전에는 아무도 등록하지 않습니다.
    if (!self) {
      await new Promise((go) => { mine.shoot = go; paint(); });
      mine.shoot = null;
      if (mine.cancelled) { reg = null; if (mode === 'reg') mode = null; paint(); return; }
      paint();
    }
    const sec = params.has('quick') ? 0.6 : self ? 7 : 1;
    const got = await ap.register({ seconds: sec, onState: ({ left, visible }) => {
      const text = left > 0 ? T('몸 전체가 보이게 서요 · {n}', { n: left }) : visible ? T('그대로 있어요') : T('사람이 안 보여요. 두세 걸음 떨어져요');
      if (text !== mine.text) { mine.text = text; $('arCue').textContent = text; }
    } });
    if (got) {
      profile = got;
      try { sessionStorage.setItem(STORE, JSON.stringify(profile)); } catch (e) { /* 저장소 없음 */ }
      api.send('profile', profile);
      api.toast('옷 등록을 마쳤어요');
    } else if (!mine.cancelled) api.toast('등록하지 못했어요. 밝은 곳에서 다시 해 주세요');
    reg = null;
    root.classList.remove('mirror');
    if (self && ap) ap.openCamera('environment').catch(() => {});
    if (mode === 'reg') mode = null;
    paint();
  }
  function cancelRegister() { if (reg) { reg.cancelled = true; if (reg.shoot) reg.shoot(); } if (ap) ap.cancelRegister(); }

  // 큰 화면에 내 옷을 다시 알려 줍니다. 자리 번호를 이어받은 새 폰이면 지우게 합니다.
  const hello = () => api.send('profile', profile || { clear: true });

  // ---------- 대기실 칸 ----------
  const box = document.createElement('div');
  box.id = 'arBox';
  box.setAttribute('translate', 'no');
  box.className = 'hidden';
  const readyRow = document.getElementById('readyRow');
  readyRow.parentNode.insertBefore(box, readyRow);
  function paintBox() {
    const show = api.arOn() && api.mode() === 'wait';
    box.classList.toggle('hidden', !show);
    document.getElementById('vWait').classList.toggle('armode', show);
    if (!show) return;
    const me = api.me();
    const pairs = lookalikes(roster.map((p) => ({ slot: p.s, d: p.d }))).filter((p) => me && (p.a === me.slot || p.b === me.slot));
    const other = pairs.length ? api.nm(pairs[0].a === me.slot ? pairs[0].b : pairs[0].a) : '';
    const html = `<div class="abHead"><b>${T('카메라 지목')}</b>${profile ? `<span class="abSw"><i style="background:${esc(profile.cu)}"></i><i style="background:${esc(profile.cl)}"></i></span><em>${T('옷 등록 완료')}</em>` : ''}</div>
      ${camera === 'ready'
    ? `<div class="abRow"><button data-ab="shot">${T(profile ? '다시 찍어 주기' : '친구가 찍어 주기')}</button><button data-ab="self">${T('내가 찍기')}</button></div>`
    : camera === 'loading'
      ? `<div class="abLoad"><i style="width:${Math.round(progress * 100)}%"></i></div><p>${T('처음 한 번은 약 11MB를 받아요')}</p>`
      : `<button class="abMain" data-ab="on">${T(camera === 'off' ? '카메라 켜기' : '카메라 다시 켜기')}</button>`}
      ${camera === 'denied' || camera === 'failed' ? `<p class="abWarn">${T('카메라 없이도 목록에서 고를 수 있어요')}</p>` : ''}
      ${other ? `<p class="abWarn">${T('{name} 님과 옷이 비슷해요. 겉옷을 바꾸면 더 잘 알아봐요', { name: esc(other) })}</p>` : ''}
      <p>${T('사진은 폰 밖으로 나가지 않아요. 옷 색 숫자만 보내요')}</p>`;
    if (html !== box.lastHtml) { box.innerHTML = html; box.lastHtml = html; }
  }
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.ab === 'on') enable();
    else register(b.dataset.ab === 'self');
  });

  // ---------- 지금 무엇을 보여 줄지 ----------
  function decide() {
    const st = api.state();
    const you = api.you();
    const playing = api.mode() === 'play' && st.phase === 'playing' && you;
    if (mode === 'reg') { if (playing) { cancelRegister(); mode = null; } else return; }
    if (!playing || !api.arOn()) { mode = null; stageKey = ''; closedKey = ''; return; } // 다음 판의 같은 날 투표에서는 다시 열립니다
    const key = `${st.day}:${st.stage}`;
    const acting = you.alive && !you.spectator && ((st.stage === 'night') || (st.stage === 'vote') || (st.stage === 'verdict' && st.candidate !== api.me().slot));
    if (key !== stageKey) {
      stageKey = key; stageAt = performance.now(); ask = null; lockedAt = 0; peeking = false; listOpen = false;
      dwell.reset(); spare.reset();
      if (st.stage === 'night') lastProtect = null;
      // 밤·투표·찬반은 살아 있는 모두에게 저절로 열립니다. 투표·찬반은 카메라가 없으면 원래 목록 화면 그대로.
      if (acting && (st.stage === 'night' || camera === 'ready')) mode = st.stage;
      else if (mode !== 'look' || (you.alive && ['night', 'vote', 'verdict'].includes(st.stage))) mode = null; // 유령은 보던 화면을 계속 봅니다
      if (mode === 'night' && document.activeElement) document.activeElement.blur();
    } else if (!acting && ['night', 'vote', 'verdict'].includes(mode)) mode = null;
    if (closedKey === key && mode !== 'look') mode = null;
  }

  // ---------- 고르기 ----------
  const nightNow = () => {
    const st = api.state();
    return nightCue((st.dur - st.left) + api.since(), st.dur);
  };
  const canPick = () => mode !== 'night' || nightNow().name === 'sweep';
  const label = (slot) => (slot === 0 ? T(mode === 'night' ? '넘기기' : '기권') : api.me() && slot === api.me().slot ? T('나') : api.nm(slot));
  function pick(slot) {
    if (!canPick() || !api.online()) return false;
    if (mode === 'verdict') return false;
    if (!api.select(slot)) return false;
    if (mode === 'night') lastProtect = slot || null;
    ask = null; lockedAt = performance.now();
    paint();
    return true;
  }
  // 밤에는 방금 누른 순간만 고른 사람을 보여 주고, 그 뒤에는 꾹 눌러야 보입니다.
  const secret = () => mode === 'night' && !(lockedAt && performance.now() - lockedAt < 700);
  function judge(yes) {
    if (!api.online()) return;
    api.verdict(yes);
    lockedAt = performance.now();
    paint();
  }
  // 지금(또는 방금) 겨눈 사람을 고릅니다. 헷갈리면 한 번 더 눌러야 합니다.
  function pickAimed() {
    if (!canPick()) return;
    const now = performance.now();
    const h = lastHit && now - lastHitAt < 450 ? lastHit : hit;
    if (!h || (h.kind !== 'sure' && h.kind !== 'maybe')) return;
    if (h.kind === 'maybe' && !(ask && ask.slot === h.slot && now < ask.until)) { ask = { slot: h.slot, until: now + 3000 }; paint(); return; }
    if (mode === 'verdict') { if (h.slot === api.state().candidate) judge(true); } else pick(h.slot);
  }

  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) {
      // 밤에는 화면 아무 데나 살짝 누르면 겨눈 사람을 고릅니다(어디를 눌렀는지 보지 않아도 되게).
      if (mode === 'night' && !listOpen) pickAimed();
      return;
    }
    const k = b.dataset.a;
    if (k === 'on') enable();
    else if (k === 'aim') pickAimed();
    else if (k === 'me') pick(api.me().slot);
    else if (k === 'skip') pick(0);
    else if (k === 'slot') { if (pick(Number(b.dataset.s)) && mode !== 'night') { listOpen = false; paint(); } }
    else if (k === 'yes') judge(true);
    else if (k === 'no') judge(false);
    else if (k === 'list') { listOpen = !listOpen; paint(); }
    else if (k === 'close') { closedKey = stageKey; mode = null; paint(); api.refresh(); }
    else if (k === 'cancel') cancelRegister();
    else if (k === 'shoot') { if (reg && reg.shoot) reg.shoot(); }
  });
  // 꾹 눌러 보기: 누구에게나 있는 단추라서, 누른다고 역할이 드러나지 않습니다.
  root.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('[data-a="peek"]')) return;
    e.preventDefault(); peeking = true; paintPeek();
  });
  for (const ev of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(ev, () => { if (peeking) { peeking = false; paintPeek(); } }, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { peeking = false; paintPeek(); } });
  root.addEventListener('contextmenu', (e) => e.preventDefault());

  function peekText() {
    const you = api.you();
    if (!you || !you.alive) return '';
    const h = lastHit && performance.now() - lastHitAt < 1500 ? lastHit : null;
    if (mode === 'night') {
      // 할 일이 없는 사람도 눌러야, 누르는 엄지가 역할의 표시가 되지 않습니다.
      const idle = T('아무것도 안 해도 돼요. 수상한 사람을 골라 보세요');
      const lines = [api.roleName(you.role), api.roleHint().replace(idle, T('아무나 한 명 눌러요. 다 같이 눌러야 티가 안 나요'))];
      const mine = api.selected();
      if (mine !== undefined) lines.push(T('내가 고른 사람 {name}', { name: label(mine) }));
      const theirs = Object.entries(you.picks || {}).filter(([s]) => Number(s) !== api.me().slot).map(([, t]) => api.nm(t));
      if (you.role === 'mafia' && theirs.length) lines.push(T('동료가 고른 사람 {names}', { names: theirs.join(', ') }));
      return lines.join(' · ');
    }
    if (!h || h.slot == null) return T('사람을 겨누고 꾹 눌러요');
    const name = api.nm(h.slot);
    const seen = you.role === 'police' && you.checks && you.checks[h.slot];
    if (seen) return `${name} · ${T(seen === 'mafia' ? '마피아' : '마피아 아님')}`;
    if (you.role === 'mafia' && (you.mates || []).includes(h.slot)) return `${name} · ${T('동료')}`;
    if (you.role === 'doctor' && lastProtect === h.slot) return `${name} · ${T('어젯밤 내가 지켰어요')}`;
    return `${name} · ${T('새로 아는 게 없어요')}`;
  }
  function paintPeek() {
    const el = $('arPeek');
    el.textContent = peeking ? peekText() : '';
    el.classList.toggle('on', peeking);
  }

  // ---------- 화면 글자 ----------
  const put = (id, html) => { const el = $(id); if (el.lastHtml !== html) { el.innerHTML = html; el.lastHtml = html; } };
  const btn = (a, text, cls = '', extra = '') => `<button data-a="${a}" class="${cls}" ${extra}>${text}</button>`;
  function paint() {
    paintBox();
    root.classList.toggle('idle', !mode);
    document.body.classList.toggle('aron', Boolean(mode));
    if (!mode) { root.dataset.mode = ''; if (raf) { cancelAnimationFrame(raf); raf = 0; } return; }
    if (!raf) raf = requestAnimationFrame(loop);
    const st = api.state();
    const you = api.you();
    root.dataset.mode = mode;
    const trouble = mode === 'reg' ? '' : cameraTrouble({ camera, stalled: stalled() });
    root.dataset.cam = trouble ? 'off' : 'on';
    if (mode === 'reg') {
      put('arTitle', T('옷 등록')); put('arTime', ''); put('arSub', T('사진은 폰 밖으로 나가지 않아요. 옷 색 숫자만 보내요'));
      put('arNote', ''); put('arStatus', '');
      const wait = Boolean(reg && reg.shoot);
      if (wait) { $('arCue').textContent = T('친구에게 폰을 건네요'); put('arSub', T('친구가 나를 가운데에 담고 찍기를 눌러요')); }
      put('arActs', (wait ? btn('shoot', T('찍기'), 'main') : '') + btn('cancel', T('취소'))); put('arTools', '');
      $('arList').classList.add('hidden');
      return;
    }
    const left = Math.max(0, Math.ceil(st.left - api.since()));
    put('arTitle', esc(api.stageName()));
    const chosen = mode === 'verdict' ? api.verdictPick() : api.selected();
    const cue = mode === 'night' ? nightNow() : null;
    put('arTime', String(cue ? cue.left : left));
    if (cue) { put('arCue', T(NIGHT_TEXT[cue.name][0])); put('arSub', T(cue.name === 'sweep' && trouble ? '폰은 그대로 들고 아래에서 골라요' : NIGHT_TEXT[cue.name][1])); root.dataset.cue = cue.name; }
    else {
      root.dataset.cue = '';
      if (mode === 'vote') { put('arCue', T('누구를 쫓아낼까요?')); put('arSub', T(chosen === undefined ? '1.5초 겨누거나 지목을 눌러요' : '바꾸려면 다른 사람을 겨누고 지목을 눌러요')); }
      else if (mode === 'verdict') { put('arCue', T('{name} 님을 쫓아낼까요?', { name: esc(api.nm(st.candidate)) })); put('arSub', T(chosen === undefined ? '겨누면 처형, 폰을 아래로 숙이면 살리기예요' : '바꾸려면 아래 단추를 눌러요')); }
      else { put('arCue', ''); put('arSub', T(you && you.alive ? '겨누면 이름이 보여요' : '겨누면 유령과 이름이 보여요')); }
    }
    const showList = mode !== 'look' && (listOpen || Boolean(trouble));
    const note = trouble ? `<b>${T(trouble)}</b>${mode === 'night' ? '' : `<span>${T('아래에서 골라요')}</span>`}` : '';
    put('arNote', note);
    const list = $('arList');
    const shown = secret() ? undefined : chosen; // 밤에는 고른 표시를 남기지 않습니다. 옆 사람이 보면 습격한 사람이 드러납니다
    list.classList.toggle('hidden', !showList || mode === 'verdict');
    if (showList && mode !== 'verdict') {
      const names = api.selectable().filter((s) => s);
      list.classList.toggle('many', names.length > 14);
      put('arList', names.map((s) => btn('slot', `<i></i><span translate="no">${esc(label(s))}</span>`, shown === s ? 'sel' : '', `data-s="${s}" style="--pc:${api.colorOf(s)}"`)).join(''));
    }
    let status = '';
    if (mode === 'verdict') status = chosen === undefined || chosen === null ? '' : T(chosen ? '처형에 표를 줬어요' : '살리기에 표를 줬어요');
    else if (mode === 'night' && chosen !== undefined) status = T('골랐어요. 꾹 누르면 누군지 보여요');
    else if (mode !== 'look' && chosen !== undefined) status = T(chosen === 0 ? '기권했어요' : '{name} 선택했어요', { name: esc(label(chosen)) });
    put('arStatus', status);
    let acts = '';
    if (mode === 'verdict') acts = btn('yes', T('처형'), `yes${chosen === true ? ' sel' : ''}`) + btn('no', T('살리기'), `no${chosen === false ? ' sel' : ''}`);
    else if (mode === 'vote') acts = trouble ? '' : btn('aim', T('지목'), 'main');
    else if (mode === 'night') acts = btn('me', T('나'), shown === api.me().slot ? 'sel' : '') + btn('skip', T('넘기기'), shown === 0 ? 'sel' : '');
    put('arActs', acts);
    let tools = '';
    if (camera === 'off' || camera === 'denied' || camera === 'failed') tools += btn('on', T('카메라 켜기'));
    if (you && you.alive) tools += btn('peek', T('꾹 눌러 확인'));
    if (mode === 'vote' && !trouble) tools += btn('skip', T('기권'), chosen === 0 ? 'sel' : '');
    if (mode === 'night' && !trouble) tools += btn('list', T(listOpen ? '카메라' : '목록'));
    if (mode !== 'night') tools += btn('close', T(mode === 'look' ? '닫기' : '목록'));
    put('arTools', tools);
    paintPeek();
  }

  // ---------- 매 프레임 ----------
  let paintedAt = 0;
  function loop(now) {
    raf = mode ? requestAnimationFrame(loop) : 0;
    if (!mode) return;
    watchCamera(now);
    if (now - paintedAt > 200) { paintedAt = now; paint(); }
    draw(now);
  }
  function plate(x, y, name, color, sub, big) {
    const W = innerWidth;
    og.textAlign = 'center'; og.textBaseline = 'middle';
    og.font = `850 ${big ? 24 : 15}px "Pretendard Variable", sans-serif`;
    let tw = og.measureText(name).width;
    if (sub) { og.font = '700 12px "Pretendard Variable", sans-serif'; tw = Math.max(tw, og.measureText(sub).width); }
    const w = Math.min(W - 24, tw + (big ? 48 : 28)), h = (big ? 40 : 28) + (sub ? 17 : 0);
    x = Math.max(12, Math.min(W - w - 12, x - w / 2));
    og.save();
    og.shadowColor = 'rgba(0,0,0,.5)'; og.shadowBlur = 12;
    og.fillStyle = 'rgba(5,14,18,.82)'; og.beginPath(); og.roundRect(x, y, w, h, 12); og.fill();
    og.restore();
    og.strokeStyle = color; og.lineWidth = 1.5; og.beginPath(); og.roundRect(x, y, w, h, 12); og.stroke();
    og.fillStyle = color; og.beginPath(); og.roundRect(x + w / 2 - 18, y - 2, 36, 4, 2); og.fill();
    og.fillStyle = '#fff'; og.font = `850 ${big ? 24 : 15}px "Pretendard Variable", sans-serif`;
    og.fillText(name, x + w / 2, y + (big ? 21 : 14), w - 16);
    if (sub) { og.fillStyle = color; og.font = '700 12px "Pretendard Variable", sans-serif'; og.fillText(sub, x + w / 2, y + h - 12, w - 12); }
  }
  function ghost(x, y, s) {
    og.save();
    og.translate(x, y);
    og.shadowColor = '#bfe8ff'; og.shadowBlur = 18;
    og.fillStyle = 'rgba(226,244,255,.92)';
    og.beginPath();
    og.arc(0, 0, s, Math.PI, 0);
    og.lineTo(s, s * 1.25);
    for (let i = 0; i < 3; i++) { const a = s - i * (s * 2 / 3); og.quadraticCurveTo(a - s / 3, s * (i % 2 ? 1.55 : 0.75), a - s * 2 / 3, s * 1.25); }
    og.closePath(); og.fill();
    og.shadowBlur = 0; og.fillStyle = '#123';
    for (const dx of [-0.36, 0.36]) { og.beginPath(); og.ellipse(dx * s, -s * 0.05, s * 0.14, s * 0.22, 0, 0, 7); og.fill(); }
    og.restore();
  }
  // 찍기를 누르기 전에 누가 찍힐지 미리 보여 줍니다(등록할 때와 같은 기준: 가운데에 크게 보이는 사람)
  function centre(tracks) {
    const { w, h } = ap.frame;
    const score = (b) => b.w * b.h * (1 - Math.abs(b.x + b.w / 2 - w / 2) / w);
    return tracks.filter((t) => t.d && t.box.h > h * 0.3).sort((a, b) => score(b.box) - score(a.box))[0] || null;
  }
  function draw(now) {
    const W = innerWidth, H = innerHeight, dpr = Math.min(devicePixelRatio || 1, 2);
    if (ov.width !== Math.round(W * dpr) || ov.height !== Math.round(H * dpr)) { ov.width = Math.round(W * dpr); ov.height = Math.round(H * dpr); }
    og.setTransform(dpr, 0, 0, dpr, 0, 0);
    og.clearRect(0, 0, W, H);
    if (mode === 'reg') {
      const tr = ap && (ap.registrationTarget() || (reg && reg.shoot && centre(ap.tracks)));
      if (tr) { const r = ap.toScreen(tr.box, W, H); og.strokeStyle = '#ffd797'; og.lineWidth = 3; og.beginPath(); og.roundRect(r.x, r.y, r.w, r.h, 18); og.stroke(); }
      return;
    }
    const night = mode === 'night';
    if (camera !== 'ready' || stalled() || listOpen) { hit = null; dwell.reset(); return; }
    syncRoster();
    const st = api.state();
    const players = st.players || [];
    const dead = players.filter((p) => !p.alive).map((p) => p.slot);
    const selectable = mode === 'verdict' ? [st.candidate] : mode === 'look' ? [] : api.selectable().filter((s) => s);
    const raw = ap.aim({ pad: 0.04 });
    const k = aimKind(raw, { selectable, dead });
    hit = raw ? k : null;
    if (k.slot != null) { lastHit = k; lastHitAt = now; } else if (raw) lastHit = null; // 다른 사람이 보이면 앞사람 기억은 버립니다

    // 죽은 사람 위의 유령 표시와, 낮에 보는 화면의 이름표
    for (const tr of ap.tracks) {
      if (tr.slot == null || tr.confidence < 1) continue;
      const r = ap.toScreen(tr.box, W, H);
      const isDead = dead.includes(tr.slot);
      if (isDead && !night) ghost(r.x + r.w / 2, Math.max(150, r.y - 26), Math.max(13, Math.min(30, r.w * 0.2)));
      if (mode === 'look' && !(raw && raw.track === tr)) plate(r.x + r.w / 2, Math.max(120, r.y + r.h * 0.04), api.nm(tr.slot), api.colorOf(tr.slot), isDead ? T('유령') : '');
    }

    const cx = W / 2, cy = H / 2;
    const color = k.slot != null ? api.colorOf(k.slot) : night ? 'rgba(175,255,205,.8)' : 'rgba(255,240,215,.92)';
    if (raw) {
      const r = ap.toScreen(raw.box, W, H);
      const top = Math.max(130, r.y), bottom = Math.min(H - 200, r.y + r.h);
      r.y = top; r.h = Math.max(40, bottom - top);
      const len = Math.min(30, r.w * 0.22);
      og.save(); og.strokeStyle = color; og.lineWidth = 2; og.lineCap = 'round'; og.globalAlpha = night ? 0.6 : 0.9;
      og.beginPath();
      for (const [x, y, dx, dy] of [[r.x, r.y, 1, 1], [r.x + r.w, r.y, -1, 1], [r.x, r.y + r.h, 1, -1], [r.x + r.w, r.y + r.h, -1, -1]]) { og.moveTo(x + dx * len, y); og.quadraticCurveTo(x, y, x, y + dy * len); }
      og.stroke(); og.restore();
    }

    // 버티기: 투표와 찬반에서만, 아직 안 정했을 때만. 밤에는 멈춰 있으면 티가 나므로 쓰지 않습니다.
    let ring = 0;
    const chosen = api.selected();
    if (mode === 'vote' || mode === 'verdict') {
      const may = gestureMayVote(mode === 'vote' ? chosen : api.verdictPick(), now - stageAt);
      const d = dwell.step(may && k.kind === 'sure' ? k.slot : null, now);
      ring = d.progress;
      if (d.fire) { if (mode === 'vote') pick(d.slot); else judge(true); }
    }
    if (mode === 'verdict') {
      const s = spare.step(beta, now);
      if (s.progress > 0) { ring = s.progress; dwell.reset(); }
      if (s.fire && gestureMayVote(api.verdictPick())) judge(false);
    }

    // 조준점
    og.save();
    og.translate(cx, cy);
    og.shadowColor = 'rgba(0,0,0,.6)'; og.shadowBlur = 5;
    og.strokeStyle = color; og.fillStyle = color; og.lineCap = 'round';
    og.lineWidth = 1.5; og.beginPath(); og.arc(0, 0, 34, 0, 7); og.globalAlpha = 0.45; og.stroke(); og.globalAlpha = 1;
    og.beginPath(); og.arc(0, 0, 2.5, 0, 7); og.fill();
    og.lineWidth = 2.5;
    for (let i = 0; i < 4; i++) { og.rotate(Math.PI / 2); og.beginPath(); og.moveTo(26, 0); og.lineTo(44, 0); og.stroke(); }
    if (ring > 0) { og.lineWidth = 6; og.beginPath(); og.arc(0, 0, 34, -Math.PI / 2, -Math.PI / 2 + ring * Math.PI * 2); og.stroke(); }
    const flash = Math.max(0, now - lockedAt) / 500; // 프레임 시각이 누른 시각보다 이를 수 있습니다
    if (lockedAt && flash < 1 && !night) { og.globalAlpha = 1 - flash; og.lineWidth = 4; og.beginPath(); og.arc(0, 0, 34 + flash * 60, 0, 7); og.stroke(); }
    og.restore();

    // 이름표
    const y = cy + 62;
    if (k.slot != null) {
      const p = players.find((q) => q.slot === k.slot);
      const role = p && p.role ? api.roleName(p.role) : '';
      let sub = k.kind === 'dead' ? [T('유령'), role].filter(Boolean).join(' · ') : role;
      if (k.kind === 'maybe') sub = T(ask && ask.slot === k.slot && now < ask.until ? '맞으면 한 번 더 눌러요' : '비슷한 옷이 있어요. 눌러서 확인해요');
      else if ((mode === 'vote' || (night && !secret())) && chosen === k.slot) sub = T('선택했어요');
      plate(cx, y, api.nm(k.slot), color, sub, true);
    } else if (raw) plate(cx, y, T(k.kind === 'stranger' ? '모르는 사람' : '누군지 헷갈려요'), 'rgba(200,210,215,.9)', mode === 'look' ? '' : T('목록에서 골라요'), false);
  }

  function update() {
    decide();
    if (!api.arOn() && api.mode() !== 'play') disable();
    paint();
  }
  function setRoster(list) {
    roster = Array.isArray(list) ? list : [];
    rosterSeen = null;
    paint();
  }
  function look_() { closedKey = ''; const st = api.state(); const you = api.you(); mode = you && you.alive && !you.spectator && ['vote', 'verdict'].includes(st.stage) ? st.stage : 'look'; listOpen = false; if (camera !== 'ready') enable(); paint(); }
  const close = () => { cancelRegister(); mode = null; paint(); disable(); };

  return { update, setRoster, hello, open: look_, close, get ap() { return ap; }, get camera() { return camera; }, get mode() { return mode; }, enable, register };
}
