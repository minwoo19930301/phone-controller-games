// 마피아 게임 폰: 역할을 몰래 받고(꾹 눌러야 보임), 밤엔 몰래 고르고, 낮엔 말하거나 채팅해서 투표합니다.
// 화면 → 폰: game_state(공개) you(나만 아는 정보, 경찰 조사 결과 포함) chat(채팅 줄) result cue
// 폰 → 화면: act vote verdict chat seen calibrate start_game
import { haptics } from '/common/haptics.js';
import { createPhoneSettings } from '/common/phone-settings.js';
import { t as tr, lang, mountSwitcher } from '/common/i18n.js';
import { mountPhoneChat } from '/common/chat.js';
import { ROLE_KO, ROLE_HINT, ROLES, slotColor, koOrdinal } from '/mafia/logic.mjs';

const $ = (id) => document.getElementById(id);
const T = (key, vars) => (lang() === 'ko' ? koOrdinal(tr(key, vars)) : tr(key, vars));
const params = new URLSearchParams(location.search);
const ROOM = (params.get('room') || '').toUpperCase();
const DEBUG = params.has('debug');
$('room').textContent = ROOM ? T('방 {code}', { code: ROOM }) : '';
mountSwitcher($('langBox'), { reload: true, compact: true });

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
let pick = { night: undefined, vote: undefined, verdict: undefined, skip: false };
let holding = false;
let seenSent = false;
const chatLog = [];
let nightVoiceUntil = 0; // 밤에 시작한 받아쓰기가 아침에 끝날 수 있는 시각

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
  arSync();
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
  send: (text, via) => {
    // 밤 쪽지는 카드를 누른 동안에만 보이므로, 보냈다는 것만 모든 폰에 똑같이 알려 줍니다.
    if (state.phase === 'playing' && state.stage === 'night' && you && you.alive && !you.spectator) toast('쪽지를 썼어요. 카드를 꾹 누르면 보여요', 2200);
    // 언제 쓴 말인지 함께 보냅니다. 밤에 쓴 쪽지가 늦게 도착해 낮 채팅으로 공개되면 정체가 드러납니다.
    const stage = via === 'voice' && performance.now() < nightVoiceUntil ? 'night' : state.stage;
    return send('chat', { text, via, stage });
  },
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
  // 숨은 밤 쪽지만 있는 폰도 '아직 말이 없어요'가 똑같이 보여야 티가 나지 않습니다.
  box.classList.toggle('quiet', !chatLog.some((m) => m.scope !== 'mafia' && m.scope !== 'memo'));
  box.classList.toggle('notes', chatLog.some((m) => m.scope === 'mafia' || m.scope === 'memo'));
  if (stick) box.scrollTop = box.scrollHeight;
}
function chatMode() {
  if (!me || state.phase !== 'playing' || !you) return { on: false, ph: T('관전 중') };
  if (you.spectator) return state.stage === 'night' ? { on: false, ph: T('밤에는 말할 수 없어요') } : { on: true, ph: T('채팅 입력') };
  if (!you.alive) return { on: true, ph: T('유령 채팅 (죽은 사람끼리)') };
  // 밤에는 모든 폰이 같은 모습이어야 해서 마피아만의 문구를 쓰지 않습니다.
  if (state.stage === 'night') return { on: true, ph: T('밤 쪽지 (마피아만 서로 보여요)') };
  return { on: true, ph: T('채팅 입력') };
}

// ---------- 내 정보 ----------
const myInfo = () => (state.players || []).find((p) => me && p.slot === me.slot) || null;
const alive = () => (state.players || []).filter((p) => p.alive);
const nm = (s) => ((state.players || []).find((p) => p.slot === Number(s)) || roster.find((p) => p.slot === Number(s)) || {}).name || `${s}P`;
const roleName = (r) => T(ROLE_KO[r] || r);

