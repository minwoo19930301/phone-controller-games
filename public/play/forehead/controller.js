// 마르코폴로 게임 폰: 내 낱말은 이마 자세일 때만 크게 보이고, 내려다보는 자세에서는 가려진 채 질문·답·맞히기 조작이 나옵니다.
// 자세 판정(센서 값 -> 이마/보는 자세)은 /forehead/logic.mjs 에 있고 node 시험이 있습니다. 임계값은 실제 폰 검증 전입니다.
// 센서가 안 오면(PC·거부) 늘 가린 채 두고, "이마에 대기" 버튼을 누르면 3·2·1 뒤에 보여 줍니다.
import { haptics } from '/common/haptics.js';
import { createPhoneSettings } from '/common/phone-settings.js';
import { requestMotionPermission } from '/common/motion.js';
import { t, lang, mountSwitcher } from '/common/i18n.js';
import { mountPhoneChat } from '/common/chat.js';
import { screenUp, createPoseTracker, createFlipDetector } from '/forehead/logic.mjs';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const ROOM = (params.get('room') || '').toUpperCase();
const DEBUG = params.has('debug');
const SENSOR_WAIT_MS = 2500; // 이 시간 안에 센서 값이 없으면 버튼 방식
const MANUAL_COUNT_S = 3; // 센서 없이 "이마에 대기"를 누른 뒤 낱말이 나오기까지
mountSwitcher($('langBox'), { reload: true, compact: true });
$('room').textContent = t('방 {code}', { code: ROOM });
if (DEBUG) $('debug').classList.remove('hidden');

let token = null; try { token = localStorage.getItem('pcg-token'); } catch (e) {}
if (!token) { token = Math.random().toString(36).slice(2) + Date.now().toString(36); try { localStorage.setItem('pcg-token', token); } catch (e) {} }
const socket = io({ autoConnect: false, transports: ['websocket', 'polling'], tryAllTransports: true });
function send(event, data) { if (!socket.connected) return false; socket.emit('c2d', { event, data }); return true; }

let me = null;
let state = { phase: 'lobby' };
let mode = 'start'; // start | connecting | msg | idle
let readyList = [], readyInfo = null, roster = [];
let lastResult = null;
let myWord = null; // 내 낱말(큰 화면이 나에게만 보냄). 이마 자세가 아니면 화면 어디에도 글자를 넣지 않습니다.
let relayN = 0;
let solvedWord = null;
let tEnd = 0, tMax = 1;

const ps = createPhoneSettings();
ps.attach(socket); ps.mount($('setBox')); ps.bindReady($('btnGo'));
haptics.listen(socket, { slot: () => me && me.slot });

function show(id) { for (const v of document.querySelectorAll('.view')) v.classList.toggle('on', v.id === id); }
function message(title, body, btn) {
  mode = 'msg';
  $('msgT').textContent = t(title); $('msgB').textContent = body ? t(body) : '';
  $('btnMsg').classList.toggle('hidden', !btn);
  if (btn) { $('btnMsg').textContent = btn.label; $('btnMsg').onclick = btn.onClick; }
  show('vMsg');
}
function banner(text) { $('banner').textContent = text ? t(text) : ''; $('banner').classList.toggle('hidden', !text); }
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

// ---------- 자세 ----------
let sensor = false;
let up = NaN;
const classicTracker = createPoseTracker();
const relayTracker = createPoseTracker({ holdMs: 350 });
const flipper = createFlipDetector();
let pose = 'reading';
let manual = { on: false, counting: 0, timer: 0 };
function onOrientation(e) {
  if (e.beta == null && e.gamma == null) return;
  const first = !sensor;
  sensor = true; up = screenUp(e.beta, e.gamma);
  if (first) paintPlay(true);
}
function poll() {
  const now = performance.now();
  const relay = state.mode === 'relay';
  let next = pose;
  if (sensor) {
    next = (relay ? relayTracker : classicTracker).update(up, now);
    if (relay && state.stage === 'relay_play' && myWord && flashUntil < now) {
      const f = flipper.update(up);
      if (f) {
        send('flip', { result: f });
        const correct = f === 'correct';
        showFlash(correct ? t('정답!') : t('패스'), correct ? 'ok' : 'bad', 900);
        // 큰 화면에서 확인하는 신호와 같은 종류로 울려 중복을 막습니다.
        haptics.play(correct ? 'success' : 'tick', 1, { noFlash: true, silent: true });
        myWord = null;
        paintFace();
      }
    } else if (relay) flipper.update(up);
  } else next = manual.on ? 'forehead' : 'reading';
  if (next !== pose) { pose = next; paintFace(); }
  if (DEBUG) $('debug').textContent = `up ${Number.isFinite(up) ? up.toFixed(2) : '-'} pose ${pose} sensor ${sensor} word ${myWord ? 'yes' : 'no'}`;
  paintTimer();
}
setInterval(poll, 80);

