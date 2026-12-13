// Exercise the real Socket.IO transport on loopback. Never connect to a live game.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { io: connect } = require('socket.io-client');
const { httpServer, io, rooms } = require('../server');

function until(socket, event, check = () => true) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, receive);
      reject(new Error('Waiting for ' + event + ' on ' + socket.id));
    }, 9000);
    function receive(value) {
      if (!check(value)) return;
      clearTimeout(timer);
      socket.off(event, receive);
      resolve(value);
    }
    socket.on(event, receive);
  });
}
const arena = (client, type, fields) => client.emit('arena', {type, ...fields});
const seat = (frame, slot) => frame.players.find(p => p.slot === slot);

test('광화문 10인 서버 경기에서 준비, 독립 조작, 장비 획득, 관전 화면 재접속과 대기실 복귀', {timeout: 30000}, async t => {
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
  const screen = make();
  const display = {role:'display',game:'seoul'};
  screen.emit('join', display);
  const {code,max} = await until(screen,'room');
  assert.equal(max,10);
  const host = rooms.get(code);
  assert.ok(host.arena);
  const expected = Array.from({length:10}, (_, i) => i);
  const publicChoices = [];
  screen.on('arena:avatar',n=>publicChoices.push(n));
  await t.test('중계 화면은 캐릭터를 선택하거나 다른 사람의 선택을 볼 수 없다', async () => {
    const defaults = until(screen,'arena:roster',r=>r.loaded.includes(0));
    arena(screen,'loaded');
    const lobby = await defaults;
    assert.equal(lobby.bots,false);
    assert.equal('avatars' in lobby,false);
    arena(screen,'avatar',{avatar:9});
  });
  const phones = [];
  const controller = i => ({role:'controller',room:code,token:'royale-player-'+i});
  const fullRoster = until(screen,'arena:roster',r => r.seats.length === 10);
  for(let i = 1; i <= 10; i++){
    const phone = make();
    phones.push(phone);
    phone.emit('join',controller(i));
    const assigned = await until(phone,'assigned');
    assert.equal(assigned.slot,i);
    assert.equal(assigned.game,'seoul');
  }
  const seats = phones.map((_,i)=>i+1);
  assert.deepEqual((await fullRoster).seats,seats);
  const extra = make();
  extra.emit('join', controller(11));
  assert.equal((await until(extra,'room_full')).max,10);

  // A loaded display alone cannot start while a connected phone is still loading.
  const pending = until(screen,'arena:notice');
  arena(screen,'loaded');
  arena(screen,'start');
  assert.ok(await pending);
  assert.equal(host.lastState.phase,'lobby');
  const ready = until(screen,'arena:roster',r => r.loaded.length === 11);
  const personal = phones.map(phone=>until(phone,'arena:avatar'));
  for(const phone of phones) arena(phone,'loaded');
  assert.deepEqual(await Promise.all(personal),expected);
  assert.deepEqual((await ready).loaded.sort((a,b)=>a-b),[0,...seats]);
  await t.test('참가자는 자기 자리만 변경하고, 같은 캐릭터를 중복 선택할 수 없다', async () => {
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
    const taken = until(phones[9],'arena:notice');
    arena(phones[9],'avatar',{avatar:13});
    await taken;
    assert.deepEqual(otherChoices,[]);
    assert.deepEqual(publicChoices,[]);
    phones[9].off('arena:avatar',listen);
    const validated = until(phones[9],'arena:avatar');
    for (const avatar of [-1,14,12.5,'10',null]) arena(phones[9],'avatar',{avatar});
    arena(phones[9],'loaded');
    assert.equal(await validated,expected[9]);
  });
  await t.test('접속이 끊긴 참가자의 캐릭터를 재접속 시 복구한다', async () => {
    const absent = until(screen,'arena:roster',r=>!r.seats.includes(1));
    phones[0].disconnect();
    await absent;
    const next = until(phones[1],'arena:avatar');
    arena(phones[1],'avatar',{direction:-1});
    assert.equal(await next,0); // 1P vacated 0.
    const wrapped = until(phones[1],'arena:avatar');
    arena(phones[1],'avatar',{direction:-1}); // Skip reserved 1P, wrapping past 0.
    assert.equal(await wrapped,12);
    const back = until(phones[1],'arena:avatar');
    arena(phones[1],'avatar',{direction:1});
    assert.equal(await back,0);
    const original = until(phones[1],'arena:avatar');
    arena(phones[1],'avatar',{direction:1});
    assert.equal(await original,1);
    const reserved = until(phones[1],'arena:notice');
    arena(phones[1],'avatar',{avatar:13});
    await reserved;
    phones[0] = make();
    const rejoined = until(phones[0],'assigned');
    const restored = until(phones[0],'arena:roster');
    phones[0].emit('join',controller(1));
    assert.equal((await rejoined).slot,1);
    assert.equal('avatars' in await restored,false);
    const selected = until(phones[0],'arena:avatar');
    const ready = until(screen,'arena:roster',r=>r.loaded.includes(1));
    arena(phones[0],'loaded');
    assert.equal(await selected,13);
    await ready;
  });
  const initial = until(screen,'arena:state');
  const maps = until(phones[9],'arena:map');
  const onPhones = phones.map(p => until(p,'arena:state'));
  arena(phones[0],'start');
  const first = await initial;
  assert.equal(first.wait,3);
  assert.equal(first.keyboard,false);
  assert.ok(first.players.every(p=>p.gear===null && p.hp===100 && p.alive && !p.bot));
  assert.deepEqual(first.players.map(p=>p.slot),seats);
  assert.deepEqual(first.players.map(p=>p.avatar),expected);
  assert.ok((await Promise.all(onPhones)).every(frame => frame.round === first.round && frame.players.length===10));
  const map = await maps;
  assert.ok(map.loot.length>=10 && map.cover.length>0);
  assert.ok(first.cars.length && first.cars.every(c=>c.hp===100 && !c.driver && !c.speed));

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
  const changes = until(screen,'arena:map',m=>m.loot.length<=map.loot.length-2);
  const collecting = until(phones[4],'arena:state',f=>seat(f,1).gear && seat(f,10).gear);
  // Controllers drive their own slots only. An extra slot field is ignored.
  const run = () => {
    arena(phones[0],'move',{slot:2,run:true,y:1});
    arena(phones[9],'move',{y:1});
  };
  const moving = setInterval(run,60);
  let frame;
  try {
    run();
    frame = await collecting;
  } finally {
    clearInterval(moving);
    arena(phones[0],'move',{y:0});
    arena(phones[9],'move',{y:0});
  }
  const after = await changes;
  assert.equal('cover' in after,false); // Static scenery only travels on the initial map and reconnect.
  for (const i of seats) {
    const before = seat(first,i), now = seat(frame,i);
    const delta = Math.hypot(now.x-before.x,now.z-before.z);
    if (i===1 || i===10) {
      assert.ok(delta>3.8);
      assert.ok(map.loot.some(item=>item.type===now.gear && !after.loot.some(left=>left.id===item.id)));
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
  assert.equal(host.lastState.phase,'playing');
  const readyAgain = until(replacement,'arena:roster',r=>r.loaded.includes(0));
  arena(replacement,'loaded');
  await readyAgain;
  const back = until(phones[9],'arena:roster',r=>r.phase==='lobby');
  arena(replacement,'lobby');
  const lobby = await back;
  assert.deepEqual(lobby.seats,seats);
  assert.equal('avatars' in lobby,false);
  assert.deepEqual(publicChoices,[]);
  assert.equal(host.lastState.phase,'lobby');
});
