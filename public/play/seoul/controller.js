// A phone is a live input surface. Simulation and all scoring run on the display.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const room = (new URLSearchParams(location.search).get('room') || '').trim().toUpperCase();
  let token;
  try { token = localStorage.getItem('pcg-token'); } catch {}
  if (!token) {
    token = crypto.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36);
    try { localStorage.setItem('pcg-token', token); } catch {}
  }
  const socket = io({ autoConnect: false, transports: ['websocket', 'polling'], tryAllTransports: true });
  let slot = 0, live = false, car = true, heldLock = null, retry, retries = 0;
  const held = new Map();
  const axes = { x: 0, y: 0, look: 0 };
  const resetAxes = () => Object.assign(axes, { x: 0, y: 0, look: 0 });

  async function stayAwake() {
    if (!navigator.wakeLock || document.hidden || !live || heldLock) return;
    try {
      heldLock = await navigator.wakeLock.request('screen');
      heldLock.addEventListener('release', () => { heldLock = null; }, { once: true });
    } catch {}
  }
  function send(event, data, volatile = false) {
    if (!live || !socket.connected) return;
    (volatile ? socket.volatile : socket).emit('c2d', { event, data });
  }
  function move(reliable = false) {
    const brake = car && held.has('brake');
    const y = car ? (brake ? 0 : Number(held.has('gas')) - Number(held.has('reverse'))) : axes.y;
    send('move', { x: axes.x, y, look: axes.look, run: !car && held.has('run'), brake }, !reliable);
  }
  // While stopped or steering constantly keep a heartbeat for the display's
  // lost-input timeout. Release events also go through the reliable channel.
  setInterval(() => { if (live && !document.hidden) move(); }, 50);
  function releaseAll() {
    for (const [id, pid] of held) {
      $(id).classList.remove('held', 'moving');
      if ($(id).hasPointerCapture(pid)) $(id).releasePointerCapture(pid);
    }
    held.clear();
    resetAxes();
    $('nub').style.transform = $('eyeKnob').style.transform = '';
    move(true);
  }
  function notice(title, help, join = false) {
    releaseAll();
    live = false;
    $('notice').hidden = false;
    $('pad').inert = true;
    $('message').textContent = title;
    $('help').textContent = help;
    $('join').hidden = !join;
    heldLock?.release();
  }
  function ready() {
    if (!slot) return;
    live = true;
    $('pad').inert = false;
    $('notice').hidden = true;
    stayAwake();
  }
  function gesture(id, change, reset) {
    const el = $(id);
    function end(e) {
      if (held.get(id) !== e.pointerId) return;
      held.delete(id);
      el.classList.remove('held', 'moving');
      reset?.();
      move(true);
    }
    el.addEventListener('pointerdown', e => {
      if (!live || held.has(id) || e.button !== 0) return;
      e.preventDefault();
      held.set(id, e.pointerId);
      el.setPointerCapture(e.pointerId);
      el.classList.add(change ? 'moving' : 'held');
      change?.(e, el);
      move(true);
      stayAwake();
    });
    if (change) el.addEventListener('pointermove', e => {
      if (held.get(id) === e.pointerId) change(e, el);
    });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(name, end);
  }
  for (const id of ['gas', 'reverse', 'brake', 'run']) gesture(id);
  gesture('stick', (e, el) => {
    const r = el.getBoundingClientRect(), radius = r.width * .32;
    const x = (e.clientX - r.left - r.width / 2) / radius;
    const y = car ? 0 : -(e.clientY - r.top - r.height / 2) / radius;
    const mag = Math.hypot(x, y);
    const gain = mag > .085 ? Math.min(1, (mag - .085) / .915) / mag : 0;
    axes.x = x * gain;
    axes.y = y * gain;
    $('nub').style.transform = 'translate(' + (axes.x * radius) + 'px,' + (-axes.y * radius) + 'px)';
  }, () => {
    axes.x = axes.y = 0;
    $('nub').style.transform = '';
  });
  gesture('look', (e, el) => {
    const r = el.getBoundingClientRect();
    const f = Math.min(1, Math.max(-1, ((e.clientX - r.left) / r.width - .5) * 2.7));
    axes.look = Math.abs(f) > .085 ? f : 0;
    $('eyeKnob').style.transform = 'translateX(' + (axes.look * r.width * .335) + 'px)';
  }, () => {
    axes.look = 0;
    $('eyeKnob').style.transform = '';
  });
  for (const type of ['enter', 'camera', 'mission', 'reset']) {
    $(type).addEventListener('click', () => {
      if (type === 'reset') releaseAll();
      send('action', { type });
      stayAwake();
    });
  }
  for (const event of ['blur', 'pagehide', 'resize']) window.addEventListener(event, releaseAll);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) releaseAll();
    else stayAwake();
  });
  $('pad').addEventListener('contextmenu', e => e.preventDefault());
  function update(p) {
    if (!p) return;
    if (car !== !!p.car) {
      releaseAll();
      car = !!p.car;
      $('pad').className = car ? 'car' : 'walk';
      $('modeText').textContent = car ? '차량' : '도보';
      $('modeIcon').setAttribute('href', car ? '#car' : '#foot');
      $('enterIcon').setAttribute('href', car ? '#foot' : '#car');
      $('enterText').textContent = car ? '내리기' : '차 타기';
      $('driveHint').textContent = car ? '좌우 조향' : '이동';
    }
    $('speed').textContent = Math.round(Math.abs(+p.speed || 0));
    const active = Boolean(p.task);
    $('mission').classList.toggle('active', active);
    $('mission').setAttribute('aria-label', active ? '임무 종료' : '임무 시작');
    $('goal').textContent = active ? p.goal || '임무 진행 중' : '임무 시작';
    $('dist').textContent = active ? (Number.isFinite(p.dist) ? Math.round(p.dist) + ' m · ' : '') + '임무 중단' : car ? '자유 주행' : '자유 탐색';
  }
  function connect() {
    clearTimeout(retry);
    if (socket.connected) socket.emit('join', { role: 'controller', room, token });
  }
  socket.on('connect', connect);
  socket.on('assigned', p => {
    if (p.game !== 'seoul') {
      if (/^[a-z0-9]+$/.test(p.game)) location.replace('/play/' + (p.game === 'baseball' ? '' : p.game + '/') + '?room=' + encodeURIComponent(room));
      return;
    }
    retries = 0;
    slot = p.slot;
    $('seat').textContent = slot + 'P';
    $('seat').style.setProperty('--player', p.color || '#ffb137');
    $('room').textContent = room;
    ready();
  });
  socket.on('game_state', s => update(s?.players?.[slot]));
  socket.on('display_status', s => s.connected ? ready() : notice('큰 화면을 기다리고 있습니다', '연결되면 자동으로 돌아갑니다.'));
  socket.on('disconnect', () => {
    slot = 0;
    clearTimeout(retry);
    notice('다시 연결하고 있습니다', '네트워크 연결을 확인하세요.');
  });
  socket.on('no_room', () => {
    notice('방을 찾지 못했습니다', '큰 화면의 QR을 다시 찍거나 방 코드를 입력하세요.', true);
    clearTimeout(retry);
    if (++retries <= 6) retry = setTimeout(connect, 3000);
  });
  socket.on('connect_error', () => notice('서버에 연결하지 못했습니다', '인터넷 연결을 확인하세요. 잠시 후 자동으로 다시 시도합니다.'));
  function closed(title) {
    slot = 0;
    clearTimeout(retry);
    socket.disconnect();
    notice(title, '다른 방은 QR이나 방 코드로 참가할 수 있습니다.', true);
  }
  socket.on('replaced', () => closed('다른 탭에서 조작 중입니다'));
  socket.on('room_expired', () => closed('이 방은 종료되었습니다'));
  socket.on('room_closed', () => closed('이 방은 종료되었습니다'));
  socket.on('room_full', () => closed('참가 인원이 모두 찼습니다'));
  $('join').addEventListener('submit', e => {
    e.preventDefault();
    const code = $('code').value.toUpperCase().trim();
    if (/^[A-Z0-9]{4}$/.test(code)) location.replace('?room=' + code);
    else $('help').textContent = '영문 또는 숫자 4자리를 입력하세요.';
  });
  if (room) socket.connect();
  else notice('광화문', '큰 화면의 QR을 찍거나 방 코드를 입력하세요.', true);
})();