// 카드를 누르고 있는 동안에만 보이는 내 역할과 이번에 할 일
function roleHint() {
  if (!you) return '';
  if (!you.alive) return T('유령이 되었어요');
  const lines = [];
  if (state.stage === 'night') {
    if (you.role === 'mafia') lines.push(T(you.peace ? '첫날 밤은 습격이 없어요. 동료를 확인해요' : you.kills > 1 ? '오늘 밤은 두 명을 노려요. 의견을 모아요' : '오늘 밤 누구를 없앨지 골라요'));
    else if (you.role === 'doctor') lines.push(T('오늘 밤 지킬 사람을 골라요'));
    else if (you.role === 'police') lines.push(T('오늘 밤 조사할 사람을 골라요'));
    else if (you.role === 'reporter') lines.push(T(you.used ? '특종은 이미 냈어요' : (state.day || 1) < 2 ? '첫날 밤은 특종을 낼 수 없어요' : '정체를 알릴 사람을 골라요. 아끼려면 넘기기'));
    else lines.push(T('아무것도 안 해도 돼요. 수상한 사람을 골라 보세요'));
  } else if (you.role === 'soldier') lines.push(T(you.used ? '갑옷을 이미 썼어요' : '갑옷이 한 번 막아 줘요'));
  else lines.push(T(ROLE_HINT[you.role]));
  // 조사 결과는 낮에도 카드에서 볼 수 있어야 투표에 쓸 수 있습니다.
  if (you.role === 'police') {
    const living = new Set(alive().map((p) => p.slot));
    for (const [s, v] of Object.entries(you.checks || {})) if (living.has(Number(s))) lines.push(`${nm(s)} ${T(v === 'mafia' ? '마피아' : '아님')}`);
  }
  if (you.role === 'mafia') lines.push(you.mates && you.mates.length ? T('동료 {names}', { names: you.mates.map(nm).join(', ') }) : T('혼자예요'));
  return lines.join(' · ');
}
const rc = $('roleCard');
function paintRoleCard() {
  const peek = holding && you && you.role;
  document.body.classList.toggle('peek', Boolean(peek));
  if (peek) {
    rc.classList.add('show');
    rc.dataset.r = you.role;
    $('rcName').textContent = roleName(you.role);
    $('rcSub').textContent = roleHint();
  } else {
    rc.classList.remove('show');
    rc.dataset.r = '';
    $('rcName').textContent = T('내 역할');
    $('rcSub').textContent = T(you && !you.alive && !you.spectator ? '카드를 꾹 누르면 모두의 역할이 보여요' : '꾹 누르고 있는 동안만 보여요');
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
  const fin = { day: '마지막 재판 · 토론', vote: '마지막 재판 · 투표', tally: '마지막 재판 · 개표', exec: '마지막 재판 · 결과' };
  return T((state.final && fin[state.stage]) || map[state.stage] || '진행 중', { n });
}
function narrText() {
  const nr = state.narr;
  if (!nr || !nr.tpl) return '';
  const main = `${esc(T(nr.tpl, nr.vars || undefined))}`;
  const sub = nr.sub ? `<span>${esc(T(nr.sub.tpl, nr.sub.vars || undefined))}</span>` : '';
  return main + sub;
}
// 표시(mk)는 카드를 누르고 있는 동안에만 보입니다(옆 사람에게 역할이 새지 않게).
function pickBtn(p, { kind, mark, markCls, sel }) {
  return `<button class="pick${sel ? ' sel' : ''}" data-k="${kind}" data-s="${p.slot}" style="--pc:${p.color}"><span class="pn" translate="no">${esc(nm(p.slot))}</span>${mark ? `<span class="mk ${markCls || ''}">${esc(mark)}</span>` : ''}</button>`;
}
// ---------- 고르기 ----------
// 지금 단계에서 내가 고를 수 있는 자리 목록. 0 은 넘기기·기권. (목록 화면도, 카메라 조준 화면도 이 둘만 쓰면 됩니다.)
function selectableTargets() {
  const p = myInfo();
  if (!me || !you || you.spectator || !p || !p.alive || state.phase !== 'playing') return [];
  if (state.stage === 'night') return [...alive().map((q) => q.slot), 0];
  if (state.stage === 'vote') return [...alive().filter((q) => q.slot !== me.slot).map((q) => q.slot), 0];
  return [];
}
function selectedTarget() {
  if (state.stage === 'night') return pick.night ?? (you && you.pick != null ? you.pick : undefined);
  if (state.stage === 'vote') return pick.vote ?? (you && you.vote != null ? you.vote : undefined); // 다시 들어온 폰은 서버가 기억한 표
  return undefined;
}
// 누구를 가리켰는지 정하는 곳은 여기 하나입니다.
function selectTarget(slot) {
  const s = Number(slot);
  if (!selectableTargets().includes(s)) return false;
  if (state.stage === 'night') {
    pick.night = s;
    if (you.role === 'mafia' && s && !(you.mates || []).includes(s) && s !== me.slot) you.picks = { ...(you.picks || {}), [me.slot]: s };
    send('act', { target: s });
  } else {
    pick.vote = s;
    send('vote', { target: s });
  }
  haptics.tick();
  showPlay();
  return true;
}
function skipTalk() {
  if (state.stage !== 'day' || pick.skip || !you || !you.alive) return;
  pick.skip = true;
  send('act', { skip: true });
  haptics.tick();
  showPlay();
}
const isMany = () => (state.players || []).length > 10;
const aliveChips = () => `<div class="chips">${alive().map((q) => `<span class="chip" translate="no" style="--pc:${q.color}"><i></i>${esc(nm(q.slot))}</span>`).join('')}</div>`;
function panelHtml() {
  const st = state.stage;
  const p = myInfo();
  if (you && you.spectator) return `<div class="tip"><b>${T('지금은 관전이에요')}</b><br>${T('다음 판부터 같이 해요')}</div>${aliveChips()}`;
  if (!p || !p.alive) {
    const roles = (you && you.roles) || {};
    const rows = (state.players || []).map((q) => `<div class="rs${q.alive ? '' : ' dead'}" style="--pc:${q.color}"><span class="pn" translate="no">${esc(nm(q.slot))}</span><span class="rl" data-r="${roles[q.slot] || ''}">${roles[q.slot] ? esc(roleName(roles[q.slot])) : '?'}</span></div>`).join('');
    return `<div class="tip"><b>${T('유령이 되었어요')}</b><br>${T('끝까지 지켜보고 유령끼리 이야기해요')}</div>${arButton('카메라로 보기')}<div class="rolesum ghost2">${rows}</div>`;
  }
  if (st === 'roles') return '';
  if (st === 'night') {
    const role = you.role;
    const mates = new Set(you.mates || []);
    const mp = you.picks || {};
    const chosen = selectedTarget();
    const btns = alive().map((q) => {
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
      }
      if (!mark && q.slot === me.slot) mark = T('나');
      return pickBtn(q, { kind: 'target', mark, markCls: cls, sel: chosen === q.slot });
    }).join('');
    return `<div class="tip"><b>${T('밤이에요. 한 명을 골라 주세요')}</b><br>${T(chosen === undefined ? '카드를 꾹 누르면 내가 할 일이 보여요' : '골랐어요. 다시 눌러 바꿀 수 있어요')}</div><div class="picks">${btns}<button class="pick skip${chosen === 0 ? ' sel' : ''}" data-k="target" data-s="0">${T('이번엔 넘기기')}</button></div>`;
  }
  if (st === 'dawn' || st === 'tally' || st === 'exec') return `<div class="tip">${T('큰 화면을 봐 주세요')}</div>${st === 'tally' && state.counts ? tallyHtml() : ''}`;
  if (st === 'day') {
    return `${state.final ? `<div class="tip"><b>${T('마지막 재판이에요. 마피아를 골라야 이겨요')}</b></div>` : ''}<button class="endtalk${pick.skip ? ' sel' : ''}" data-k="skip">${pick.skip ? T('끝내기를 눌렀어요. 모두 누르면 투표해요') : T('토론 끝내기')} <small>${state.skipped || 0}/${state.skippers || 0}</small></button>${arButton('카메라로 보기')}${aliveChips()}`;
  }
  if (st === 'vote') {
    const btns = alive().filter((q) => q.slot !== me.slot).map((q) => {
      const c = you.role === 'police' && you.checks && you.checks[q.slot];
      const mark = c ? T(c === 'mafia' ? '마피아' : '아님') : you.role === 'mafia' && (you.mates || []).includes(q.slot) ? T('동료') : '';
      return pickBtn(q, { kind: 'target', mark, markCls: c === 'mafia' ? 'bad' : c ? 'ok' : '', sel: selectedTarget() === q.slot });
    }).join('');
    return `<div class="tip"><b>${T(state.final ? '마지막 재판이에요. 마피아를 골라야 이겨요' : '누구를 쫓아낼까요?')}</b></div>${arButton('카메라로 지목')}<div class="picks">${btns}<button class="pick skip${selectedTarget() === 0 ? ' sel' : ''}" data-k="target" data-s="0">${T('기권')}</button></div><div class="votebar">${T('투표 {a}/{b}', { a: state.voted || 0, b: state.voters || 0 })}</div>`;
  }
  if (st === 'defense') {
    if (state.candidate === me.slot) return `<div class="tip"><b>${T('최후 변론 시간이에요')}</b><br>${T('억울하다면 지금 말해요')}</div>`;
    return `<div class="tip"><b>${T('변론을 잘 들어 주세요')}</b><br>${T('곧 찬반을 물어요')}</div>`;
  }
  if (st === 'verdict') {
    if (state.candidate === me.slot) return `<div class="tip"><b>${T('다른 사람들이 정하고 있어요')}</b></div>`;
    return `<div class="tip"><b>${T('{name} 님을 쫓아낼까요?', { name: esc(nm(state.candidate)) })}</b></div>${arButton('카메라로 지목')}<div class="yn"><button data-y="1" class="${pick.verdict === true ? 'sel' : ''}">${T('찬성')}</button><button data-y="0" class="${pick.verdict === false ? 'sel' : ''}">${T('반대')}</button></div><div class="votebar">${T('찬반 {a}/{b}', { a: state.verdicted || 0, b: Math.max(0, (state.voters || 0) - 1) })}</div>`;
  }
  return '';
}
function tallyHtml() {
  const rows = Object.entries(state.counts || {}).sort((a, b) => b[1] - a[1]).map(([s, n]) => `<div class="rs" style="--pc:${slotColor(Number(s))}"><span class="pn" translate="no">${esc(nm(s))}</span><span class="rl" data-r="">${T('{n}표', { n })}</span></div>`).join('');
  return `<div class="rolesum">${rows}</div>`;
}

