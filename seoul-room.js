// Only the server advances a match. A phone may submit controls for its own
// reserved slot, never positions, hits, health, gear, or someone else's input.
const { packFrame } = require('./public/seoul/frame.mjs');
const plan = require('./public/seoul/plan.json');
const { createArena, teamFor, MAX_PLAYERS, MAX_HP } = require('./public/seoul/arena.mjs');
const actions = new Set(['car','heal','take','drop','reload','lift','skill','jump']);
const axis = v => typeof v === 'number' && Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0;
const warmup = 3;
const avatarCount = 14;
function arenaRoom(room, io, onPhase) {
  let sim, interval, keyboard = false, bots = true, difficulty = 'normal', teams = false, round = 0, staticMap, frame, lootKey, startTime, stepped;
  const loaded = new Set(), ready = new Set(), inputs = new Map(), entrants = new Set();
  // Keep one choice per seat across reconnects and rematches, including AI seats.
  const avatars = Array.from({length:MAX_PLAYERS}, (_, i) => i % avatarCount);
  const all = () => io.to(room.code + ':display').to(room.code + ':controllers');
  const playing = slot => entrants.has(slot);
  const keyboardSeat = slot => keyboard && slot === 1;
  const waiting = slot => room.lastState.phase === 'playing' && !playing(slot);
  // A phone choosing its character should neither see nor render the bot
  // currently using its slot. Only roster updates go to the entire room.
  const live = () => io.to(room.code + ':display').to([...entrants].map(slot=>room.code + ':slot:' + slot));
  const seats = () => [...room.slots.values()].filter(e => e.connected).map(e => e.slot).sort((a,b)=>a-b);
  function status() {
    const present = seats(), confirmed = present.filter(slot => ready.has(slot));
    const phase = room.lastState.phase;
    // A gap in the seat list must not skew the sides. During a match a
    // disconnect never changes the teams of the other players.
    const teamBySlot = {};
    if (teams) {
      if (phase === 'lobby' || !frame) {
        for (const slot of present) teamBySlot[slot] = teamFor(slot, present, true);
      } else {
        for (const player of frame?.players || []) teamBySlot[player.slot] = player.team;
      }
    }
    const joinableCount = phase === 'over' || room.closeAt ? 0 : MAX_PLAYERS-room.slots.size-Number(keyboard);
    all().emit('arena:roster', { seats:present, loaded:[...loaded], ready:confirmed, bots, difficulty, keyboard, teams, teamBySlot, round, phase,
      waiting:present.filter(waiting), joinHP:frame?.joinHP ?? MAX_HP, joinableCount });
    // Phones only see their own preview. The display sees confirmed picks.
    if (phase === 'lobby' && room.displayId) {
      io.to(room.displayId).emit('arena:lineup', confirmed.map(slot => ({slot, avatar:avatars[slot-1]})));
    }
  }
  function stop() {
    clearInterval(interval);
    interval = null;
    inputs.clear();
  }
  function publish(full = false, newcomer = null) {
    const {cover, loot, ...data} = sim.snapshot({includeCover:full});
    const done = data.phase === 'over';
    const updateRoster = full || newcomer || frame?.joinHP !== data.joinHP;
    const key = JSON.stringify(loot);
    const changed = full || key !== lootKey;
    if (changed) {
      staticMap = {round, cover:cover ?? staticMap.cover, loot};
      lootKey = key;
    }
    frame = { ...data, round, keyboard, wait:Math.max(0, Math.ceil((startTime - performance.now())/1000)) };
    if (done) { stop(); onPhase('over'); }
    if (done || updateRoster) status();
    // A private full map precedes a newcomer's first frame. Existing clients
    // already have the scenery and need only subsequent inventory updates.
    if (changed) live().emit('arena:map', full ? staticMap : {round,loot});
    if (newcomer) newcomer.emit('arena:map', staticMap);
    if (done) for (const slot of seats()) {
      if (!playing(slot)) io.to(room.code + ':slot:' + slot).emit('arena:map', staticMap);
    }
    // A preceding reliable map or roster write can make the transport busy
    // for the rest of this tick. Keep its matching state in order, while
    // ordinary motion frames remain droppable on a slow connection.
    const channel = done ? all() : changed || updateRoster ? live() : live().volatile;
    channel.emit('arena:state', packFrame(frame));
  }
  function tick() {
    if (room.closed) return stop();
    const now = performance.now();
    if (now < startTime) return publish();
    for (const [slot, input] of inputs) if (now - input.at > 460) {
      inputs.delete(slot);
      sim.input(slot, {x:0, y:0, turn:0, run:false, brake:false, aim:false, fire:false});
    }
    // Two simulation steps per packet in steady state. Cap catch-up after a long stall.
    stepped = Math.max(stepped, now - 220);
    while (stepped + 1000/30 <= now) {
      sim.step(1/30);
      stepped += 1000/30;
    }
    publish();
  }
  function lobby() {
    stop();
    sim = frame = staticMap = null;
    keyboard = false;
    entrants.clear();
    ready.clear();
    onPhase('lobby');
    status();
  }
  function start(socket) {
    if (room.lastState.phase !== 'lobby' || room.closed || room.closeAt) return;
    const present = seats();
    if (!room.displayId || !loaded.has(0) || !present.every(n => loaded.has(n))) {
      return socket.emit('arena:notice', '모두 서울을 불러온 뒤 시작할 수 있어요.');
    }
    if (!present.every(n => ready.has(n))) {
      return socket.emit('arena:notice', '모든 참가자가 휴대폰에서 준비를 눌러야 시작할 수 있어요.');
    }
    keyboard = !present.length;
    if (keyboard && room.slots.has(1)) {
      // A disconnected lobby phone did not enter this match. The host now
      // occupies 1P, so returning phones must be allocated a different seat.
      clearTimeout(room.slots.get(1).timer);
      room.slots.delete(1);
    }
    for (const slot of present) entrants.add(slot);
    sim = createArena(plan, keyboard ? [1] : present, { bots, difficulty, teams, avatars, seed:Math.floor(Math.random()*2147483647) });
    round++;
    ready.clear();
    onPhase('playing');
    stepped = startTime = performance.now() + warmup*1000;
    publish(true);
    interval = setInterval(() => {
      try { tick(); } catch (err) {
        console.error('[seoul]', err);
        lobby();
        all().emit('arena:notice', '경기를 다시 시작해 주세요.');
      }
    }, 1000/15);
    interval.unref?.();
  }
  function releaseControls(slot) {
    loaded.delete(slot);
    ready.delete(slot);
    // A live tab handoff retires the old socket without disconnecting it.
    // Release held directions and firing before the new device finishes loading.
    const owner = !slot && keyboard ? 1 : slot;
    if (sim && owner && inputs.delete(owner)) {
      sim.input(owner,{x:0,y:0,turn:0,fire:false,brake:false,run:false,aim:false});
    }
  }
  function join(socket) {
    const slot = socket.data.slot || 0;
    releaseControls(slot);
    // Preload only the private skin, including a returning player's choice.
    // The separate loaded acknowledgement still gates readiness.
    if (slot) socket.emit('arena:avatar', avatars[slot-1]);
    status();
    if (frame && (!slot || !waiting(slot))) {
      socket.emit('arena:map', staticMap);
      socket.emit('arena:state', frame);
    }
  }
  function leave(slot) {
    releaseControls(slot);
    status();
  }
  function handle(socket, data) {
    if (!data || typeof data !== 'object') return;
    const display = socket.data.role === 'display';
    const seat = display ? 0 : socket.data.slot;
    if (display ? room.displayId !== socket.id : !seat || room.slots.get(seat)?.socketId !== socket.id) return;
    if (data.type === 'loaded') {
      loaded.add(seat);
      // Before play, each phone receives only its own preview. Public roster
      // changes (ready, AI, disconnect) never reveal anyone's choice.
      if (!display) socket.emit('arena:avatar', avatars[seat-1]);
      status();
      return;
    }
    if (!loaded.has(seat)) return;
    if (data.type === 'ready') {
      if (display || typeof data.enabled !== 'boolean') return;
      if (waiting(seat)) {
        if (!data.enabled || room.closeAt || !sim) return;
        if (!sim.join(seat, avatars[seat-1])) return socket.emit('arena:notice','지금은 참가할 수 없어요. 잠시 후 다시 준비해 주세요.');
        entrants.add(seat);
        publish(false,socket);
        return;
      }
      if (room.lastState.phase !== 'lobby') return;
      if (data.enabled) ready.add(seat);
      else ready.delete(seat);
      status();
      return;
    }
    if (data.type === 'avatar') {
      if (display || (room.lastState.phase !== 'lobby' && !waiting(seat)) || ready.has(seat)) return;
      const index = seat - 1;
      let {avatar,direction} = data;
      // Resolve each tap independently. Players can choose the same animal.
      if (direction === -1 || direction === 1) {
        avatar = (avatars[index] + direction + avatarCount) % avatarCount;
      }
      if (!Number.isInteger(avatar) || avatar < 0 || avatar >= avatarCount || avatar === avatars[index]) return;
      avatars[index] = avatar;
      socket.emit('arena:avatar', avatar);
      return;
    }
    if (display) {
      if (data.type === 'start') return start(socket);
      if (data.type === 'lobby' && room.lastState.phase !== 'lobby') return lobby();
      if (room.lastState.phase === 'lobby' && data.type === 'difficulty') {
        if (['easy','normal','hard'].includes(data.level)) {
          difficulty = data.level;
          status();
        }
        return;
      }
      if (room.lastState.phase === 'lobby' && typeof data.enabled === 'boolean') {
        if (data.type === 'bots') { bots = data.enabled; status(); return; }
        if (data.type === 'teams') { teams = data.enabled; status(); return; }
      }
    }
    if (!sim || (display ? !keyboard : !playing(seat)) || room.lastState.phase !== 'playing' || performance.now() < startTime) return;
    const slot = display ? 1 : seat;
    if (!frame?.players.some(p => p.slot === slot && p.alive && !p.bot)) return;
    if (data.type === 'move') {
      const now = performance.now();
      const last = inputs.get(slot);
      if (last && now - last.at < 9 && data.fire && last.fire) return;
      inputs.set(slot,{at:now,fire:!!data.fire});
      sim.input(slot, {
        x:axis(data.x), y:axis(data.y), turn:axis(data.turn), yaw:Number.isFinite(data.yaw)?data.yaw:undefined,
        pitch:Number.isFinite(data.pitch)?data.pitch:0, pan:Number.isFinite(data.pan)?data.pan:0,
        walk:!!data.walk, brake:!!data.brake, run:!!data.run, aim:!!data.aim, fire:!!data.fire
      });
    } else if (actions.has(data.type)) {
      const message = sim.action(slot,data.type);
      if (message) socket.emit('arena:notice', message);
    }
  }
  return {handle,join,leave,stop,status,playing,keyboardSeat};
}
module.exports = arenaRoom;
