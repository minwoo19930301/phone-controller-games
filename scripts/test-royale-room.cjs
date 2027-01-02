// Exercise the real Socket.IO transport on loopback. Never connect to a live game.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { io: connect } = require('socket.io-client');
const { unpackFrame } = require('../public/seoul/frame.mjs');
const { httpServer, io, rooms } = require('../server');

function until(socket, event, check = () => true) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, receive);
      reject(new Error('Waiting for ' + event + ' on ' + socket.id));
    }, 9000);
    function receive(value) {
      if (event === 'arena:state') value = unpackFrame(value);
      if (!check(value)) return;
      clearTimeout(timer);
      socket.off(event, receive);
      resolve(value);
    }
    socket.on(event, receive);
  });
}
const arena = (client, type, fields) => client.emit('arena', {type, ...fields});
// Wait until the server has processed preceding messages, including ignored ones.
const flush = client => client.timeout(3000).emitWithAck('ping_rtt', 0);
const seat = (frame, slot) => frame.players.find(p => p.slot === slot);

test('광화문 50인 서버 경기에서 준비, 독립 조작, 보급품 획득, 관전 화면 재접속과 대기실 복귀', {timeout: 30000}, async t => {
  await new Promise(resolve => httpServer.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + httpServer.address().port;
  const clients = [];
  const make = () => {
    const socket = connect(url, {transports:['websocket'], forceNew:true, reconnection:false});
    clients.push(socket);
    return socket;
  };
  t.after(async () => {
    for (const socket of clients) socket.disconnect();
    await new Promise(resolve => io.close(resolve));
    // Release server-side seat/room timers even on failure.
    for (const r of rooms.values()) {
      r.arena?.stop();
      for (const key of ['cleanup','limitTimer','warnTimer','hardTimer']) clearTimeout(r[key]);
      for (const entry of r.slots.values()) clearTimeout(entry.timer);
    }
    rooms.clear();
  });
  let screen = make();
  const display = {role:'display',game:'seoul'};
  screen.emit('join', display);
  const {code,max} = await until(screen,'room');
  assert.equal(max,50);
  const host = rooms.get(code);
  assert.ok(host.arena);
  const expected = Array.from({length:max}, (_, i) => i%14);
  const publicChoices = [];
  screen.on('arena:avatar',n=>publicChoices.push(n));
  await t.test('중계 화면은 캐릭터를 고르거나 준비할 수 없다', async () => {
    const defaults = until(screen,'arena:roster',r=>r.loaded.includes(0));
    const empty = until(screen,'arena:lineup');
    arena(screen,'loaded');
    const lobby = await defaults;
    assert.equal(lobby.bots,true);
    assert.equal(lobby.joinableCount,max);
    assert.equal('avatars' in lobby,false);
    assert.deepEqual(await empty,[]);
    arena(screen,'avatar',{avatar:9});
    arena(screen,'ready',{enabled:true});
    const checked = until(screen,'arena:roster',r=>r.bots);
    arena(screen,'bots',{enabled:true});
    assert.deepEqual((await checked).ready,[]);
    const off = until(screen,'arena:roster',r=>!r.bots);
    arena(screen,'bots',{enabled:false});
    await off;
  });
  const phones = [];
  const leaks = [];
  const makePhone = () => {
    const phone = make();
    phone.on('arena:lineup',lineup=>leaks.push(lineup));
    return phone;
  };
  const controller = i => ({role:'controller',room:code,token:'royale-player-'+i});
  const fullRoster = until(screen,'arena:roster',r => r.seats.length === max);
  for(let i = 1; i <= max; i++){
    const phone = makePhone();
    phones.push(phone);
    phone.emit('join',controller(i));
    const assigned = await until(phone,'assigned');
    assert.equal(assigned.slot,i);
    assert.equal(assigned.game,'seoul');
  }
  const seats = phones.map((_,i)=>i+1);
  assert.deepEqual((await fullRoster).seats,seats);
  const extra = make();
  extra.emit('join', controller(max+1));
  assert.equal((await until(extra,'room_full')).max,max);

  // A loaded display alone cannot start while a connected phone is still loading.
  const pending = until(screen,'arena:notice');
  arena(screen,'loaded');
  arena(screen,'start');
  assert.ok(await pending);
  assert.equal(host.lastState.phase,'lobby');
  const loaded = until(screen,'arena:roster',r => r.loaded.length === max+1);
  const personal = phones.map(phone=>until(phone,'arena:avatar'));
  arena(phones[0],'ready',{enabled:true}); // Ignored until this phone has loaded.
  for(const phone of phones) arena(phone,'loaded');
  assert.deepEqual(await Promise.all(personal),expected);
  assert.deepEqual((await loaded).loaded.sort((a,b)=>a-b),[0,...seats]);
  assert.deepEqual((await loaded).ready,[]);
  const notReady = until(screen,'arena:notice');
  arena(screen,'start');
  assert.match(await notReady,/준비/);
  assert.equal(host.lastState.phase,'lobby');
  await t.test('참가자는 자기 자리만 변경하고, 같은 캐릭터를 중복 선택할 수 있다', async () => {
    const otherChoices = [];
    const listen = n=>otherChoices.push(n);
    phones[9].on('arena:avatar',listen);
    const checked = until(screen,'arena:roster');
    arena(screen,'avatar',{avatar:10});
    arena(screen,'loaded');
    assert.equal('avatars' in await checked,false);
    const choice = until(phones[0],'arena:avatar');
    arena(phones[0],'avatar',{direction:-1,slot:2});
    expected[0] = 13;
    assert.equal(await choice,13);
    assert.deepEqual(otherChoices,[]);
    const taken = until(phones[9],'arena:avatar');
    arena(phones[9],'avatar',{avatar:13});
    assert.equal(await taken,13);
    expected[9]=13;
    assert.deepEqual(otherChoices,[13]);
    assert.deepEqual(publicChoices,[]);
    phones[9].off('arena:avatar',listen);
    const validated = until(phones[9],'arena:avatar');
    for (const avatar of [-1,14,12.5,'10',null]) arena(phones[9],'avatar',{avatar});
    arena(phones[9],'loaded');
    assert.equal(await validated,expected[9]);
  });
  await t.test('준비한 자리만 중계 화면에 보이고 준비 취소 전까지 캐릭터가 고정된다', async () => {
    const phone = phones[0];
    arena(phone,'bots',{enabled:true});
    for (const enabled of ['true',1,null]) arena(phone,'ready',{enabled});
    await flush(phone);
    await flush(screen);
    const privateLineup = until(screen,'arena:lineup');
    const check = until(phone,'arena:roster');
    arena(phone,'loaded');
    assert.deepEqual(await privateLineup,[]);
    const privateRoster = await check;
    assert.equal(privateRoster.bots,false);
    assert.deepEqual(privateRoster.ready,[]);
    const visible = until(screen,'arena:lineup');
    const confirmed = until(phones[9],'arena:roster',r=>r.ready.includes(1));
    arena(phone,'ready',{enabled:true,slot:2});
    assert.deepEqual(await visible,[{slot:1,avatar:13}]);
    const roster = await confirmed;
    assert.deepEqual(roster.ready,[1]);
    assert.equal('avatars' in roster || 'lineup' in roster,false);
    const locked = until(phone,'arena:avatar');
    const stillReady = until(screen,'arena:lineup');
    arena(phone,'avatar',{direction:-1});
    arena(phone,'loaded');
    assert.equal(await locked,13);
    assert.deepEqual(await stillReady,[{slot:1,avatar:13}]);
    const hidden = until(screen,'arena:lineup');
    arena(phone,'ready',{enabled:false});
    assert.deepEqual(await hidden,[]);
    const unlocked = until(phone,'arena:avatar');
    arena(phone,'avatar',{direction:-1});
    assert.equal(await unlocked,12);
    const restored = until(phone,'arena:avatar');
    arena(phone,'avatar',{direction:1});
    assert.equal(await restored,13);
    const again = until(screen,'arena:lineup');
    arena(phone,'ready',{enabled:true});
    assert.deepEqual(await again,[{slot:1,avatar:13}]);
    assert.deepEqual(leaks,[]);
  });
  await t.test('접속이 끊긴 참가자의 캐릭터는 복구하고 준비는 해제한다', async () => {
    const absent = until(screen,'arena:roster',r=>!r.seats.includes(1));
    const hidden = until(screen,'arena:lineup');
    phones[0].disconnect();
    assert.deepEqual((await absent).ready,[]);
    assert.deepEqual(await hidden,[]);
    const next = until(phones[1],'arena:avatar');
    arena(phones[1],'avatar',{direction:-1});
    assert.equal(await next,0); // 1P vacated 0.
    const wrapped = until(phones[1],'arena:avatar');
    arena(phones[1],'avatar',{direction:-1});
    assert.equal(await wrapped,13);
    const back = until(phones[1],'arena:avatar');
    arena(phones[1],'avatar',{direction:1});
    assert.equal(await back,0);
    const original = until(phones[1],'arena:avatar');
    arena(phones[1],'avatar',{direction:1});
    assert.equal(await original,1);
    const reserved = until(phones[1],'arena:avatar');
    arena(phones[1],'avatar',{avatar:13});
    assert.equal(await reserved,13);
    expected[1]=13;
    phones[0] = makePhone();
    const rejoined = until(phones[0],'assigned');
    const restored = until(phones[0],'arena:roster');
    phones[0].emit('join',controller(1));
    assert.equal((await rejoined).slot,1);
    assert.equal('avatars' in await restored,false);
    const selected = until(phones[0],'arena:avatar');
    const loaded = until(screen,'arena:roster',r=>r.loaded.includes(1));
    arena(phones[0],'loaded');
    assert.equal(await selected,13);
    assert.deepEqual((await loaded).ready,[]);
  });
  await t.test('전원이 준비해도 시작은 현재 중계 화면에서만 할 수 있다', async () => {
    const partial = until(screen,'arena:roster',r=>r.ready.length===max-1);
    for (const phone of phones.slice(1)) arena(phone,'ready',{enabled:true});
    assert.deepEqual((await partial).ready,seats.slice(1));
    const pending = until(screen,'arena:notice');
    arena(screen,'start');
    assert.match(await pending,/준비/);
    const lineup = until(screen,'arena:lineup',rows=>rows.length===max);
    arena(phones[0],'ready',{enabled:true});
    const everyone = seats.map(slot=>({slot,avatar:expected[slot-1]}));
    assert.deepEqual(await lineup,everyone);
    arena(phones[0],'start');
    await flush(phones[0]);
    assert.equal(host.lastState.phase,'lobby');
    const retired = screen;
    screen = make();
    screen.on('arena:avatar',n=>publicChoices.push(n));
    const restored = until(screen,'arena:lineup');
    screen.emit('join',{...display,room:code});
    assert.deepEqual(await restored,everyone);
    arena(retired,'start');
    await flush(retired);
    arena(screen,'start'); // A replacement display needs to load first.
    await flush(screen);
    assert.equal(host.lastState.phase,'lobby');
    const ready = until(screen,'arena:roster',r=>r.loaded.includes(0));
    arena(screen,'loaded');
    assert.deepEqual((await ready).ready,seats);
    assert.deepEqual(leaks,[]);
  });
  await t.test('같은 자리에서 기기를 바꾸면 새 기기에서 다시 준비해야 한다', async () => {
    const old = phones[0];
    const replaced = until(old,'replaced');
    const waiting = until(screen,'arena:roster',r=>!r.loaded.includes(1));
    phones[0] = makePhone();
    phones[0].emit('join',controller(1));
    await replaced;
    assert.deepEqual((await waiting).ready,seats.slice(1));
    const restored = until(phones[0],'arena:avatar');
    arena(phones[0],'loaded');
    assert.equal(await restored,13);
    arena(old,'ready',{enabled:true});
    await flush(old);
    const denied = until(screen,'arena:notice');
    arena(screen,'start');
    assert.match(await denied,/준비/);
    const complete = until(screen,'arena:roster',r=>r.ready.length===max);
    arena(phones[0],'ready',{enabled:true});
    assert.deepEqual((await complete).ready,seats);
  });
  const initial = until(screen,'arena:state');
  const maps = until(phones[9],'arena:map');
  const onPhones = phones.map(p => until(p,'arena:state'));
  // Fix only the initial draw for the two scripted pickup routes below.
  const draw = t.mock.method(Math,'random',() => 337.5/2147483647);
  arena(screen,'start');
  const first = await initial;
  draw.mock.restore();
  if (!process.env.ROOM_PLAY_LIMIT_MS) {
    assert.equal(host.limits.playMs,0);
    assert.ok(!host.limitTimer && !host.hardTimer);
  }
  assert.equal(first.wait,3);
  assert.equal(first.keyboard,false);
  assert.ok(first.players.every(p=>p.gear===null && p.hp===5 && p.alive && !p.bot));
  assert.deepEqual(first.players.map(p=>p.slot),seats);
  assert.deepEqual(first.players.map(p=>p.avatar),expected);
  assert.ok((await Promise.all(onPhones)).every(frame => frame.round === first.round && frame.players.length===max));
  const map = await maps;
  assert.ok(map.loot.length>=10 && map.cover.length>0);
  assert.ok(first.cars.length===16 && first.cars.every(c=>c.hp===100 && !c.driver && !c.speed));

  arena(phones[0],'avatar',{avatar:11}); // Frozen at the start of the round.
  const live = await until(screen,'arena:state',f => f.wait===0);
  assert.deepEqual(live.players.map(p=>p.avatar),expected);
  // The broadcast and the other phone see the same validated camera angles.
  const cameraFrames = [screen, phones[3]].map(client =>
    until(client,'arena:state',f => seat(f,1).pitch===.31 && seat(f,10).pitch===-.68));
  arena(phones[0],'move',{slot:2,pitch:.31,pan:2});
  arena(phones[9],'move',{pitch:-1});
  for (const frame of await Promise.all(cameraFrames)) {
    assert.equal(seat(frame,1).pan,0);
    assert.equal(seat(frame,2).pitch,0);
    assert.equal(seat(frame,1).a,seat(first,1).a);
  }
  // Compare the tick sent with each pickup to the first state the phone
  // actually receives after it, independent of wall-clock jitter on CI.
  const sending = t.mock.method(io.of('/').adapter,'broadcast');
  const received = [];
  const watch = (event,data) => {
    if (event==='arena:map') received.push(['map',data.loot.length]);
    if (event==='arena:state') received.push(['state',data.time]);
  };
  phones[4].onAny(watch);
  const changes = until(screen,'arena:map',m=>m.loot.length<=map.loot.length-2);
  const collecting = until(phones[4],'arena:state',f=>seat(f,1).heals && seat(f,10).heals);
  // Controllers drive their own slots only. An extra slot field is ignored.
  const heading = (slot,x,z) => Math.atan2(x-seat(first,slot).x,seat(first,slot).z-z);
  const run = () => {
    arena(phones[0],'move',{slot:2,run:true,y:1,yaw:heading(1,20,145)});
    arena(phones[9],'move',{run:true,y:1,yaw:heading(10,-35,102)});
  };
  const moving = setInterval(run,60);
  let frame;
  try {
    run();
    frame = await collecting;
  } finally {
    clearInterval(moving);
    phones[4].offAny(watch);
    sending.mock.restore();
    arena(phones[0],'move',{y:0});
    arena(phones[9],'move',{y:0});
  }
  const after = await changes;
  const sent = sending.mock.calls.map(call=>call.arguments);
  assert.ok(sent.some(([packet,options])=>packet.data[0]==='arena:state'&&options.flags.volatile));
  const pickups = sent.flatMap(([packet],i)=>packet.data[0]==='arena:map'?[i]:[]);
  assert.ok(pickups.length);
  for (const i of pickups) {
    const mapSize = sent[i][0].data[1].loot.length;
    const [packet,options] = sent[i+1];
    assert.equal(packet.data[0],'arena:state');
    const index = received.findIndex(([kind,n])=>kind==='map'&&n===mapSize);
    assert.ok(index>=0);
    assert.deepEqual(received[index+1],['state',packet.data[1].time]);
    assert.ok(!options.flags.volatile);
  }
  assert.equal('cover' in after,false); // Static scenery only travels on the initial map and reconnect.
  for (const i of seats) {
    const before = seat(first,i), now = seat(frame,i);
    const delta = Math.hypot(now.x-before.x,now.z-before.z);
    if (i===1 || i===10) {
      assert.ok(delta>3.8);
      const [x,z] = i===1 ? [20,145] : [-35,102];
      assert.ok(map.loot.some(item=>item.type==='heal' && item.x===x && item.z===z && !after.loot.some(left=>left.id===item.id)));
    } else {
      assert.equal(delta,0);
      assert.equal(now.gear,null);
    }
  }
  const settled = await until(screen,'arena:state',f=>seat(f,1).speed===0&&seat(f,10).speed===0);
  const replacement = make();
  const replaced = until(screen,'display_replaced');
  const resumed = until(replacement,'arena:state');
  const currentMap = until(replacement,'arena:map');
  const room = until(replacement,'room');
  replacement.emit('join',{...display,room:code});
  await replaced;
  assert.equal((await room).fresh,false);
  const continuing = await resumed;
  assert.equal(continuing.round,first.round);
  assert.ok(continuing.time>=settled.time && continuing.wait===0);
  assert.deepEqual(continuing.players, settled.players);
  const restoredMap = await currentMap;
  assert.deepEqual(restoredMap.loot, after.loot);
  assert.deepEqual(restoredMap.cover, map.cover);
  // Room ownership and slot assignment remain authoritative after reconnection.
  arena(replacement,'skill',{slot:9});
  arena(phones[0],'power',{slot:8,item:'life'});
  const activated=until(phones[1],'arena:state',f=>seat(f,1).skillLeft>0);
  arena(phones[0],'skill',{slot:8,avatar:7});
  const skillFrame=await activated;
  assert.equal(seat(skillFrame,1).avatar,13);
  assert.equal(seat(skillFrame,1).sight,0);
  assert.equal(seat(skillFrame,1).respawns,1);
  assert.ok(skillFrame.players.every(p=>p.slot===1||p.cooldown===0));
  assert.ok(skillFrame.effects.some(e=>e.type==='skill'&&e.ability==='flamingo'&&e.slot===1));
  assert.equal(host.lastState.phase,'playing');
  const readyAgain = until(replacement,'arena:roster',r=>r.loaded.includes(0));
  arena(replacement,'loaded');
  await readyAgain;
  await t.test('50인 경기 중 폰을 교체하면 새 폰이 조작할 때까지 이전 이동 입력을 멈춘다', async () => {
    const previous = phones[9];
    const walking = until(replacement, 'arena:state', f=>seat(f,10).speed > 0);
    arena(previous, 'move', { y:1, run:true, yaw:0 });
    await walking;

    const current = phones[9] = make();
    const taken = until(previous, 'replaced');
    const restored = until(current, 'arena:state');
    current.emit('join', controller(10));
    const state = await restored;
    await taken;
    const next = until(current, 'arena:state', f=>f.time > state.time);
    arena(previous, 'move', { y:1, run:true, yaw:1 });
    const still = await next;
    assert.equal(seat(still,10).speed,0);
    assert.equal(seat(still,10).avatar,seat(state,10).avatar);
    arena(current, 'loaded');
    await flush(current);
  });
  arena(phones[0],'lobby');
  await flush(phones[0]);
  assert.equal(host.lastState.phase,'playing');
  const back = until(phones[9],'arena:roster',r=>r.phase==='lobby');
  const reset = until(replacement,'arena:lineup');
  arena(replacement,'lobby');
  const lobby = await back;
  assert.deepEqual(lobby.seats,seats);
  assert.deepEqual(lobby.ready,[]);
  assert.deepEqual(await reset,[]);
  assert.equal('avatars' in lobby,false);
  assert.deepEqual(publicChoices,[]);
  assert.deepEqual(leaks,[]);
  const rematch = until(replacement,'arena:notice');
  arena(replacement,'start');
  assert.match(await rematch,/준비/);
  assert.equal(host.lastState.phase,'lobby');
  await t.test('접속한 휴대폰만 준비하면 시작되고, 휴대폰이 없으면 키보드로 시작된다', async () => {
    const last = until(replacement,'arena:roster',r=>r.seats.length===1);
    phones.slice(1).forEach(phone=>phone.disconnect());
    await last;
    const confirmed = until(replacement,'arena:lineup',rows=>rows.length===1);
    arena(phones[0],'ready',{enabled:true});
    assert.deepEqual(await confirmed,[{slot:1,avatar:13}]);
    const practice = until(replacement,'arena:state');
    arena(replacement,'start');
    assert.equal((await practice).keyboard,false);
    arena(phones[0],'lobby');
    await flush(phones[0]);
    assert.equal(host.lastState.phase,'playing');
    // Practice has no automatic ending. Supply the room's results phase to
    // exercise rematch permissions without waiting for a full battle.
    host.arena.stop();
    host.lastState = {phase:'over'};
    arena(phones[0],'lobby');
    arena(phones[0],'start');
    await flush(phones[0]);
    assert.equal(host.lastState.phase,'over');
    const alone = until(replacement,'arena:roster',r=>!r.seats.length);
    phones[0].disconnect();
    await alone;
    arena(replacement,'start');
    await flush(replacement);
    assert.equal(host.lastState.phase,'over');
    const empty = until(replacement,'arena:roster',r=>r.phase==='lobby');
    arena(replacement,'lobby');
    await empty;
    const solo = until(replacement,'arena:state',s=>s.keyboard);
    arena(replacement,'start');
    assert.equal((await solo).players.length,1);
    assert.deepEqual(leaks,[]);
  });
});