let flashUntil = 0, flashTimer = 0;
function showFlash(text, kind, ms) {
  const f = $('flash');
  f.textContent = text; f.className = `on ${kind || ''}`;
  flashUntil = performance.now() + ms;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { f.className = ''; f.textContent = ''; paintFace(); }, ms);
}
function fitWord(text) {
  const W = innerWidth - 40, H = innerHeight - 60;
  const len = [...text].length;
  const lines = len > 6 ? 2 : 1;
  return Math.max(24, Math.min(W * 0.4, (W * 0.98) / Math.ceil(len / lines), (H * 0.45) / lines));
}
function paintFace() {
  const f = $('face');
  const relay = state.mode === 'relay';
  const allowed = state.phase === 'playing' && myWord && pose === 'forehead' && (!relay || (state.stage === 'relay_play' && (sensor ? flipper.armed : true)));
  if (!allowed) { f.classList.remove('on'); f.textContent = ''; return; }
  f.textContent = '';
  const w = el('div', '', myWord);
  w.style.fontSize = `${fitWord(myWord)}px`;
  f.append(w);
  f.classList.add('on');
}
$('face').addEventListener('click', () => { if (!sensor && manual.on) { manual.on = false; paintFace(); paintPlay(true); } });

function startManual() {
  clearInterval(manual.timer);
  manual.counting = MANUAL_COUNT_S;
  paintPlay(true);
  manual.timer = setInterval(() => {
    manual.counting--;
    if (manual.counting <= 0) { clearInterval(manual.timer); manual.on = true; manual.counting = 0; poll(); }
    paintPlay(true);
  }, 1000);
}

