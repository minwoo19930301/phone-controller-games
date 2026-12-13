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
  for(const phone of phones) arena(phone,'loaded');
  assert.deepEqual((await ready).loaded.sort((a,b)=>a-b),[0,...seats]);
  const initial = until(screen,'arena:state');
  const maps = until(phones[9],'arena:map');
  const onPhones = phones.map(p => until(p,'arena:state'));
  arena(phones[0],'start');
  const first = await initial;
  assert.equal(first.wait,3);
  assert.equal(first.keyboard,false);
  assert.ok(first.players.every(p=>p.gear===null && p.hp===100 && p.alive && !p.bot));
  assert.deepEqual(first.players.map(p=>p.slot),seats);
  assert.ok((await Promise.all(onPhones)).every(frame => frame.round === first.round && frame.players.length===10));
  const map = await maps;
  assert.ok(map.loot.length>=10 && map.cover.length>0);

  await until(screen,'arena:state',f => f.wait===0);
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
  assert.deepEqual((await currentMap).loot, after.loot);
  assert.equal(host.lastState.phase,'playing');
  const readyAgain = until(replacement,'arena:roster',r=>r.loaded.includes(0));
  arena(replacement,'loaded');
  await readyAgain;
  const back = until(phones[9],'arena:roster',r=>r.phase==='lobby');
  arena(replacement,'lobby');
  assert.deepEqual((await back).seats,seats);
  assert.equal(host.lastState.phase,'lobby');
});