// ---------- 카메라 지목(AR) ----------
// 큰 화면이 '카메라(AR)'로 정한 방에서만 ar.js 를 불러옵니다. 목록 방식은 그대로입니다.
let ar = null;
let arLoading = false;
let arList = [];
const arOn = () => Boolean(state.ar);
function arSync() {
  if (ar) { ar.update(); return; }
  if (!arOn() || arLoading || !me) return;
  arLoading = true;
  import('./ar.js').then((m) => {
    ar = m.createMafiaAr({
      T, esc, send, nm, roleName, roleHint, stageName, arOn,
      me: () => me, you: () => you, state: () => state, mode: () => mode,
      since: () => (performance.now() - stateAt) / 1000,
      colorOf: (s) => slotColor(Number(s)),
      selectable: selectableTargets, selected: selectedTarget, select: selectTarget,
      verdictPick: () => pick.verdict, verdict: sendVerdict,
      online: () => socket.connected, toast, refresh: render
    });
    ar.setRoster(arList);
    ar.hello();
    ar.update();
  }).catch((e) => { arLoading = false; console.warn('[mafia] ar', e.message); });
}
const arButton = (label) => (arOn() ? `<button class="arbtn" data-k="ar">${T(label)}</button>` : '');
function sendVerdict(yes) {
  if (state.stage !== 'verdict') return;
  pick.verdict = Boolean(yes);
  send('verdict', { yes: pick.verdict });
  showPlay();
}