// ---------- 그리기 ----------
const chat = mountPhoneChat($('chatDock'), {
  send: (text, via) => { send('chat', { text, via }); haptics.tick(); },
  lang: { ko: 'ko-KR', en: 'en-US', ja: 'ja-JP', zh: 'zh-CN' }[lang()] || 'ko-KR',
  placeholder: t('채팅'),
  voice: true
});
const nameOf = (slot) => (state.players && state.players[slot] ? state.players[slot].name : `${slot}P`);
let paintKey = '';
function paintTimer() {
  if (state.phase !== 'playing') return;
  const left = Math.max(0, (tEnd - performance.now()) / 1000);
  const tm = $('tm');
  tm.textContent = tEnd ? Math.ceil(left) : '';
  tm.classList.toggle('late', left < 6 && !!tEnd);
  $('barFill').style.transform = `scaleX(${tEnd ? Math.max(0, Math.min(1, left / tMax)) : 0})`;
}
function paintPlay(force) {
  if (state.phase !== 'playing') return;
  const s = state;
  const iAm = me ? me.slot : 0;
  const myTurn = s.turn === iAm;
  const mePl = s.players && s.players[iAm];
  const voted = (s.voted || []).includes(iAm);
  const key = [s.mode, s.stage, s.turn, s.question, voted, JSON.stringify(s.tally), s.verdict, mePl && mePl.solved, myWord ? 1 : 0, sensor, manual.on, manual.counting, s.relay && s.relay.n, lang()].join('|');
  if (!force && key === paintKey) return;
  paintKey = key;
  const body = $('body'); body.textContent = '';
  const act = $('actions'); act.textContent = '';
  const who = $('who'); who.textContent = '';
  const relay = s.mode === 'relay';
  const turnName = nameOf(s.turn);
  let phTxt = t('채팅');
  const sub = (txt) => { const sm = el('small', '', txt); who.append(sm); };
  const title = (txt) => { who.prepend(document.createTextNode(txt)); };
  const hint = (txt) => body.append(el('div', 'hintline', txt));
  if (!relay) {
    if (mePl && mePl.solved) {
      title(t('통과! {n}위', { n: mePl.rank }));
      body.append(el('div', 'bigv yes', solvedWord ? solvedWord : '✓'));
      hint(t('남은 사람들의 질문에 답을 도와 주세요'));
    } else if (myTurn) {
      if (s.stage === 'ask') { title(t('내 질문 차례')); sub(t('예·아니오로 답할 질문을 하나만')); hint(t('아래에 쓰거나 마이크로 말해요\n폰을 이마에 대고 보여 주면 답을 받아요')); phTxt = t('질문하기 (예/아니오로 답할 수 있게)'); act.append(btn(t('바로 맞히기'), 'hot', () => send('guess_now', {}))); }
      else if (s.stage === 'vote') { title(t('다들 답하는 중')); body.append(el('div', 'qline', s.question)); body.append(tallyLine(s.tally)); }
      else if (s.stage === 'reveal') { title(t('결과')); body.append(el('div', `bigv ${s.verdict}`, t({ yes: '예', no: '아니오', maybe: '애매' }[s.verdict] || '애매'))); }
      else if (s.stage === 'guess') { title(t('내 낱말은?')); sub(t('한 번만 맞힐 수 있어요')); hint(t('쓰거나 말해서 맞혀 봐요')); phTxt = t('내 낱말은...'); act.append(btn(t('패스'), '', () => send('pass', {}))); }
      else { title(s.guess && s.guess.right ? t('정답!') : s.guess ? t('틀렸어요') : t('패스')); }
    } else {
      if (s.stage === 'vote') {
        title(t('{name} 님 질문', { name: turnName }));
        body.append(el('div', 'qline', s.question));
        const my = voteOf(iAm);
        const grid = el('div', 'votes');
        for (const [k, cls, label] of [['yes', 'y', '예'], ['no', 'n', '아니오'], ['maybe', 'm', '애매']]) {
          const b = el('button', cls + (voted && my !== k ? ' dim' : '') + (my === k ? ' pick' : ''), t(label));
          b.onclick = () => { voteMine = k; send('vote', { answer: k }); haptics.tick(); paintPlay(true); };
          grid.append(b);
        }
        body.append(grid);
        hint(t('{name} 님 이마의 낱말을 보고 답해 주세요', { name: turnName }));
      } else if (s.stage === 'reveal') { title(t('결과')); body.append(el('div', `bigv ${s.verdict}`, t({ yes: '예', no: '아니오', maybe: '애매' }[s.verdict] || '애매'))); }
      else if (s.stage === 'guess') { title(t('{name} 님이 맞히는 중', { name: turnName })); hint(t('이마의 낱말을 보여 주세요')); }
      else if (s.stage === 'between') { title(s.guess && s.guess.right ? t('정답!') : s.guess ? t('틀렸어요') : t('패스')); }
      else { title(t('{name} 님 질문 중', { name: turnName })); hint(t('폰을 이마에 대고 {name} 님 눈에 낱말이 보이게 해 주세요', { name: turnName })); }
    }
  } else {
    const r = s.relay || { scores: [0, 0], cur: null };
    const holder = r.cur ? r.cur.slot : 0;
    const team = r.cur ? r.cur.team : 0;
    const mine = mePl ? mePl.team : 0;
    title(t(team ? 'B팀' : 'A팀') + ` ${r.scores[team]}`);
    if (s.stage === 'relay_intro' || s.stage === 'relay_play') {
      if (holder === iAm) {
        sub(s.stage === 'relay_intro' ? t('이마에 폰을 대세요') : t('숙이면 정답, 젖히면 패스'));
        hint(s.stage === 'relay_intro' ? t('곧 낱말이 나와요') : t('내 낱말은 못 봐요'));
        if (!sensor && s.stage === 'relay_play') { act.append(btn(t('맞힘'), 'hot', () => { send('flip', { result: 'correct' }); showFlash(t('정답!'), 'ok', 700); }), btn(t('패스'), '', () => { send('flip', { result: 'pass' }); showFlash(t('패스'), 'bad', 700); })); }
      } else {
        sub(t('{name} 님 차례', { name: nameOf(holder) }));
        hint(mine === team ? t('이마의 낱말을 말로 설명해 주세요\n(낱말은 말하면 안 돼요)') : t('상대 팀 차례예요'));
      }
    } else hint(t('시간 끝!'));
  }
  chat.setPlaceholder(phTxt);
  // 센서가 없으면 이마에 대기 버튼
  if (!sensor && mode === 'idle' && myWord && !(relay && s.relay && s.relay.cur && s.relay.cur.slot === iAm)) {
    if (manual.counting > 0) act.append(btn(String(manual.counting), 'hot', () => {}));
    else act.append(btn(t(manual.on ? '이마에서 내리기' : '이마에 대기'), manual.on ? '' : 'hot', () => { if (manual.on) { manual.on = false; poll(); paintPlay(true); } else startManual(); }));
  }
  paintTimer();
}
let voteMine = null;
const voteOf = (slot) => (voteMine && (state.voted || []).includes(slot) ? voteMine : null);
function btn(label, cls, fn) { const b = el('button', cls, label); b.onclick = fn; return b; }
function tallyLine(tl) { const d = el('div', 'tl'); d.append(el('span', 'y', `${t('예')} ${tl.yes}`), el('span', 'n', `${t('아니오')} ${tl.no}`), el('span', 'm', `${t('애매')} ${tl.maybe}`)); return d; }

