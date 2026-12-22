// 마피아 게임 폰: 역할을 몰래 받고(꾹 눌러야 보임), 밤엔 몰래 고르고, 낮엔 말하거나 채팅해서 투표합니다.
// 화면 → 폰: game_state(공개) you(나만 아는 정보) chat(채팅 줄) check(경찰 결과) result cue
// 폰 → 화면: act vote verdict chat seen calibrate start_game
import { haptics } from '/common/haptics.js';
import { createPhoneSettings } from '/common/phone-settings.js';
import { t as T, lang, mountSwitcher } from '/common/i18n.js';
import { mountPhoneChat } from '/common/chat.js';
import { ROLE_KO } from '/mafia/logic.mjs';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const ROOM = (params.get('room') || '').toUpperCase();
const DEBUG = params.has('debug');
$('room').textContent = ROOM ? T('방 {code}', { code: ROOM }) : '';
mountSwitcher($('langBox'), { reload: true, compact: true });

const COLORS = { 1: '#ff5a5f', 2: '#3ab4ff', 3: '#ffc93c', 4: '#5ee07a', 5: '#c77dff', 6: '#ff8fd1', 7: '#3ee6d6', 8: '#ff9b3d', 9: '#b6f03c', 10: '#f4f6fa' };
const PLAY_URL = (g) => (g === 'baseball' ? '/play/' : `/play/${g}/`);
const SPEECH = { ko: 'ko-KR', en: 'en-US', ja: 'ja-JP', zh: 'zh-CN' };
const LOG_MAX = 40;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let token = null;
try { token = localStorage.getItem('pcg-token'); } catch (e) { /* 저장소 없음 */ }
if (!token) {
  token = Math.random().toString(36).slice(2) + Date.now().toString(36);
  try { localStorage.setItem('pcg-token', token); } catch (e) { /* 저장소 없음 */ }
}
const socket = io({ autoConnect: false, transports: ['websocket', 'polling'], tryAllTransports: true });
function send(event, data) {
  if (!socket.connected) return false;
  socket.emit('c2d', { event, data });
  return true;
}

let me = null;
let state = { phase: 'lobby' };
let stateAt = 0;
let you = null; // 나만 아는 정보(역할, 동료, 조사 결과)
let mode = 'start'; // start | connecting | msg | wait | play
let readyList = [];
let readyInfo = null;
let lastResult = null;
let noRoomTries = 0;
let stageKey = '';
let pick = { night: null, vote: undefined, verdict: undefined };
let holding = false;
let seenSent = false;
const chatLog = [];

function show(id) {
  if (id !== 'vPlay' && holding) holdOff();
  for (const v of document.querySelectorAll('.view')) v.classList.toggle('on', v.id === id);
}
function message(t, b, btn) {
  mode = 'msg';
  $('msgT').textContent = t;
  $('msgB').textContent = b || '';
  $('btnMsg').classList.toggle('hidden', !btn);
  if (btn) { $('btnMsg').textContent = btn.label; $('btnMsg').onclick = btn.onClick; }
  show('vMsg');
}
function banner(text) { $('banner').textContent = text || ''; $('banner').classList.toggle('hidden', !text); }
let toastTimer = null;
function toast(text, ms = 3000) {
  banner(T(text));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => banner(''), ms);
}
function flash() { const f = $('flash'); f.className = ''; void f.offsetWidth; f.className = 'go'; }

const ps = createPhoneSettings();
ps.attach(socket);
ps.mount($('setBox'));
ps.bindReady($('btnGo'));
haptics.listen(socket, { slot: () => me && me.slot });

