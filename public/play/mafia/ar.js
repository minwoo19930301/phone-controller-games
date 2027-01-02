// AR 마피아 폰: 옷 등록, 카메라 지목 화면. 큰 화면이 '카메라(AR)'로 정했을 때만 불러옵니다.
// 사람 찾기는 /common/ar-person 그대로. 사진·영상은 폰 밖으로 나가지 않고 옷 색 숫자만 큰 화면에 보냅니다.
// 밤 화면에는 역할에 따라 달라지는 것이 없어야 합니다(꾹 눌러야 보이는 칸만 예외).
import { createArPerson } from '/common/ar-person/ar-person.js';
import { validDescriptor, lookalikes, similarity, averageDescriptors, identifyIn } from '/common/ar-person/person.mjs';
import { createLock, createNameClock, createSettle, createSteady, looksLike, tapCounts, suspects, trialBeat, aimKind, nightCue, NIGHT_TEXT, cameraTrouble } from '/mafia/ar-logic.mjs';
import { createArView } from './ar-view.js';
import { createMasks } from './ar-mask.js';
import { createStage } from './ar-stage.js';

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
    <div class="arStage"><video id="arCam" playsinline muted autoplay></video><canvas id="arFake"></canvas><canvas id="arGl"></canvas></div>
    <div class="arShade"></div>
    <canvas id="arOv"></canvas>
    <div class="arTop"><div class="arHead"><b id="arTitle"></b><span id="arTime"></span><button class="arX" data-a="close" id="arX">×</button></div><div class="arCue" id="arCue"></div><div class="arSub" id="arSub"></div></div>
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
  const shot = document.createElement('canvas'); // 추적에 쓴 바로 그 장면. 영상을 따로 꺼내 그리면 조명과 밧줄이 몸보다 한 장면 늦습니다
  let ap = null;
  let camera = 'off'; // off | loading | ready | denied | failed
  let progress = 0;
  let mode = null; // null | night | vote | trial | verdict | look | reg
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
  let reg = null; // { self }
  let reopenAt = 0, opening = false;
  let lastProtect = null; // 의사: 어젯밤 지킨 사람(폰만 기억)
  let raf = 0;
  const lock = createLock();
  const masks = createMasks();
  const view = createArView($('arGl'));
  const stage = createStage({ view, masks });
  const taught = new Map(); // 자리 -> 이 폰에서 이름을 골라 알려 준 옷 특징값(등록한 값이 있으면 섞은 값)
  const bound = new Map(); // 추적 번호 -> { slot, d } 이름을 골라 준 사람
  const named = createNameClock(); // 지목 단추에 적힌 이름이 바뀐 시각
  const aimName = createNameClock(); // 밤에 조준점 아래 뜬 이름이 바뀐 시각
  const settle = createSettle();
  const steady = createSteady();
  const anew = new Map(); // 추적 번호 -> { key, slot, confidence, why } 홱 돌린 뒤 본 옷만으로 다시 정한 이름
  let byHand = null; // 이번 투표에서 이름을 골라 준 사람 { id, slot }
  let holding = false; // 손가락이 단추 위에 있음
  let staying = false; // 카메라로 투표했으면 개표·변론·결과도 카메라로 이어 봅니다
  let resting = false;
  let guess = { id: 0, at: 0 };
  let sawAt = 0; // 조준점에 사람이 마지막으로 잡힌 시각
  let dim = false; // 방이 아주 어두움. 옷 색을 못 읽으니 짐작한 이름 단추를 내지 않습니다

  // ---------- 카메라 ----------
  async function enable() {
    if (camera === 'loading' || camera === 'ready') return;
    camera = 'loading'; progress = 0; paint();
    if (!ap) ap = createArPerson({ video, canvas: fake, view: shot, fake: FAKE ? { scene: params.get('scene') || 1, look, zoom: Number(params.get('zoom')) || 1.3 } : null });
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
    masks.start();
    camera = 'ready'; rosterSeen = null; paint();
  }
  function disable() {
    if (ap) ap.stop();
    masks.stop();
    ap = null; camera = 'off'; resting = false;
  }
  // 카메라 화면을 안 볼 때는 영상을 멈춰 둡니다. 새 장면이 없으면 사람 찾기도 쉬어서 폰이 뜨거워지지 않습니다.
  function rest(on) {
    if (FAKE || on === resting || (on && camera !== 'ready')) return;
    resting = on;
    if (on) { video.pause(); return; }
    reopenAt = performance.now();
    if (gone()) reopen(); else video.play().catch(() => {});
  }
  // 전화나 다른 앱이 카메라를 가져가면 줄기가 끝나 있습니다. 기다려도 돌아오지 않으니 바로 다시 엽니다.
  const gone = () => { const s = video.srcObject, t = s && s.getVideoTracks()[0]; return Boolean(ap && !FAKE && t && t.readyState === 'ended'); };
  function reopen() {
    if (opening || !ap) return;
    reopenAt = performance.now(); opening = true;
    ap.openCamera(reg && reg.self ? 'user' : 'environment').then(() => { if (resting) video.pause(); }).catch((e) => { if (e.name === 'NotAllowedError') { camera = 'denied'; paint(); } }).finally(() => { opening = false; });
  }
  const stalled = () => Boolean(ap && camera === 'ready' && !resting && ap.cameraStalled && performance.now() - reopenAt > 1500);
  function watchCamera(now) {
    if (opening || document.hidden || camera !== 'ready' || resting) return;
    if (now - reopenAt > (gone() ? 1500 : 4000) && (gone() || stalled())) reopen();
  }
  const clothes = () => { const l = roster.filter((p) => !taught.has(p.s)).map((p) => ({ slot: p.s, d: p.d })); for (const [slot, d] of taught) l.push({ slot, d }); return l; };
  function syncRoster() {
    const me = api.me();
    if (!ap || !me || rosterSeen === `${roster.length}:${me.slot}`) return;
    const list = clothes();
    // 명단이 두 명이어도 '보이는 사람 = 상대'로 치지 않습니다(엉뚱한 사람에게 표가 가지 않게).
    ap.setRoster(list, { self: me.slot, anyPerson: false });
    rosterSeen = `${roster.length}:${me.slot}`;
  }

  // ---------- 옷 등록 ----------
  async function register(self) {
    if (camera !== 'ready' || reg) return;
    reg = { self };
    mode = 'reg'; rest(false); paint();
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
    if (self && ap) ap.openCamera('environment').then(() => { if (resting) video.pause(); }).catch(() => {});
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
    if (!playing || !api.arOn()) { mode = null; stageKey = ''; closedKey = ''; staying = false; if (taught.size) { taught.clear(); bound.clear(); rosterSeen = null; } return; } // 다음 판의 같은 날 투표에서는 다시 열립니다
    const key = `${st.day}:${st.stage}`;
    const acting = you.alive && !you.spectator && ((st.stage === 'night') || (st.stage === 'vote') || (st.stage === 'verdict' && st.candidate !== api.me().slot));
    const trial = staying && camera === 'ready' && you.alive && ['tally', 'defense', 'exec'].includes(st.stage) && st.candidate != null && st.candidate !== api.me().slot;
    if (key !== stageKey) {
      stageKey = key; stageAt = performance.now(); ask = null; lockedAt = 0; peeking = false; listOpen = false;
      lock.reset(); lastHit = null; byHand = null;
      if (st.stage === 'vote') staying = false;
      if (st.stage === 'night') lastProtect = null;
      // 밤·투표·찬반은 살아 있는 모두에게 저절로 열립니다. 투표·찬반은 카메라가 없으면 원래 목록 화면 그대로.
      if (acting && (st.stage === 'night' || camera === 'ready')) mode = st.stage;
      else if (trial && mode !== 'look') mode = 'trial';
      else if (mode !== 'look' || (you.alive && ['night', 'vote', 'verdict'].includes(st.stage))) mode = null; // 유령은 보던 화면을 계속 봅니다
      if (mode === 'night' && document.activeElement) document.activeElement.blur();
    } else if (!acting && !trial && ['night', 'vote', 'verdict', 'trial'].includes(mode)) mode = null;
    if (closedKey === key && mode !== 'look') mode = null;
    if (mode === 'vote' || mode === 'verdict') staying = true;
  }

  // ---------- 고르기 ----------
  const nightNow = () => {
    const st = api.state();
    return nightCue((st.dur - st.left) + api.since(), st.dur);
  };
  // 이 사람의 지금 옷 특징값. 홱 돌린 바로 뒤면 돌리기 전 사람의 값이 섞이지 않은 것만
  const worn = (tr) => { const fresh = settle.again(tr); return fresh ? (fresh.length ? averageDescriptors(fresh) : null) : tr.d; };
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
  // 밤: 지금 화면에 이름이 떠 있는 바로 그 사람을 고릅니다. 헷갈리면 한 번 더 눌러야 합니다.
  function pickAimed() {
    if (!canPick()) return;
    const now = performance.now(), h = hit;
    if (!h || (h.kind !== 'sure' && h.kind !== 'maybe')) return;
    // 훑는 중에 이름이 막 바뀌었으면 앞사람을 누르려던 것일 수 있어 한 번 더 묻습니다.
    if ((h.kind === 'maybe' || !tapCounts(aimName.at, now)) && !(ask && ask.slot === h.slot && now < ask.until)) { ask = { slot: h.slot, until: now + 3000 }; paint(); return; }
    pick(h.slot);
  }
  // 낮: 이름이 적힌 단추를 눌러야만 표가 들어갑니다. 이름이 막 바뀐 순간의 누름은 받지 않습니다.
  function point(slot) {
    const now = performance.now(), l = lock.now;
    if (mode !== 'vote' || !slot || !tapCounts(named.at, now)) return;
    const tr = l && ap && ap.tracks.find((t) => t.id === l.id);
    if (!pick(slot)) return;
    // 헷갈리던 사람의 이름을 골라 주면 이 폰은 다음부터 그 옷을 그 사람으로 압니다.
    const d = tr && worn(tr);
    if (l && d && (l.kind !== 'sure' || l.slot !== slot)) {
      // 등록한 옷과 전혀 다르면 이름을 잘못 눌렀을 수도 있으니 지금 보이는 이 사람에게만 붙이고, 배우지는 않습니다.
      const known = (roster.find((p) => p.s === slot) || {}).d;
      if (!known) taught.set(slot, d); else if (similarity(known, d) > 0.6) taught.set(slot, averageDescriptors([known, d]));
      bound.set(tr.id, { slot, d }); byHand = { id: tr.id, slot }; rosterSeen = null; lock.name(slot, now); paint();
    }
  }
  // 이름을 골라 준 바로 뒤 목록에서 다른 사람으로 바꾸면, 골라 준 이름이 틀렸던 것입니다.
  function unteach(slot) {
    if (!byHand || byHand.slot === slot) return;
    bound.delete(byHand.id); taught.delete(byHand.slot); byHand = null; rosterSeen = null; lock.reset();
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
    else if (k === 'aim') point(Number(b.dataset.s));
    else if (k === 'me') pick(api.me().slot);
    else if (k === 'skip') pick(0);
    else if (k === 'slot') { if (pick(Number(b.dataset.s)) && mode !== 'night') { unteach(Number(b.dataset.s)); listOpen = false; paint(); } }
    else if (k === 'yes') judge(true);
    else if (k === 'no') judge(false);
    else if (k === 'list') { listOpen = !listOpen; paint(); }
    else if (k === 'close') { closedKey = stageKey; staying = false; mode = null; paint(); api.refresh(); }
    else if (k === 'cancel') cancelRegister();
    else if (k === 'shoot') { if (reg && reg.shoot) reg.shoot(); }
  });
  // 꾹 눌러 보기: 누구에게나 있는 단추라서, 누른다고 역할이 드러나지 않습니다.
  root.addEventListener('pointerdown', (e) => {
    holding = Boolean(e.target.closest('.arActs button'));
    if (!e.target.closest('[data-a="peek"]')) return;
    e.preventDefault(); peeking = true; paintPeek();
  });
  for (const ev of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(ev, () => { setTimeout(() => { holding = false; }, 60); if (peeking) { peeking = false; paintPeek(); } }, true);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { peeking = false; paintPeek(); return; }
    if (camera !== 'ready' || resting) return;
    // 화면을 껐다 켜면 아이폰은 영상을 멈춰 둡니다.
    if (gone()) reopen(); else { reopenAt = performance.now(); video.play().catch(() => {}); }
  });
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
    root.classList.toggle('live', Boolean(view && !view.lost && mode && mode !== 'reg'));
    document.body.classList.toggle('aron', Boolean(mode));
    rest(!mode);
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
      const name = st.candidate != null ? esc(api.nm(st.candidate)) : '';
      if (mode === 'vote') { put('arCue', T('누구를 쫓아낼까요?')); put('arSub', T(dim && !(lock.now && lock.now.kind === 'sure') ? '방이 어두워요. 불을 켜거나 목록에서 골라요' : lock.now && lock.now.kind !== 'sure' ? '누군지 헷갈려요. 이름을 골라 주세요' : lock.now && lock.now.slot !== chosen ? '이 사람이 맞으면 아래 단추를 눌러요' : chosen === undefined ? (performance.now() - Math.max(sawAt, stageAt) > 4000 ? '사람이 안 잡히면 목록에서 골라요' : '사람을 겨누면 이름 단추가 나와요') : '바꾸려면 다른 사람을 겨눠요')); }
      else if (mode === 'verdict') { put('arCue', T('{name} 님을 쫓아낼까요?', { name })); put('arSub', T(chosen === undefined ? '아래에서 처형이나 살리기를 눌러요' : '바꾸려면 아래 단추를 눌러요')); }
      else if (mode === 'trial') {
        const beat = trialBeat(st.stage, st.candidate, (st.players || []).some((p) => p.slot === st.candidate && p.alive));
        put('arCue', T(beat === 'on' ? '{name} 님이 가장 많은 표를 받았어요' : beat === 'bound' ? '{name} 님의 최후 변론' : beat === 'out' ? '{name} 님이 쫓겨났어요' : '{name} 님은 마을에 남아요', { name }));
        put('arSub', T(!stage.seen ? '{name} 님을 비춰 보세요' : beat === 'bound' ? '변론을 잘 들어 주세요' : '', { name }));
      }
      else { put('arCue', ''); put('arSub', T(you && you.alive ? '겨누면 이름이 보여요' : '겨누면 유령과 이름이 보여요')); }
    }
    const showList = mode !== 'look' && mode !== 'trial' && (listOpen || Boolean(trouble));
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
    else if (mode === 'vote' && chosen !== undefined && !(chosen && lock.now && lock.now.kind === 'sure' && lock.now.slot === chosen)) status = T(chosen === 0 ? '기권했어요' : '{name} 선택했어요', { name: esc(label(chosen)) });
    put('arStatus', status);
    let acts = '';
    if (mode === 'verdict') acts = btn('yes', T('처형'), `yes${chosen === true ? ' sel' : ''}`) + btn('no', T('살리기'), `no${chosen === false ? ' sel' : ''}`);
    else if (mode === 'vote') acts = trouble || listOpen ? '' : pointButtons(chosen);
    else if (mode === 'night') acts = btn('me', T('나'), shown === api.me().slot ? 'sel' : '') + btn('skip', T('넘기기'), shown === 0 ? 'sel' : '');
    put('arActs', acts);
    let tools = '';
    if (camera === 'off' || camera === 'denied' || camera === 'failed') tools += btn('on', T('카메라 켜기'));
    if (you && you.alive) tools += btn('peek', T('꾹 눌러 확인'));
    if (mode === 'vote') tools += btn('skip', T('기권'), chosen === 0 ? 'sel' : '');
    if ((mode === 'night' || mode === 'vote') && !trouble) tools += btn('list', T(listOpen ? '카메라' : '목록'));
    if (mode === 'look' || mode === 'trial') tools += btn('close', T('닫기'));
    $('arX').classList.toggle('hidden', mode === 'night');
    put('arTools', tools);
    paintPeek();
  }

  // 지목 단추: 굳힌 이름이 적힌 큰 단추 하나. 헷갈리면 닮은 순서로 이름 두세 개.
  function pointButtons(chosen) {
    const l = lock.now, bots = (api.state().players || []).filter((p) => p.bot).map((p) => p.slot);
    const here = api.selectable().filter((s) => s && !bots.includes(s)); // 봇은 이 방에 앉아 있지 않으니 목록에서만
    let names = [];
    if (l && l.kind === 'sure') names = [l.slot];
    else if (l) {
      if (!l.names) { const tr = ap && ap.tracks.find((t) => t.id === l.id); l.names = suspects(tr && worn(tr), clothes(), here, l.kind, similarity); }
      names = l.names;
    }
    if (dim && l && l.kind !== 'sure') names = [];
    const key = names.join();
    named.step(key, performance.now());
    if (!names.length && (l || dim)) return btn('list', T('목록에서 골라요'));
    if (!names.length) return btn('none', T('사람을 겨눠요'), 'wait', 'disabled');
    if (names.length === 1) return btn('aim', T(chosen === names[0] ? '{name} 님을 지목했어요' : chosen ? '{name} 님으로 바꾸기' : '{name} 님 지목', { name: `<b translate="no">${esc(label(names[0]))}</b>` }), `main${chosen === names[0] ? ' sel' : ''}`, `data-s="${names[0]}"`);
    return names.map((s) => btn('aim', `<b translate="no">${esc(label(s))}</b>`, `who${chosen === s ? ' sel' : ''}`, `data-s="${s}" style="--pc:${api.colorOf(s)}"`)).join('');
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
    const live = camera === 'ready' && !stalled();
    if (live) syncRoster();
    const st = api.state(), players = st.players || [];
    const dead = players.filter((p) => !p.alive).map((p) => p.slot);
    if (!live || listOpen) {
      hit = null;
      if (live) stage.draw(og, { ap, src: shot, W, H, now, night, focus: null, ghosts: [], mark: null, beat: null });
      return;
    }
    for (const [id, b] of bound) { const tr = ap.tracks.find((t) => t.id === id); if (!tr || (tr.d && similarity(tr.d, b.d) < 0.7)) bound.delete(id); }
    const who = (tr) => { if (bound.has(tr.id)) return bound.get(tr.id).slot; const n = anew.get(tr.id) || tr; return n.confidence >= 1 ? n.slot : null; };
    const selectable = mode === 'verdict' ? [st.candidate] : mode === 'look' || mode === 'trial' ? [] : api.selectable().filter((s) => s);
    const at = ap.shift || { x: 0, y: 0 }, wide = ap.frame.w || 1;
    if (settle.step(now, at.x / wide, at.y / wide, ap.tracks)) masks.drop();
    // 홱 돌린 뒤 새로 확인되지 않은 사람은 이름도 효과도 붙이지 않습니다.
    let raw = ap.aim({ pad: 0.04 });
    if (raw && !settle.trusts(raw.track)) raw = null;
    // 추적은 이름을 천천히 바꾸므로, 돌리기 전부터 있던 번호는 멈춘 뒤에 본 옷만으로 누군지 다시 정합니다.
    for (const id of anew.keys()) if (!ap.tracks.some((t) => t.id === id && settle.again(t)?.length)) anew.delete(id);
    for (const t of ap.tracks) {
      const fresh = settle.again(t), key = fresh && fresh[fresh.length - 1];
      if (!key || (anew.get(t.id) || {}).key === key) continue;
      const got = identifyIn(averageDescriptors(fresh), clothes(), api.me().slot);
      anew.set(t.id, got.slot != null && got.score < 0.72 ? { key, slot: null, confidence: 0, why: 'stranger' } : { key, slot: got.slot, confidence: got.conf, why: got.why });
    }
    if (raw && anew.has(raw.track.id)) { const a = anew.get(raw.track.id); raw = { ...raw, slot: a.slot, confidence: a.confidence, why: a.why }; }
    if (raw && bound.has(raw.track.id)) raw = { ...raw, slot: bound.get(raw.track.id).slot, confidence: 1, why: null };
    if (raw) sawAt = now;
    let k = aimKind(raw, { selectable, dead });
    if (raw) k.id = raw.track.id;
    // 이름이 잠깐 끊겨도 0.45초는 그대로 보여 줍니다. 밤에 누르면 화면에 떠 있는 이 이름이 뽑힙니다.
    if (k.slot != null) { lastHit = k; lastHitAt = now; } else if (raw && !(lastHit && lastHit.id === k.id)) lastHit = null;
    if (k.slot == null && lastHit && now - lastHitAt < 450 && settle.movedAt < lastHitAt) k = lastHit;
    hit = raw || k === lastHit ? k : null;
    aimName.step(k.slot != null ? `s${k.slot}` : '', now);

    // 낮 투표: 겨눈 사람을 굳혀 단추에 이름을 적습니다
    let progress = 0;
    if (mode === 'vote') {
      const before = lock.now && lock.now.key, r = lock.step(k, now, holding);
      progress = r.progress;
      if (before !== (r.lock && r.lock.key)) paint();
    }
    // 조명이 떨어질 사람
    steady.step(now, ap.tracks.map((t) => [t.id, settle.trusts(t) && (bound.has(t.id) || (t.score ?? 1) > 0.75) ? who(t) : null]));
    const l = mode === 'vote' ? lock.now : null;
    const beat = ['trial', 'verdict', 'look'].includes(mode) ? trialBeat(st.stage, st.candidate, !dead.includes(st.candidate)) : null;
    const tracks = ap.tracks.filter(settle.trusts);
    // 화면 끝에 걸친 사람은 누군지 자주 틀리고, 그 사람을 비추면 온 화면이 깜깜해집니다.
    const inside = (t, edge = 0.12) => { const m = (t.box.x + t.box.w / 2) / wide; return m > edge && m < 1 - edge; };
    let focus = null;
    if (l) focus = tracks.find((t) => t.id === l.id) || (l.slot != null && tracks.find((t) => who(t) === l.slot)) || null;
    else if (beat) {
      // 밧줄이 엉뚱한 사람에게 감기지 않게, 화면 가운데에 담고 0.5초 넘게 그 이름으로 불린 사람만 세웁니다. 세운 뒤에는 조금 벗어나도 이어 갑니다.
      const near = (t) => Math.abs(t.box.x + t.box.w / 2 - wide / 2);
      focus = tracks.filter((t) => (t.id === stage.focusId ? inside(t) : near(t) < t.box.w * 0.8) && steady.is(t.id, st.candidate, 500, now)).sort((a, b) => near(a) - near(b))[0] || null;
      // 심판 장면은 표가 아니라 연출이라, 옷이 헷갈려도 일부러 비춘 사람이 지목된 사람과 가장 닮았으면 그 사람으로 봅니다.
      if (!focus && raw && who(raw.track) == null && looksLike(worn(raw.track), clothes().filter((p) => p.slot !== api.me().slot), st.candidate, similarity)) {
        if (guess.id !== raw.track.id) guess = { id: raw.track.id, at: now };
        else if (now - guess.at > 700) focus = raw.track;
      } else if (!focus) guess = { id: 0, at: 0 };
    }
    const chosen = api.selected();
    const mark = mode === 'vote' && chosen ? tracks.find((t) => who(t) === chosen && inside(t) && (t === focus || steady.is(t.id, chosen, 400, now))) || null : null;
    const ghosts = night ? [] : tracks.filter((t) => inside(t) && dead.some((d) => steady.is(t.id, d, 500, now)) && !(t === focus && beat === 'out')).slice(0, 3);
    stage.draw(og, { ap, src: shot, W, H, now, night, focus, ghosts, mark, beat, soft: mode === 'look' && !beat ? 0 : 1, at: stageAt });
    // 낮의 밝기 증폭이 끝까지 올라간 정도면 아주 어두운 것입니다(오락가락하지 않게 들어올 때와 나갈 때 기준을 다르게).
    if (!night && view) dim = view.gain > (dim ? 2.6 : 3);

    // 이름표
    const tag = (tr, sub) => { const r = ap.toScreen(tr.box, W, H), s = who(tr); plate(r.x + r.w / 2, Math.max(132, r.y - 34), s != null ? api.nm(s) : '?', s != null ? api.colorOf(s) : '#c8d2d7', sub); };
    if (mode === 'look') {
      // 한 사람의 이름표는 하나만: 겨눈 사람이 먼저, 그다음 더 닮은 쪽
      const tagged = new Set(k.slot != null ? [k.slot] : []);
      for (const tr of tracks.slice().sort((a, b) => (b.score || 0) - (a.score || 0))) {
        const slot = who(tr);
        if (slot == null || !inside(tr) || tagged.has(slot) || (raw && raw.track === tr)) continue;
        tagged.add(slot); tag(tr, dead.includes(slot) ? T('유령') : '');
      }
    }
    if (mode === 'trial' || mode === 'verdict') return; // 심판 장면에는 조준점을 두지 않습니다
    const cx = W / 2, cy = H / 2;
    const color = k.slot != null ? api.colorOf(k.slot) : night ? 'rgba(190,255,214,.85)' : 'rgba(255,240,215,.92)';
    og.save();
    og.translate(cx, cy);
    og.shadowColor = 'rgba(0,0,0,.6)'; og.shadowBlur = 4;
    og.strokeStyle = night ? 'rgba(190,255,214,.8)' : '#fff6e6'; og.fillStyle = og.strokeStyle; og.lineCap = 'round';
    og.beginPath(); og.arc(0, 0, 2.2, 0, 7); og.fill();
    og.lineWidth = 1.5; og.globalAlpha = l && focus ? 0.35 : 0.85;
    for (let i = 0; i < 4; i++) { og.rotate(Math.PI / 2); og.beginPath(); og.moveTo(13, 0); og.lineTo(22, 0); og.stroke(); }
    if (progress > 0) { og.globalAlpha = 1; og.lineWidth = 3.5; og.beginPath(); og.arc(0, 0, 28, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2); og.stroke(); }
    og.restore();
    const y = cy + 40;
    if (k.slot != null) {
      const p = players.find((q) => q.slot === k.slot);
      const role = p && p.role ? api.roleName(p.role) : '';
      let sub = k.kind === 'dead' ? [T('유령'), role].filter(Boolean).join(' · ') : role;
      if (k.kind === 'maybe') sub = T(night && ask && ask.slot === k.slot && now < ask.until ? '맞으면 한 번 더 눌러요' : night ? '비슷한 옷이 있어요. 눌러서 확인해요' : '비슷한 옷이 있어요');
      else if ((mode === 'vote' || (night && !secret())) && chosen === k.slot) sub = T('선택했어요');
      plate(cx, y, api.nm(k.slot), color, sub, true);
    } else if (raw) plate(cx, y, T(k.kind === 'stranger' ? '모르는 사람' : '누군지 헷갈려요'), 'rgba(200,210,215,.9)', night ? T('목록에서 골라요') : '', false);
  }

  function update() {
    decide();
    if (!api.arOn() && api.mode() !== 'play') disable();
    paint();
  }
  function setRoster(list) {
    const next = Array.isArray(list) ? list : [];
    // 옷을 다시 등록한 사람은 이 폰이 따로 배운 값을 버립니다
    for (const slot of taught.keys()) if (JSON.stringify((next.find((p) => p.s === slot) || {}).d) !== JSON.stringify((roster.find((p) => p.s === slot) || {}).d)) taught.delete(slot);
    roster = next;
    rosterSeen = null;
    paint();
  }
  function look_() { closedKey = ''; const st = api.state(); const you = api.you(); mode = you && you.alive && !you.spectator && ['vote', 'verdict'].includes(st.stage) ? st.stage : 'look'; listOpen = false; if (camera !== 'ready') enable(); paint(); }
  const close = () => { cancelRegister(); mode = null; paint(); disable(); };

  return { update, setRoster, hello, open: look_, close, get ap() { return ap; }, get camera() { return camera; }, get mode() { return mode; }, get hit() { return hit; }, get lock() { return lock.now; }, get info() { return { ...(ap ? ap.info : {}), mask: masks.info, gl: Boolean(view && !view.lost), gain: view ? view.gain : 0 }; }, enable, register };
}