function showWait() {
  show('vWait');
  const over = state.phase === 'over';
  const mineReady = me && readyList.includes(me.slot);
  const go = $('btnGo'); go.disabled = false; go.classList.remove('ready');
  $('waitT').textContent = over ? t('결과') : t('대기실');
  $('waitB').textContent = over ? '' : t('폰을 이마에 대면 남들만 낱말을 봐요.');
  if (mineReady) { go.textContent = ''; go.append(t('준비 완료 ✓'), el('small', '', t('다른 사람을 기다려요'))); go.disabled = true; go.classList.add('ready'); }
  else go.textContent = over ? t('다시 하기') : t('준비');
  const box = $('waitChips'); box.textContent = '';
  if (roster.length) { const c = el('div', 'chip', t('참가 인원')); c.append(el('b', '', t('{n}명', { n: roster.length }))); box.append(c); }
  const res = $('res');
  if (over && lastResult) {
    res.classList.remove('hidden');
    $('resT').textContent = t(lastResult.text || '');
    $('resW').textContent = lastResult.mode === 'relay' ? '' : t('내 낱말: {w}', { w: lastResult.word || '' });
  } else res.classList.add('hidden');
  paintReadyRow();
}
function paintReadyRow() {
  const row = $('readyRow');
  if (!readyInfo || !roster.length || state.phase === 'playing') { row.classList.add('hidden'); return; }
  row.classList.remove('hidden'); row.textContent = '';
  row.append(el('div', 'rr-h', readyList.length >= roster.length ? t('모두 준비 완료!') : t('준비 {a}/{b}', { a: readyList.length, b: roster.length })));
  for (const p of roster) { const s = el('span', 'rr' + (readyList.includes(p.slot) ? ' on' : '') + (p.connected === false ? ' away' : ''), p.name); s.style.setProperty('--pc', p.color); row.append(s); }
}
function render() {
  if (!me || mode === 'start' || mode === 'connecting' || mode === 'msg') return;
  if (state.phase === 'playing') { show('vPlay'); paintPlay(); paintFace(); return; }
  paintFace(); showWait();
}
let wakeLock = null;
function keepAwake() { if (!navigator.wakeLock || document.hidden || wakeLock) return; navigator.wakeLock.request('screen').then((l) => { wakeLock = l; l.addEventListener('release', () => { wakeLock = null; }); }).catch(() => {}); }