// ---------- 채팅 ----------
const chat = mountPhoneChat($('chatBox'), {
  send: (text, via) => send('chat', { text, via }),
  lang: SPEECH[lang()] || 'ko-KR',
  placeholder: T('채팅 입력'),
  voice: true
});
function addChat(m) {
  chatLog.push(m);
  while (chatLog.length > LOG_MAX) chatLog.shift();
  paintChat();
}
function paintChat() {
  const box = $('chatLog');
  const stick = box.scrollTop + box.clientHeight >= box.scrollHeight - 30;
  box.textContent = '';
  for (const m of chatLog) {
    const row = document.createElement('div');
    row.className = `cm ${m.scope || 'pub'}`;
    row.style.setProperty('--pc', m.color || '#fff');
    const n = document.createElement('span');
    n.className = 'cn';
    n.textContent = m.name || '?';
    const tx = document.createElement('span');
    tx.textContent = (m.via === 'voice' ? '🎤 ' : '') + m.text;
    row.append(n, tx);
    box.appendChild(row);
  }
  if (stick) box.scrollTop = box.scrollHeight;
}
function chatMode() {
  if (!me || state.phase !== 'playing' || !you) return { on: false, ph: T('관전 중') };
  if (you.spectator) return state.stage === 'night' ? { on: false, ph: T('밤에는 말할 수 없어요') } : { on: true, ph: T('채팅 입력') };
  const night = state.stage === 'night';
  if (!you.alive) return { on: true, ph: T('유령 채팅 (죽은 사람끼리)') };
  if (night) return you.role === 'mafia' ? { on: true, ph: T('마피아 비밀 채팅') } : { on: false, ph: T('밤에는 말할 수 없어요') };
  return { on: true, ph: T('채팅 입력') };
}

// ---------- 내 정보 ----------
const myInfo = () => (state.players || []).find((p) => me && p.slot === me.slot) || null;
const alive = () => (state.players || []).filter((p) => p.alive);
const nm = (s) => ((state.players || []).find((p) => p.slot === Number(s)) || roster.find((p) => p.slot === Number(s)) || {}).name || `${s}P`;
const roleName = (r) => T(ROLE_KO[r] || r);

