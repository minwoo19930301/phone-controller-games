import { practiceView } from '/draw/practice-view.js';
// 그려서 맞혀요 폰. 그리는 차례에는 제시어를 고르고 손가락으로 그리고, 아닐 때는 채팅(글·말)으로 맞힙니다.
// 보내는 것: stroke {r,i,o,c,w,e,p,d}(약 30 Hz 묶음, 잃으면 안 되므로 volatile 아님) / undo {r,n} / clear {r}(public/draw/strokes.mjs),
//   pick {i}, chat {text, via}, calibrate, start_game(준비)
// 받는 것: game_state(비밀 없음: stage, drawer, left, hint ...), word {r, choices | word}(그리는 사람에게만), cue {text, vars, kind}, result, haptic
// 다시 붙으면(assigned·큰 화면 다시 연결) 이미 그린 획을 통째로 다시 보냅니다(큰 화면은 같은 번호면 덮어써서 겹치지 않음).
// 시험: ?debug  window.__drawPhone
import { haptics } from '/common/haptics.js';
import { createPhoneSettings } from '/common/phone-settings.js';
import { mountPhoneChat } from '/common/chat.js';
import { t, mountSwitcher, lang } from '/common/i18n.js';
import { COLORS, BRUSH, PAPER, paintStrokes, resendMessages } from '/draw/strokes.mjs';

const $ = (id) => document.getElementById(id);
if (lang() === 'en') { // 사전이 있는 영어만 번역 위젯을 막습니다(일본어·중국어는 사전이 없어 위젯이 옮깁니다)
   document.documentElement.classList.add('notranslate'); document.body.classList.add('notranslate');
}
if (lang() !== 'ko') { // 번역 모듈이 정적 글자를 한 번 훑고 지나가므로, 한글 글자 마디를 새 마디로 바꿔 다시 번역되게 합니다
  const tw = document.createTreeWalker(document.body, 4);
  const nodes = [];
  for (let n = tw.nextNode(); n; n = tw.nextNode()) if (/[가-힣]/.test(n.nodeValue) && !(n.parentElement && n.parentElement.closest('script,style'))) nodes.push(n);
  for (const n of nodes) n.replaceWith(document.createTextNode(n.nodeValue));
}
document.title = t('그려서 맞혀요 컨트롤러');
mountSwitcher($('langBox'), { reload: true, compact: true });

const params = new URLSearchParams(location.search);
const ROOM = (params.get('room') || '').toUpperCase();
const DEBUG = params.has('debug');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const SEND_MS = 33; // 점 묶음 보내는 간격(약 30 Hz)
const MIN_STEP = 3; // 이보다 가까운 점은 건너뜁니다(1000 기준 좌표)
const COLORS_BY_SLOT = { 1: '#ff5a5f', 2: '#3ab4ff', 3: '#ffc93c', 4: '#5ee07a', 5: '#c77dff', 6: '#ff8fd1', 7: '#3ee6d6', 8: '#ff9b3d', 9: '#b6f03c', 10: '#f4f6fa', 11: '#88a5ff', 12: '#ff965f', 13: '#78edbd', 14: '#ff77a1' };
for (let s = 15; s <= 20; s++) COLORS_BY_SLOT[s] = `hsl(${Math.round((s * 137.508) % 360)} 100% 60%)`;
$('room').textContent = ROOM ? t('방 {code}', { code: ROOM }) : '';

// 키보드가 올라와도 화면이 눌려 들어가지 않게 보이는 높이를 따라갑니다
function fitVh() { const v = window.visualViewport; document.documentElement.style.setProperty('--vh', `${Math.round(v ? v.height : innerHeight)}px`); }
if (window.visualViewport) { visualViewport.addEventListener('resize', fitVh); visualViewport.addEventListener('scroll', fitVh); }
addEventListener('resize', fitVh); fitVh();

let token = null;
try { token = localStorage.getItem('pcg-token'); } catch (e) { /* 저장소 막힘 */ }
if (!token) { token = Math.random().toString(36).slice(2) + Date.now().toString(36); try { localStorage.setItem('pcg-token', token); } catch (e) { /* 무시 */ } }
const socket = io({ autoConnect: false, transports: ['websocket', 'polling'], tryAllTransports: true });
function send(event, data, volatile) {
  if (!socket.connected) return false;
  (volatile ? socket.volatile : socket).emit('c2d', { event, data });
  return true;
}
const soloView=practiceView($('practice'),{submit:(event,d)=>{
  if (send(event,d) && event==='pick') haptics.tick();
}});
let pendingRestore=null;
const ps = createPhoneSettings();
ps.attach(socket); ps.mount($('setBox')); ps.bindReady($('btnGo'));
haptics.listen(socket, { slot: () => me && me.slot });