const NIGHT_STAGES = new Set(['roles', 'night']);
function showPlay() {
  mode = 'play';
  const key = `${state.day}:${state.stage}`;
  if (key !== stageKey) {
    holdOff();
    if (stageKey.endsWith(':night')) { // 쓰다 만 밤 쪽지는 지웁니다(아침에 그대로 보내면 모두에게 보임)
      $('chatBox').querySelector('input').value = '';
      chat.setEnabled(false);
      nightVoiceUntil = performance.now() + 2500;
    }
    $('vPlay').dataset.stage = state.stage;
    stageKey = key;
    if (you.alive && (state.stage === 'vote' || (state.stage === 'verdict' && state.candidate !== me.slot))) {
      haptics.play('great', 1, { noFlash: true, silent: true });
    }
    if (['night', 'day', 'vote', 'verdict'].includes(state.stage)) pick = { night: undefined, vote: undefined, verdict: undefined, skip: false };
    $('panel').scrollTop = 0;
  }
  $('vPlay').classList.toggle('watching', !you.alive || Boolean(you.spectator)); // 유령·관전은 밤에도 채팅이 보입니다
  document.body.dataset.night = NIGHT_STAGES.has(state.stage) ? '1' : '0';
  $('stName').textContent = stageName();
  $('narr').innerHTML = narrText();
  rc.classList.toggle('big', state.stage === 'roles');
  rc.classList.toggle('hidden', Boolean(you.spectator));
  if (!holding) paintRoleCard();
  const panel = $('panel');
  panel.classList.toggle('many', isMany());
  panel.classList.toggle('three', selectableTargets().length > 15); // 고를 사람이 많으면 세 줄로(스크롤 없이 다 보이게)
  const html = panelHtml();
  if (html !== panel.lastHtml) { const top = panel.scrollTop; panel.innerHTML = html; panel.scrollTop = top; panel.lastHtml = html; } // 같은 내용이면 다시 그리지 않아야 누르는 중에 단추가 바뀌지 않습니다
  const cm = chatMode();
  chat.setEnabled(cm.on);
  chat.setPlaceholder(cm.ph);
  $('chatLog').dataset.empty = T('아직 말이 없어요');
  show('vPlay');
  arSync();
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
      sum.innerHTML = (state.players || []).map((q) => `<div class="rs${q.alive ? '' : ' dead'}" style="--pc:${q.color}"><span class="pn" translate="no">${esc(nm(q.slot))}</span><span class="rl" data-r="${state.result.roles[q.slot]}">${esc(roleName(state.result.roles[q.slot]))}</span></div>`).join('');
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
  arSync();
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
    `<span class="rr${ready.has(s) ? ' on' : ''}${away.has(s) ? ' away' : ''}${me && s === me.slot ? ' mine' : ''}" style="--pc:${slotColor(s)}">${s}P${ready.has(s) ? ' ✓' : ''}</span>`).join('');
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
  if (b.dataset.k === 'target') selectTarget(b.dataset.s);
  else if (b.dataset.k === 'skip') skipTalk();
  else if (b.dataset.k === 'ar') { if (ar) ar.open(); }
  else if (b.dataset.y != null && state.stage === 'verdict') {
    pick.verdict = b.dataset.y === '1';
    send('verdict', { yes: pick.verdict });
    haptics.tick();
    showPlay();
  }
});