function roleHint() {
  if (!you) return '';
  if (you.role === 'mafia') return you.mates && you.mates.length ? T('동료 {names}', { names: you.mates.map(nm).join(' ') }) : T('혼자예요');
  if (you.role === 'doctor') return T('밤마다 한 명을 지켜요');
  if (you.role === 'police') return T('밤마다 한 명이 마피아인지 알아봐요');
  return T('토론으로 마피아를 찾아요');
}
const rc = $('roleCard');
function paintRoleCard() {
  if (holding && you && you.role) {
    rc.classList.add('show');
    rc.dataset.r = you.role;
    $('rcName').textContent = roleName(you.role);
    $('rcSub').textContent = roleHint();
  } else {
    rc.classList.remove('show');
    rc.dataset.r = '';
    $('rcName').textContent = T('내 역할');
    $('rcSub').textContent = T('꾹 누르고 있는 동안만 보여요');
  }
}
function holdOn(e) {
  e.preventDefault();
  if (mode !== 'play' || !you || !you.role || holding) return;
  holding = true;
  if (e.pointerId != null) {
    try { rc.setPointerCapture(e.pointerId); } catch (x) { /* 무시 */ }
  }
  paintRoleCard();
  if (!seenSent) { seenSent = true; send('seen', {}); }
  haptics.tick();
}
function holdOff() { if (holding) { holding = false; paintRoleCard(); } }
rc.addEventListener('pointerdown', holdOn);
rc.addEventListener('lostpointercapture', holdOff);
for (const ev of ['pointerup', 'pointercancel']) window.addEventListener(ev, holdOff, true);
rc.addEventListener('keydown', (e) => {
  if (!e.repeat && (e.code === 'Space' || e.code === 'Enter')) holdOn(e);
});
rc.addEventListener('keyup', (e) => {
  if (e.code === 'Space' || e.code === 'Enter') holdOff();
});
rc.addEventListener('blur', holdOff);
window.addEventListener('blur', holdOff);
window.addEventListener('pagehide', holdOff);
document.addEventListener('visibilitychange', () => { if (document.hidden) holdOff(); });
rc.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------- 화면 ----------
function stageName() {
  const n = state.day || 1;
  const map = { roles: '역할 확인', night: '{n}번째 밤', dawn: '{n}번째 아침', day: '{n}번째 낮 · 토론', vote: '{n}번째 낮 · 투표', tally: '{n}번째 낮 · 개표', defense: '{n}번째 낮 · 최후 변론', verdict: '{n}번째 낮 · 찬반', exec: '{n}번째 낮 · 결과' };
  return T(map[state.stage] || '진행 중', { n });
}
function narrText() {
  const nr = state.narr;
  if (!nr || !nr.tpl) return '';
  const main = `${esc(T(nr.tpl, nr.vars || undefined))}`;
  const sub = nr.sub ? `<span>${esc(T(nr.sub.tpl, nr.sub.vars || undefined))}</span>` : '';
  return main + sub;
}
function pickBtn(p, { kind, mark, markCls, disabled, sel }) {
  return `<button class="pick${sel ? ' sel' : ''}" data-k="${kind}" data-s="${p.slot}" style="--pc:${p.color}"${disabled ? ' disabled' : ''}><span class="pn">${esc(nm(p.slot))}</span>${p.bot ? '<span>BOT</span>' : ''}${mark ? `<span class="mk ${markCls || ''}">${esc(mark)}</span>` : ''}</button>`;
}
function panelHtml() {
  const st = state.stage;
  const p = myInfo();
  const role = you && you.role;
  if (you && you.spectator) return `<div class="tip"><b>${T('지금은 관전이에요')}</b><br>${T('다음 판부터 같이 해요')}</div>`;
  if (!p || !p.alive) {
    const roles = (you && you.roles) || {};
    const rows = (state.players || []).map((q) => `<div class="rs${q.alive ? '' : ' dead'}" style="--pc:${q.color}"><span class="pn">${esc(nm(q.slot))}</span><span class="rl" data-r="${roles[q.slot] || ''}">${roles[q.slot] ? esc(roleName(roles[q.slot])) : '?'}</span></div>`).join('');
    return `<div class="tip"><b>${T('유령이 되었어요')}</b><br>${T('끝까지 지켜보고 유령끼리 이야기해요')}</div><div class="rolesum">${rows}</div>`;
  }
  if (st === 'roles') return '';
  if (st === 'night') {
    if (role === 'citizen') return `<div class="zz" aria-hidden="true"></div><div class="tip"><b>${T('눈을 감고 기다려요')}</b><br>${T('밤이 끝나면 토론이 시작돼요')}</div>`;
    const mates = new Set(you.mates || []);
    const mp = you.picks || {};
    const title = role === 'mafia' ? '오늘 밤 누구를 없앨까요?' : role === 'doctor' ? '오늘 밤 누구를 지킬까요?' : '오늘 밤 누구를 조사할까요?';
    const chosen = role === 'mafia' ? mp[me.slot] ?? pick.night : pick.night;
    const btns = alive().filter((q) => (role === 'doctor' ? true : q.slot !== me.slot)).map((q) => {
      let mark = '';
      let cls = '';
      if (role === 'mafia') {
        if (mates.has(q.slot)) mark = T('동료');
        else {
          const n = Object.values(mp).filter((x) => x === q.slot).length;
          if (n) { mark = `${n}`; cls = 'bad'; }
        }
      } else if (role === 'police' && you.checks && you.checks[q.slot]) {
        mark = you.checks[q.slot] === 'mafia' ? T('마피아') : T('아님');
        cls = you.checks[q.slot] === 'mafia' ? 'bad' : 'ok';
      } else if (role === 'doctor' && q.slot === me.slot) mark = T('나');
      return pickBtn(q, { kind: 'night', mark, markCls: cls, disabled: role === 'mafia' && mates.has(q.slot), sel: chosen === q.slot });
    }).join('');
    const note = role === 'mafia' ? T('동료와 의견이 갈리면 표가 많은 쪽, 같으면 무작위예요. 아래 채팅으로 상의하세요.') : '';
    return `<div class="tip"><b>${T(title)}</b>${note ? `<br>${note}` : ''}</div><div class="picks">${btns}</div>`;
  }
  if (st === 'dawn' || st === 'tally' || st === 'exec') return `<div class="tip">${T('큰 화면을 봐 주세요')}</div>${st === 'tally' && state.counts ? tallyHtml() : ''}`;
  if (st === 'day') {
    const rows = alive().map((q) => `<span class="chip" style="--pc:${q.color}">${esc(nm(q.slot))}</span>`).join('');
    return `<div class="tip"><b>${T('토론 중')}</b><br>${T('말로 해도 되고 채팅으로 해도 돼요')}</div><div class="chips">${rows}</div>`;
  }
  if (st === 'vote') {
    const btns = alive().filter((q) => q.slot !== me.slot).map((q) => pickBtn(q, { kind: 'vote', sel: pick.vote === q.slot })).join('');
    return `<div class="tip"><b>${T('누구를 쫓아낼까요?')}</b></div><div class="picks">${btns}<button class="pick skip${pick.vote === 0 ? ' sel' : ''}" data-k="vote" data-s="0">${T('기권')}</button></div><div class="votebar">${T('투표 {a}/{b}', { a: state.voted || 0, b: state.voters || 0 })}</div>`;
  }
  if (st === 'defense') {
    if (state.candidate === me.slot) return `<div class="tip"><b>${T('최후 변론 시간이에요')}</b><br>${T('억울하다면 지금 말해요')}</div>`;
    return `<div class="tip"><b>${T('변론을 잘 들어 주세요')}</b><br>${T('곧 찬반을 물어요')}</div>`;
  }
  if (st === 'verdict') {
    if (state.candidate === me.slot) return `<div class="tip"><b>${T('다른 사람들이 정하고 있어요')}</b></div>`;
    return `<div class="tip"><b>${T('{name} 님을 쫓아낼까요?', { name: esc(nm(state.candidate)) })}</b></div><div class="yn"><button data-y="1" class="${pick.verdict === true ? 'sel' : ''}">${T('찬성')}</button><button data-y="0" class="${pick.verdict === false ? 'sel' : ''}">${T('반대')}</button></div><div class="votebar">${T('찬반 {a}/{b}', { a: state.verdicted || 0, b: Math.max(0, (state.voters || 0) - 1) })}</div>`;
  }
  return '';
}
function tallyHtml() {
  const rows = Object.entries(state.counts || {}).sort((a, b) => b[1] - a[1]).map(([s, n]) => `<div class="rs" style="--pc:${COLORS[s] || '#fff'}"><span class="pn">${esc(nm(s))}</span><span class="rl" data-r="">${T('{n}표', { n })}</span></div>`).join('');
  return `<div class="rolesum">${rows}</div>`;
}