let me = null;
let state = { phase: 'lobby' };
let stateAt = 0; // game_state 를 받은 시각(남은 시간 계산)
let mode = 'start'; // start | connecting | msg | idle
let roster = [];
let readyInfo = null;
let readyList = [];
let lastResult = null;
let noRoomTries = 0;
let bannerText = '';
let myWord = null; // 그리는 사람이 받은 { r, choices | word }
let pickedIdx = -1;
const dr = { r: -1, strokes: [], color: 0, size: 1, eraser: false, cur: null, dirty: true };
let myGain = 0; // 이번 차례에 내가 얻은 점수
const logLines = []; // 맞히는 사람이 받은 개인 안내

// ---------- 화면 도구 ----------
function show(id) { for (const v of document.querySelectorAll('.view')) v.classList.toggle('on', v.id === id); }
function message(title, body) { soloView.close(); mode = 'msg'; $('msgT').textContent = t(title); $('msgB').textContent = body ? t(body) : ''; show('vMsg'); }
function banner(text) { bannerText = text; $('banner').textContent = text; $('banner').classList.toggle('hidden', !text); }
function flash(color) { const f = $('flash'); f.style.background = color; f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); }
const leftMs = () => Math.max(0, (state.left || 0) - (Date.now() - stateAt));
const lg = () => (lang() === 'en' ? 'en-US' : 'ko-KR');

// ---------- 채팅(맞히기) ----------
const chat = mountPhoneChat($('chatBox'), { send: (text, via) => send('chat', { text, via }), lang: lg(), placeholder: t('정답을 쓰거나 말해요'), voice: true });
chat.setEnabled(false);