// ---------- 화면 가리기 ----------
// 옆 사람이 볼 것 같으면 한 번에 덮고, 두 번 눌러 다시 엽니다.
let lastTap = 0;
$('btnHide').addEventListener('click', () => { holdOff(); lastTap = 0; $('cover').classList.remove('hidden'); });
$('cover').addEventListener('pointerup', () => {
  const now = performance.now();
  if (now - lastTap < 600) $('cover').classList.add('hidden');
  lastTap = now;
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
  document.documentElement.style.setProperty('--slot', slotColor(p.slot));
  haptics.config({ color: p.color });
  paintMe();
  send('calibrate', {}); // 다시 들어온 폰이 내 정보를 다시 받도록
  if (ar) ar.hello();
  if (mode === 'connecting' || mode === 'msg') mode = 'idle';
  render();
});
// 이름은 접속한 뒤에 정해지므로 명단이 올 때마다 다시 씁니다.
function paintMe() {
  if (!me) return;
  $('me').textContent = (roster.find((p) => p.slot === me.slot) || me).name || `${me.slot}P`;
  $('me').style.background = slotColor(me.slot);
}
socket.on('players', (payload) => { roster = payload && Array.isArray(payload.players) ? payload.players : []; paintMe(); if (mode === 'wait') render(); });
socket.on('ready_state', (st) => { readyInfo = st || null; readyList = st && Array.isArray(st.ready) ? st.ready : []; if (mode === 'wait') render(); });
socket.on('display_status', ({ connected } = {}) => { banner(connected ? '' : T('큰 화면이 꺼져 있어요. 다시 열리면 이어서 해요.')); if (connected && ar) ar.hello(); render(); }); // 새로 연 화면은 옷 명단을 잊었을 수 있습니다
socket.on('no_room', () => {
  if (noRoomTries++ < 15) {
    message(T('방에 다시 연결하는 중'), T('잠시만 기다려 주세요.'));
    setTimeout(() => socket.connected && socket.emit('join', { role: 'controller', room: ROOM, token }), 2000);
    return;
  }
  message(T('방을 찾을 수 없어요'), T('큰 화면의 QR을 다시 찍어 주세요.'));
});
socket.on('room_full', () => message(T('20명이 꽉 찼어요'), T('빈자리가 생기면 다시 찍어 주세요.')));
socket.on('replaced', () => message(T('다른 탭에서 열었어요'), T('마지막으로 연 화면에서 조작해요.')));
socket.on('room_closed', () => message(T('방이 닫혔어요'), T('큰 화면의 새 QR을 찍어 주세요.')));
socket.on('game_state', (s) => {
  const prev = state;
  state = s && typeof s === 'object' ? s : { phase: 'lobby' };
  stateAt = performance.now();
  if (state.phase === 'playing' && prev.phase !== 'playing') {
    lastResult = null; readyList = []; readyInfo = null; you = null; chatLog.length = 0; paintChat();
    seenSent = false; holding = false; stageKey = ''; pick = { night: undefined, vote: undefined, verdict: undefined, skip: false };
  }
  render();
});
socket.on('you', (d) => {
  const prevAlive = you && you.alive;
  you = d || null;
  if (prevAlive && you && you.alive === false) flash(); // 탈락 진동은 큰 화면의 fail 신호로 한 번만
  render();
});
socket.on('chat', (m) => {
  if (!m) return;
  addChat(m);
});
socket.on('roster', (d) => { arList = d && Array.isArray(d.list) ? d.list : []; if (ar) ar.setRoster(arList); });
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

document.addEventListener('keydown', (e) => { if (e.code === 'Escape') $('cover').classList.add('hidden'); });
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
window.__mafiaPhone = { selectTarget, selectableTargets, selectedTarget, skipTalk, get state() { return state; }, get you() { return you; }, get mode() { return mode; }, send, socket, chat, get me() { return me; }, get ar() { return ar; } };