const NIGHT_STAGES = new Set(['roles', 'night']);
function showPlay() {
  mode = 'play';
  const key = `${state.day}:${state.stage}`;
  if (key !== stageKey) {
    holdOff();
    $('vPlay').dataset.stage = state.stage;
    stageKey = key;
    if (you.alive && (state.stage === 'vote' || (state.stage === 'verdict' && state.candidate !== me.slot))) {
      haptics.play('great', 1, { noFlash: true, silent: true });
    }
    if (state.stage === 'night' || state.stage === 'vote' || state.stage === 'verdict') pick = { night: null, vote: undefined, verdict: undefined };
    else if (state.stage === 'tally') { /* 투표 결과는 선택 유지 */ }
  }
  document.body.dataset.night = NIGHT_STAGES.has(state.stage) ? '1' : '0';
  $('stName').textContent = stageName();
  $('narr').innerHTML = narrText();
  rc.classList.toggle('big', state.stage === 'roles');
  rc.classList.toggle('hidden', Boolean(you.spectator));
  if (!holding) paintRoleCard();
  $('panel').innerHTML = panelHtml();
  const cm = chatMode();
  chat.setEnabled(cm.on);
  chat.setPlaceholder(cm.ph);
  $('chatLog').dataset.empty = T('아직 말이 없어요');
  show('vPlay');
}
function showWait() {
  mode = 'wait';
  const phase = state.phase;
  const mineReady = me && readyList.includes(me.slot);
  const go = $('btnGo');
  go.style.display = '';
  go.disabled = false;
  go.classList.remove('waiting', 'ready');
  const inMatch = phase === 'playing';
  const sum = $('roleSum');
  sum.classList.add('hidden');
  if (phase === 'over') {
    $('waitT').textContent = lastResult ? T(lastResult.win ? '우리 팀 승리!' : '아쉬워요') : T('게임 끝');
    $('waitB').textContent = state.result ? T(state.result.winner === 'town' ? '시민팀이 이겼어요' : '마피아팀이 이겼어요') : '';
    if (state.result) {
      sum.innerHTML = (state.players || []).map((q) => `<div class="rs${q.alive ? '' : ' dead'}" style="--pc:${q.color}"><span class="pn">${esc(nm(q.slot))}</span><span class="rl" data-r="${state.result.roles[q.slot]}">${esc(roleName(state.result.roles[q.slot]))}</span></div>`).join('');
      sum.classList.remove('hidden');
    }
    go.innerHTML = T('다시 준비');
  } else if (inMatch) {
    $('waitT').textContent = you ? T('관전 중') : T('역할을 받는 중');
    $('waitB').textContent = you ? T('다음 판부터 같이 해요') : '';
    go.style.display = 'none';
  } else {
    $('waitT').textContent = T('대기실');
    $('waitB').textContent = T('큰 화면에서 시작하면 바로 들어가요');
    go.innerHTML = T('준비');
  }
  if (mineReady && !inMatch) {
    go.innerHTML = `${T('준비 완료')} ✓<small>${T('큰 화면에서 시작해요')}</small>`;
    go.disabled = true;
    go.classList.add('waiting', 'ready');
  }
  $('waitChips').innerHTML = `<div class="chip">${T('참가자')}<b>${T('{n}명', { n: roster.length })}</b></div>`;
  paintReadyRow();
  show('vWait');
}
let roster = [];
function paintReadyRow() {
  const box = $('readyRow');
  const st = readyInfo;
  if (!st || !Array.isArray(st.players) || !st.players.length || state.phase === 'playing') { box.classList.add('hidden'); return; }
  const ready = new Set(st.ready || []);
  const away = new Set(st.away || []);
  const waitFor = st.players.filter((s) => !ready.has(s));
  const mine = me && ready.has(me.slot);
  const head = !waitFor.length ? T('모두 준비 완료!') : mine ? T('{names} 기다리는 중', { names: waitFor.map((s) => `${s}P`).join('·') }) : T('준비 {a}/{b}', { a: ready.size, b: st.players.length });
  box.innerHTML = `<span class="rr-h">${esc(head)}</span>` + st.players.map((s) =>
    `<span class="rr${ready.has(s) ? ' on' : ''}${away.has(s) ? ' away' : ''}${me && s === me.slot ? ' mine' : ''}" style="--pc:${COLORS[s] || '#fff'}">${s}P${ready.has(s) ? ' ✓' : ''}</span>`).join('');
  box.classList.remove('hidden');
}
function render() {
  if (!me) return;
  if (mode === 'start' || mode === 'connecting' || mode === 'msg') return;
  if (state.phase === 'playing' && you) { showPlay(); return; }
  showWait();
}