// ---------- 그림판 ----------
const cv = $('cv');
const cctx = cv.getContext('2d');
let cvSize = 0;
function layoutCanvas() {
  const w = $('cvWrap').getBoundingClientRect();
  const size = Math.floor(Math.min(w.width, w.height));
  if (size < 60 || size === cvSize) return;
  cvSize = size;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  cv.style.width = `${size}px`; cv.style.height = `${size}px`;
  cv.width = Math.round(size * dpr); cv.height = Math.round(size * dpr);
  dr.dirty = true;
}
function repaintCanvas() {
  if (!dr.dirty) return;
  dr.dirty = false;
  paintStrokes(cctx, dr.strokes, cv.width, PAPER);
}
function resetDrawing(r) { dr.r = r; dr.strokes = []; dr.cur = null; dr.dirty = true; myGain = 0; }
const canDraw = () => state.phase === 'playing' && state.stage === 'draw' && me && state.drawer === me.slot && myWord && myWord.word && myWord.r === state.r;
function pt(e) {
  const r = cv.getBoundingClientRect();
  return [clamp(Math.round(((e.clientX - r.left) / r.width) * 1000), 0, 1000), clamp(Math.round(((e.clientY - r.top) / r.height) * 1000), 0, 1000)];
}
function sendStroke(s, i, final) {
  const n = s.p.length / 2;
  if (n === s.sent && !final) return;
  const o = s.sent;
  const p = s.p.slice(o * 2);
  if (send('stroke', { r: dr.r, i, o, c: s.c, w: s.w, e: s.e ? 1 : 0, p, d: final ? 1 : 0 })) s.sent = n;
}
let activeId = null;
cv.addEventListener('pointerdown', (e) => {
  if (!canDraw() || activeId != null) return;
  e.preventDefault();
  try { cv.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
  activeId = e.pointerId;
  const [x, y] = pt(e);
  const s = { c: dr.color, w: dr.size, e: dr.eraser ? 1 : 0, p: [x, y], d: 0, sent: 0 };
  dr.strokes.push(s); dr.cur = s; dr.dirty = true;
  sendStroke(s, dr.strokes.length - 1, false);
  haptics.tick && haptics.tick();
});
cv.addEventListener('pointermove', (e) => {
  if (e.pointerId !== activeId || !dr.cur) return;
  e.preventDefault();
  const list = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
  const s = dr.cur;
  for (const ev of list.length ? list : [e]) {
    const [x, y] = pt(ev);
    const lx = s.p[s.p.length - 2], ly = s.p[s.p.length - 1];
    if (Math.abs(x - lx) + Math.abs(y - ly) < MIN_STEP) continue;
    if (s.p.length < 3000) s.p.push(x, y);
  }
  dr.dirty = true;
});
function endStroke(e) {
  if (e.pointerId !== activeId) return;
  activeId = null;
  const s = dr.cur; dr.cur = null;
  if (!s) return;
  s.d = 1;
  sendStroke(s, dr.strokes.indexOf(s), true);
}
cv.addEventListener('pointerup', endStroke);
cv.addEventListener('pointercancel', endStroke);
setInterval(() => { // 그리는 동안 약 30 Hz 로 새 점을 묶어 보냅니다
  if (dr.cur) sendStroke(dr.cur, dr.strokes.indexOf(dr.cur), false);
}, SEND_MS);
function resendAll() { // 다시 붙었을 때: 이번 차례 그림 전부(같은 번호는 덮어씀)
  if (!me || dr.r < 0 || !dr.strokes.length) return;
  for (const m of resendMessages(dr.r, dr.strokes)) send(m.ev, m.d);
  for (const s of dr.strokes) s.sent = s.p.length / 2;
}

// 도구
function buildTools() {
  $('swatches').innerHTML = COLORS.map((c, i) => `<button class="sw" data-c="${i}" style="background:${c}" aria-label="${c}"></button>`).join('');
  paintTools();
}
function paintTools() {
  document.querySelectorAll('.sw').forEach((b) => b.classList.toggle('on', !dr.eraser && Number(b.dataset.c) === dr.color));
  document.querySelectorAll('.tb[data-w]').forEach((b) => b.classList.toggle('on', Number(b.dataset.w) === dr.size));
  $('tbEraser').classList.toggle('on', dr.eraser);
  $('tbUndo').disabled = !dr.strokes.length;
  $('tbClear').disabled = !dr.strokes.length;
}
document.addEventListener('click', (e) => {
  const sw = e.target.closest('.sw'); if (sw) { dr.color = Number(sw.dataset.c); dr.eraser = false; paintTools(); return; }
  const tb = e.target.closest('.tb[data-w]'); if (tb) { dr.size = Number(tb.dataset.w); paintTools(); }
});
$('tbEraser').addEventListener('click', () => { dr.eraser = !dr.eraser; paintTools(); });
$('tbUndo').addEventListener('click', () => {
  if (!canDraw() || !dr.strokes.length) return;
  dr.strokes.pop(); dr.cur = null; dr.dirty = true;
  send('undo', { r: dr.r, n: dr.strokes.length }); paintTools();
});
$('tbClear').addEventListener('click', () => {
  if (!canDraw() || !dr.strokes.length) return;
  dr.strokes = []; dr.cur = null; dr.dirty = true;
  send('clear', { r: dr.r }); paintTools();
});
buildTools();

// ---------- 화면 고르기 ----------
function pane(id) {
  for (const p of document.querySelectorAll('.pane')) p.classList.toggle('on', p.id === id);
  const drawer = id === 'pPick' || id === 'pDraw';
  $('chatBox').classList.toggle('hidden', drawer);
  if (id === 'pDraw') requestAnimationFrame(() => { layoutCanvas(); });
}
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
function timerUi(tmId, barId, dur) {
  const l = leftMs() / 1000;
  const tm = $(tmId);
  const sec = String(Math.ceil(l));
  if (tm.textContent !== sec) tm.textContent = sec;
  tm.classList.toggle('low', state.stage === 'draw' && l <= 10);
  if (barId) $(barId).style.transform = `scaleX(${clamp(dur > 0 ? l / dur : 0, 0, 1)})`;
}
function paintHintRow(cells, full) {
  const box = $('gHint');
  const key = (cells || []).join('|');
  if (box.dataset.k === key) return;
  box.dataset.k = key; box.textContent = '';
  for (const c of cells || []) {
    if (c === ' ') { box.append(el('span', 'hc gap')); continue; }
    box.append(el('span', `hc${c === '_' ? '' : /[ㄱ-ㅎ]/.test(c) ? ' cho' : ' show'}`, c === '_' ? '' : c));
  }
}
function renderPlay() {
  const st = state;
  const slot = me.slot;
  const isDrawer = st.drawer === slot;
  const name = (st.players || []).find((p) => p.slot === st.drawer);
  const dname = name ? name.name : `${st.drawer}P`;
  $('myScore').classList.remove('hidden');
  $('myScore').textContent = String((st.scores && st.scores[slot]) || 0);
  if (st.stage === 'pick') {
    if (isDrawer) {
      pane('pPick');
      $('pickWho').textContent = t('내 차례예요');
      const ch = myWord && myWord.r === st.r && myWord.choices ? myWord.choices : null;
      const box = $('picks');
      const key = ch ? ch.join('|') + pickedIdx : '';
      if (box.dataset.k !== key) {
        box.dataset.k = key; box.textContent = '';
        if (ch) ch.forEach((w, i) => { const b = el('button', `pk${i === pickedIdx ? ' on' : ''}`, w); b.addEventListener('click', () => { if (pickedIdx >= 0) return; pickedIdx = i; send('pick', { i }); haptics.tick && haptics.tick(); renderPlay(); }); box.append(b); });
        else box.append(el('div', 'pk-s', t('제시어를 받는 중…')));
      }
      $('pickS').textContent = pickedIdx >= 0 ? t('정했어요! 곧 시작해요') : t('시간이 지나면 저절로 정해져요');
    } else {
      pane('pGuess');
      $('gWho').textContent = t('{name} 님이 제시어를 고르는 중', { name: dname });
      $('gH').textContent = t('곧 그림이 시작돼요'); $('gS').textContent = t('잠깐 기다려요');
      paintHintRow([], ''); $('log').textContent = '';
      chat.setEnabled(true);
    }
  } else if (st.stage === 'draw') {
    if (isDrawer) {
      pane('pDraw');
      if (myWord && myWord.r === st.r && myWord.word) $('drawWord').innerHTML = `${esc(t('그릴 낱말'))}<b>${esc(myWord.word)}</b>`;
      else $('drawWord').textContent = t('제시어를 받는 중…');
      layoutCanvas(); paintTools();
    } else {
      pane('pGuess');
      const got = (st.guessed || []).includes(slot);
      $('gWho').textContent = t('{name} 그리는 중', { name: dname });
      paintHintRow(st.hint || [], '');
      $('gH').textContent = got ? t('정답! 다른 사람을 기다려요') : t('큰 화면을 보고 맞혀요');
      $('gH').className = `gh${got ? ' okbadge' : ''}`;
      $('gS').textContent = got ? '' : t('글자 수 {n}', { n: st.len || 0 });
      chat.setEnabled(!got);
      chat.setPlaceholder(got ? t('이미 맞혔어요') : t('정답을 쓰거나 말해요'));
    }
  } else { // reveal
    pane('pReveal');
    $('rvW').textContent = st.word || '';
    const mine = (st.gains || []).find((g) => g.slot === slot);
    $('rvP').textContent = mine ? `+${mine.pts}` : '';
    $('rvS').textContent = isDrawer ? t('내 그림이었어요') : mine ? t('맞혔어요!') : t('아쉬워요. 다음엔 맞혀요!');
    chat.setEnabled(!isDrawer);
    chat.setPlaceholder(t('한마디 남겨요'));
    $('gH').className = 'gh';
  }
  tickTimers();
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function tickTimers() {
  if (state.phase !== 'playing') return;
  if (state.stage === 'pick') { timerUi('pickTm', null, state.dur); timerUi('gTm', 'gBar', state.dur); }
  else if (state.stage === 'draw') { timerUi('drawTm', 'drawBar', state.dur); timerUi('gTm', 'gBar', state.dur); }
}
setInterval(tickTimers, 200);

function paintReadyRow() {
  const box = $('readyRow'); const st = readyInfo;
  if (!st || !Array.isArray(st.players) || !st.players.length || state.phase === 'playing') { box.classList.add('hidden'); return; }
  const ready = new Set(st.ready || []); const away = new Set(st.away || []);
  const waitFor = st.players.filter((s) => !ready.has(s));
  const mine = me && ready.has(me.slot);
  const head = !waitFor.length ? t('모두 준비 완료!') : mine ? t('{names} 기다리는 중', { names: waitFor.map((s) => `${s}P`).join('·') }) : t('준비 {a}/{b}', { a: ready.size, b: st.players.length });
  box.textContent = ''; box.append(el('span', 'rr-h', head));
  for (const s of st.players) {
    const r = el('span', `rr${ready.has(s) ? ' on' : ''}${away.has(s) ? ' away' : ''}${me && s === me.slot ? ' mine' : ''}`, `${s}P${ready.has(s) ? ' ✓' : ''}`);
    r.style.setProperty('--pc', COLORS_BY_SLOT[s] || '#fff'); box.append(r);
  }
  box.classList.remove('hidden');
}
function myResult() { if (lastResult) return lastResult; const rs = state && state.results; return rs && me ? rs[me.slot] || rs[String(me.slot)] || null : null; }
function showWait() {
  show('vWait'); mode = 'idle';
  const over = state.phase === 'over';
  const mineReady = me && readyList.includes(me.slot);
  const go = $('btnGo'); go.disabled = false; go.classList.remove('ready');
  $('waitT').textContent = over ? t('최종 결과') : t('대기실');
  const alone=roster.filter(p=>p.connected).length===1;
  $('waitB').textContent = alone ? t('혼자 준비하면 연습, 두 명부터는 대전이에요.') : over ? '' : t('큰 화면에서 시작하면 바로 들어가요');
  if (mineReady) { go.textContent = ''; go.append(t('준비 완료 ✓'), el('small', '', t('큰 화면에서 시작해요'))); go.disabled = true; go.classList.add('ready'); }
  else go.textContent = alone ? t('혼자 연습 준비') : over ? t('다시 준비') : t('준비');
  const box = $('waitChips'); box.textContent = '';
  if (roster.length) { const c = el('span', 'chip', `${t('참가 인원')} `); c.append(el('b', '', t('{n}명', { n: roster.length }))); box.append(c); }
  const r = over ? myResult() : null;
  $('res').classList.toggle('hidden', !r);
  if (r) { $('resRank').textContent = t('{n}위', { n: r.rank }); $('resText').textContent = t('{n}점', { n: r.score }); }
  $('myScore').classList.toggle('hidden', !over);
  if (over && me) $('myScore').textContent = String((state.scores && state.scores[me.slot]) || 0);
  paintReadyRow();
}
function render() {
  if (!me) return;
  if (mode === 'start' || mode === 'connecting' || mode === 'msg') return;
  if (state.phase==='playing' && state.practice) {
    const s=state.practice;
    show(null);
    chat.setEnabled(false);
    soloView.show(s,me.slot);
    if(pendingRestore?.session===s.session && pendingRestore.practiceRestore.r===s.rev) {
      soloView.restore(pendingRestore.practiceRestore);
      pendingRestore=null;
    }
    return;
  }
  soloView.close();
  if (state.phase === 'playing' && state.stage) { show('vPlay'); renderPlay(); return; }
  showWait();
}

// ---------- 소켓 ----------
function join() {
  mode = 'connecting'; $('msgT').textContent = t('들어가는 중…'); $('msgB').textContent = t('큰 화면과 연결하고 있어요.'); show('vMsg');
  if (socket.connected) socket.emit('join', { role: 'controller', room: ROOM, token }); else socket.connect();
}
socket.on('connect', () => { if (bannerText === t('서버 연결이 끊겼어요. 다시 잇는 중…')) banner(''); socket.emit('join', { role: 'controller', room: ROOM, token }); });
socket.on('disconnect', () => { if (me) banner(t('서버 연결이 끊겼어요. 다시 잇는 중…')); });
socket.on('assigned', (p) => {
  if (!p || p.game !== 'draw') { location.replace(`${p && p.game && p.game !== 'baseball' ? `/play/${p.game}/` : '/play/'}?room=${encodeURIComponent((p && p.code) || ROOM)}`); return; }
  me = p; noRoomTries = 0;
  document.documentElement.style.setProperty('--c', p.color || COLORS_BY_SLOT[p.slot] || '#ffd23f');
  haptics.config({ color: p.color });
  $('me').textContent = p.name || `${p.slot}P`;
  if (mode === 'connecting' || mode === 'msg') mode = 'idle';
  send('calibrate', {});
  setTimeout(resendAll, 300); // 끊겼다 돌아온 그리는 사람: 큰 화면에 그림을 다시 채웁니다
  render();
});
socket.on('players', (pl) => { roster = pl && Array.isArray(pl.players) ? pl.players : []; if (state.phase !== 'playing') render(); });
socket.on('ready_state', (st) => { readyInfo = st || null; readyList = st && Array.isArray(st.ready) ? st.ready : []; if (state.phase !== 'playing') render(); });
socket.on('display_status', ({ connected } = {}) => { banner(connected ? '' : t('큰 화면이 꺼져 있어요. 다시 열리면 이어서 해요.')); if (connected) setTimeout(resendAll, 300); render(); });
socket.on('no_room', () => {
  if (noRoomTries++ < 15) { message('방에 다시 연결하는 중', '잠시만 기다려 주세요.'); setTimeout(() => socket.connected && socket.emit('join', { role: 'controller', room: ROOM, token }), 2000); return; }
  message('방을 찾을 수 없어요', '큰 화면의 QR을 다시 찍어 주세요.');
});
socket.on('room_full', () => message('20명이 꽉 찼어요', '빈자리가 생기면 다시 찍어 주세요.'));
socket.on('replaced', () => message('다른 탭에서 열었어요', '마지막으로 연 화면에서 조작해요.'));
socket.on('room_closed', () => message('방이 닫혔어요', '큰 화면의 새 QR을 찍어 주세요.'));
socket.on('game_state', (s) => {
  const prev = state;
  state = s && typeof s === 'object' ? s : { phase: 'lobby' };
  stateAt = Date.now();
  if (me && state.phase === 'playing' && state.stage === 'pick' && state.drawer === me.slot &&
      (prev.stage !== 'pick' || prev.r !== state.r)) {
    haptics.buzz([18, 50, 18], { noFlash: true, silent: true });
  }
  if (state.phase === 'playing' && prev.phase !== 'playing') { lastResult = null; readyList = []; readyInfo = null; logLines.length = 0; }
  if (state.phase === 'playing' && state.r != null && state.r !== dr.r) { resetDrawing(state.r); pickedIdx = -1; $('log').textContent = ''; paintTools(); }
  render();
});
socket.on('word', (w) => {
  if (!w || typeof w !== 'object') return;
  if(w.practiceRestore) { pendingRestore=w; render(); return; }
  if (w.r !== dr.r) { resetDrawing(w.r); pickedIdx = -1; }
  myWord = w;
  render();
});
socket.on('cue', (c) => {
  if (!c || typeof c.text !== 'string') return;
  const text = t(c.text, c.vars && typeof c.vars === 'object' ? c.vars : undefined);
  const kind = c.kind || 'info';
  const log = $('log');
  const ln = el('div', `ln ${kind}`, text);
  log.append(ln);
  while (log.children.length > 3) log.firstElementChild.remove();
  setTimeout(() => ln.remove(), 6000);
  if (kind === 'good') flash('rgba(94,224,122,.45)');
  else if (kind === 'close') flash('rgba(255,210,63,.4)');
});
socket.on('result', (r) => { lastResult = r && typeof r === 'object' ? r : null; render(); });

// ---------- 버튼 ----------
if(!ROOM) $('btnStart').textContent=t('혼자 연습');
function keepAwake() { if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {}); }
$('btnStart').addEventListener('click', () => {
  if (mode !== 'start') return;
  mode = 'connecting'; $('btnStart').disabled = true; keepAwake(); haptics.unlock();
  if (!ROOM) { location.replace('/draw/?practice=1'); return; }
  join();
});
$('btnGo').addEventListener('click', () => {
  keepAwake();
  if (!me) return;
  if (readyList.includes(me.slot) && state.phase !== 'playing') return;
  if (send('start_game', {})) { haptics.tick(); if (!readyList.includes(me.slot)) readyList = [...readyList, me.slot]; render(); }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden && mode !== 'start') keepAwake(); render(); });
addEventListener('resize', () => { layoutCanvas(); });
// 뒤로 가기·당겨서 새로고침으로 그림이 날아가지 않게
try { history.pushState({ pcg: 1 }, ''); addEventListener('popstate', () => { try { history.pushState({ pcg: 1 }, ''); } catch (e) { /* 무시 */ } }); } catch (e) { /* 무시 */ }

(function loop() { repaintCanvas(); requestAnimationFrame(loop); })();
if (DEBUG) setInterval(() => { $('debug').textContent = `mode ${mode} phase ${state.phase} stage ${state.stage} slot ${me ? me.slot : '-'} r ${dr.r} strokes ${dr.strokes.length} word ${myWord ? myWord.word || '(choices)' : '-'}`; }, 300);
window.__drawPhone = { get state() { return state; }, get me() { return me; }, get mode() { return mode; }, dr, send, socket, chat, resendAll, get myWord() { return myWord; }, render };