// ---------- 접속 ----------
let noRoomTries = 0;
function join() { mode = 'connecting'; $('msgT').textContent = t('들어가는 중…'); $('msgB').textContent = t('큰 화면과 연결하고 있어요.'); show('vMsg'); if (socket.connected) socket.emit('join', { role: 'controller', room: ROOM, token }); else socket.connect(); }
socket.on('connect', () => { banner(''); socket.emit('join', { role: 'controller', room: ROOM, token }); });
socket.on('disconnect', () => { if (me) banner('서버 연결이 끊겼어요. 다시 잇는 중…'); });
socket.on('assigned', (p) => {
  if (!p || p.game !== 'forehead') { location.replace(`${p && p.game && p.game !== 'baseball' ? `/play/${p.game}/` : '/play/'}?room=${encodeURIComponent((p && p.code) || ROOM)}`); return; }
  me = p; document.documentElement.style.setProperty('--c', p.color);
  haptics.config({ color: p.color });
  $('me').textContent = p.name;
  if (mode === 'connecting' || mode === 'msg') mode = 'idle';
  send('calibrate', {}); // 다시 붙었을 때 큰 화면이 내 낱말을 다시 보내 줍니다
  render();
});
socket.on('players', (pl) => { roster = pl && Array.isArray(pl.players) ? pl.players : []; if (state.phase !== 'playing') render(); });
socket.on('ready_state', (st) => { readyInfo = st || null; readyList = st && Array.isArray(st.ready) ? st.ready : []; if (state.phase !== 'playing') render(); });
socket.on('display_status', ({ connected } = {}) => { banner(connected ? '' : '큰 화면이 꺼져 있어요. 다시 열리면 이어서 해요.'); });
socket.on('no_room', () => {
  if (noRoomTries++ < 15) { message('방에 다시 연결하는 중', '잠시만 기다려 주세요.'); setTimeout(() => socket.connected && socket.emit('join', { role: 'controller', room: ROOM, token }), 2000); return; }
  message('방을 찾을 수 없어요', '큰 화면의 QR을 다시 찍어 주세요.');
});
socket.on('room_full', () => message('10명이 꽉 찼어요', '빈자리가 생기면 다시 찍어 주세요.'));
socket.on('replaced', () => message('다른 탭에서 열었어요', '마지막으로 연 화면에서 조작해요.'));
socket.on('room_closed', () => message('방이 닫혔어요', '큰 화면의 새 QR을 찍어 주세요.'));
socket.on('game_state', (s) => {
  const prev = state;
  state = s && typeof s === 'object' ? s : { phase: 'lobby' };
  if (state.phase === 'playing' && prev.phase !== 'playing') { lastResult = null; readyList = []; readyInfo = null; solvedWord = null; voteMine = null; manual.on = false; flipper.reset(); classicTracker.reset(); relayTracker.reset(); }
  if (state.phase !== 'playing' && prev.phase === 'playing') { myWord = null; manual.on = false; clearInterval(manual.timer); manual.counting = 0; }
  if (state.stage !== prev.stage && state.stage === 'vote') voteMine = null;
  if (state.phase === 'playing' && state.stage === 'guess' && prev.stage !== 'guess' && me && state.turn === me.slot) {
    haptics.play('great', 1, { noFlash: true, silent: true });
  }
  tMax = Math.max(1, state.tMax || 1); tEnd = state.phase === 'playing' ? performance.now() + (state.tLeft || 0) * 1000 : 0;
  render();
});
socket.on('word', (w) => { myWord = w && typeof w.word === 'string' ? w.word : null; relayN = (w && w.n) || 0; if (myWord) flipper.reset(); paintFace(); paintPlay(true); });
socket.on('cue', (c) => {
  if (!c || typeof c.text !== 'string') return;
  if (c.word) solvedWord = c.word;
  if (state.mode === 'relay') return; // 빨리 맞히기는 뒤집을 때 바로 보여 줍니다
  if (c.kind === 'bad') haptics.play('warn', 1, { noFlash: true, silent: true });
  showFlash(t(c.text), c.kind === 'ok' ? 'ok' : 'bad', 1100);
  paintPlay(true);
});
socket.on('result', (r) => { lastResult = r && typeof r === 'object' ? r : null; if (r && r.word) solvedWord = r.word; render(); });

// ---------- 버튼 ----------
$('btnStart').addEventListener('click', async () => {
  if (mode !== 'start') return;
  mode = 'connecting'; $('btnStart').disabled = true;
  keepAwake(); haptics.unlock();
  await requestMotionPermission(); // 탭 안에서: iOS 는 움직임·방향 허락을 한 번에 묻습니다
  addEventListener('deviceorientation', onOrientation);
  if (!ROOM) { message('방 코드가 없어요', '큰 화면의 QR을 찍어 주세요.'); return; }
  join();
  setTimeout(() => { if (!sensor) { banner('기울기 센서가 없어서 버튼으로 해요'); setTimeout(() => banner(''), 4000); paintPlay(true); } }, SENSOR_WAIT_MS);
});
$('btnGo').addEventListener('click', () => {
  keepAwake();
  if (!me) return;
  if (readyList.includes(me.slot) && state.phase !== 'playing') return;
  if (send('start_game', {})) { haptics.tick(); if (!readyList.includes(me.slot)) readyList = [...readyList, me.slot]; render(); }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && mode !== 'start') keepAwake(); render(); });

// 시험용: 센서 없이 자세를 흉내 냅니다(처음 화면은 시작 버튼을 눌러야 열립니다).
window.__foreheadPhone = {
  get state() { return state; }, get me() { return me; }, get myWord() { return myWord; }, get pose() { return pose; }, get sensor() { return sensor; },
  feedUp(v, beta, gamma) { onOrientation({ beta: beta ?? Math.acos(Math.max(-1, Math.min(1, v))) * 180 / Math.PI, gamma: gamma ?? 0 }); },
  poll, send, socket, chat, start: () => $('btnStart').click()
};