setInterval(() => {
  if (mode !== 'play' || !state.dur) return;
  const left = Math.max(0, Math.ceil(state.left - (performance.now() - stateAt) / 1000));
  const m = Math.floor(left / 60);
  $('stTime').textContent = left >= 100 ? `${m}:${String(left % 60).padStart(2, '0')}` : String(left);
  $('stTime').classList.toggle('low', left <= 5 && state.dur > 8);
}, 250);

// ---------- 누르기 ----------
$('panel').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || b.disabled || !me) return;
  if (b.dataset.k === 'night') {
    const s = Number(b.dataset.s);
    pick.night = s;
    if (you && you.role === 'mafia') you.picks = { ...(you.picks || {}), [me.slot]: s };
    send('act', { target: s });
  } else if (b.dataset.k === 'vote') {
    const s = Number(b.dataset.s);
    pick.vote = s;
    send('vote', { target: s });
  } else if (b.dataset.y != null) {
    pick.verdict = b.dataset.y === '1';
    send('verdict', { yes: pick.verdict });
  } else return;
  haptics.tick();
  showPlay();
});

// ---------- 소켓 ----------
function join() {
  mode = 'connecting';
  $('msgT').textContent = T('들어가는 중…');
  $('msgB').textContent = T('큰 화면과 연결하고 있어요.');
  $('btnMsg').classList.add('hidden');
  show('vMsg');
  if (socket.connected) socket.emit('join', { role: 'controller', room: ROOM, token });
  else socket.connect();
}
socket.on('connect', () => { banner(''); socket.emit('join', { role: 'controller', room: ROOM, token }); });
socket.on('disconnect', () => { if (me) banner(T('서버 연결이 끊겼어요. 다시 잇는 중…')); });
socket.on('assigned', (p) => {
  if (!p || p.game !== 'mafia') {
    location.replace(`${PLAY_URL(p && p.game ? p.game : 'baseball')}?room=${encodeURIComponent((p && p.code) || ROOM)}`);
    return;
  }
  me = p;
  noRoomTries = 0;
  document.documentElement.style.setProperty('--slot', p.color);
  haptics.config({ color: p.color });
  $('me').textContent = p.name;
  send('calibrate', {}); // 다시 들어온 폰이 내 정보를 다시 받도록
  if (mode === 'connecting' || mode === 'msg') mode = 'idle';
  render();
});
socket.on('players', (payload) => { roster = payload && Array.isArray(payload.players) ? payload.players : []; if (mode === 'wait') render(); });
socket.on('ready_state', (st) => { readyInfo = st || null; readyList = st && Array.isArray(st.ready) ? st.ready : []; if (mode === 'wait') render(); });
socket.on('display_status', ({ connected } = {}) => { banner(connected ? '' : T('큰 화면이 꺼져 있어요. 다시 열리면 이어서 해요.')); render(); });
socket.on('no_room', () => {
  if (noRoomTries++ < 15) {
    message(T('방에 다시 연결하는 중'), T('잠시만 기다려 주세요.'));
    setTimeout(() => socket.connected && socket.emit('join', { role: 'controller', room: ROOM, token }), 2000);
    return;
  }
  message(T('방을 찾을 수 없어요'), T('큰 화면의 QR을 다시 찍어 주세요.'));
});
socket.on('room_full', () => message(T('10명이 꽉 찼어요'), T('빈자리가 생기면 다시 찍어 주세요.')));
socket.on('replaced', () => message(T('다른 탭에서 열었어요'), T('마지막으로 연 화면에서 조작해요.')));
socket.on('room_closed', () => message(T('방이 닫혔어요'), T('큰 화면의 새 QR을 찍어 주세요.')));
socket.on('game_state', (s) => {
  const prev = state;
  state = s && typeof s === 'object' ? s : { phase: 'lobby' };
  stateAt = performance.now();
  if (state.phase === 'playing' && prev.phase !== 'playing') {
    lastResult = null; readyList = []; readyInfo = null; you = null; chatLog.length = 0; paintChat();
    seenSent = false; holding = false; stageKey = ''; pick = { night: null, vote: undefined, verdict: undefined };
  }
  render();
});
socket.on('you', (d) => {
  const prevAlive = you && you.alive;
  const checks = you && you.checks;
  you = d || null;
  if (you && you.role === 'police') you.checks = { ...(checks || {}), ...(you.checks || {}) };
  if (prevAlive && you && you.alive === false) flash(); // 탈락 진동은 큰 화면의 fail 신호로 한 번만
  render();
});
socket.on('check', (d) => {
  if (!d || !you) return;
  you.checks = { ...(you.checks || {}), [d.target]: d.isMafia ? 'mafia' : 'clear' };
  flash();
  haptics.buzz([60, 40, 60], { noFlash: true });
  toast(T(d.isMafia ? '{name} 님은 마피아예요!' : '{name} 님은 마피아가 아니에요', { name: nm(d.target) }), 6000);
  render();
});
socket.on('chat', (m) => {
  if (!m) return;
  addChat(m);
  if (m.scope === 'mafia' && me && m.slot !== me.slot) haptics.tick();
});
socket.on('cue', (c) => { if (c && c.text) toast(c.text); });
socket.on('result', (r) => {
  if (!lastResult && r) {
    if (r.win) {
      flash();
      haptics.play('perfect', 1, { pattern: [80, 60, 80, 60, 240], noFlash: true, silent: true });
    } else if (r.win === false) haptics.play('warn', 1, { noFlash: true, silent: true });
  }
  lastResult = r || null;
  render();
});

$('btnStart').addEventListener('click', () => {
  if (mode !== 'start') return;
  mode = 'connecting';
  $('btnStart').disabled = true;
  if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {});
  haptics.unlock();
  if (!ROOM) { message(T('방 코드가 없어요'), T('큰 화면의 QR을 찍어 주세요.')); return; }
  join();
});
$('btnGo').addEventListener('click', () => {
  if (navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {});
  if (me && readyList.includes(me.slot) && state.phase !== 'playing') return;
  if (send('start_game', {})) {
    haptics.tick();
    if (me && !readyList.includes(me.slot)) readyList = [...readyList, me.slot];
    render();
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (mode !== 'start' && navigator.wakeLock) navigator.wakeLock.request('screen').catch(() => {});
  render();
});
if (DEBUG) setInterval(() => { $('debug').textContent = `mode ${mode} stage ${state.stage || '-'} role ${you ? you.role : '-'}`; }, 400);
window.__mafiaPhone = { get state() { return state; }, get you() { return you; }, get mode() { return mode; }, send, socket, chat, get me() { return me; } };
