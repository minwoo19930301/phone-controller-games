// Exercise the real display/controller event path in an isolated loopback room.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {io:connect} = require('socket.io-client');
const {httpServer, io, rooms} = require('../server');

function next(socket, event, accept = () => true) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, receive);
      reject(new Error('Timed out waiting for ' + event));
    }, 5000);
    function receive(value) {
      if (!accept(value)) return;
      clearTimeout(timer);
      socket.off(event, receive);
      resolve(value);
    }
    socket.on(event, receive);
  });
}
const send = (socket,type,enabled) => socket.emit('arena',{type,enabled});
const flush = socket => socket.timeout(3000).emitWithAck('ping_rtt',0);
const roster = (socket, check) => next(socket,'arena:roster',check);

test('광화문 팀전은 큰 화면에서 설정하고, 참가자 준비와 경기 중 팀을 유지한다', async t => {
  await new Promise(resolve => httpServer.listen(0,'127.0.0.1',resolve));
  const url = 'http://127.0.0.1:' + httpServer.address().port;
  const clients = [];
  const open = () => {
    const socket = connect(url,{transports:['websocket'],forceNew:true,reconnection:false});
    clients.push(socket);
    return socket;
  };
  t.after(async () => {
    for (const socket of clients) socket.disconnect();
    await new Promise(resolve => io.close(resolve));
    for (const room of rooms.values()) {
      room.arena?.stop();
      for (const key of ['cleanup','limitTimer','warnTimer','hardTimer']) clearTimeout(room[key]);
      for (const slot of room.slots.values()) clearTimeout(slot.timer);
    }
    rooms.clear();
  });
  const display = open();
  const joined = next(display,'room');
  display.emit('join',{role:'display',game:'seoul'});
  const {code} = await joined;
  const initial = roster(display, r=>r.loaded.includes(0));
  send(display,'loaded');
  const defaults = await initial;
  assert.equal(defaults.teams,false);
  assert.equal(defaults.difficulty,'normal');

  async function joinPhone(i) {
    const phone = open();
    const assigned = next(phone,'assigned');
    phone.emit('join',{role:'controller',room:code,token:'team-room-test-'+i});
    assert.equal((await assigned).slot,i);
    const loaded = roster(display,r=>r.loaded.includes(i));
    send(phone,'loaded');
    await loaded;
    return phone;
  }
  const a=await joinPhone(1), b=await joinPhone(2), c=await joinPhone(3);
  a.emit('arena',{type:'difficulty',level:'hard'});
  send(a,'teams',true);
  send(a,'start');
  await flush(a);
  const firstReady = roster(display,r=>r.ready.includes(1));
  send(a,'ready',true);
  const unchanged = await firstReady;
  assert.equal(unchanged.teams,false);
  assert.equal(unchanged.phase,'lobby');
  assert.equal(unchanged.difficulty,'normal');
  for(const level of ['easy','normal','hard']){
    const changed = roster(c,r=>r.difficulty===level);
    display.emit('arena',{type:'difficulty',level});
    await changed;
  }
  display.emit('arena',{type:'difficulty',level:'bogus'});
  const teamOn = roster(c,r=>r.teams);
  send(display,'teams',true);
  const lobby = await teamOn;
  assert.deepEqual(lobby.teamBySlot,{1:'A',2:'B',3:'A'});
  assert.deepEqual(lobby.ready,[1]);
  assert.equal(lobby.difficulty,'hard');
  assert.equal('avatars' in lobby,false);
  const absent = roster(display,r=>!r.seats.includes(2));
  b.disconnect();
  assert.deepEqual((await absent).teamBySlot,{1:'A',3:'B'});
  const refused = next(display,'arena:notice');
  send(display,'start');
  assert.match(await refused,/준비/);
  const confirmed = roster(display,r=>r.ready.length===2);
  send(c,'ready',true);
  assert.deepEqual((await confirmed).ready,[1,3]);
  const ai = roster(display,r=>r.bots);
  send(display,'bots',true);
  await ai;
  const playing = next(c,'arena:state');
  send(display,'start');
  const match = await playing;
  assert.equal(match.teams,true);
  assert.equal(match.difficulty,'hard');
  display.emit('arena',{type:'difficulty',level:'easy'});
  assert.equal(match.players.length,10);
  for (const team of ['A','B']) assert.equal(match.players.filter(p=>p.team===team).length,5);
  assert.equal(match.players.find(p=>p.slot===3).team,'B');
  send(display,'teams',false);
  await flush(display);
  const disconnect = roster(display,r=>r.seats.length===1);
  a.disconnect();
  const ongoing = await disconnect;
  assert.equal(ongoing.teams,true);
  assert.equal(ongoing.difficulty,'hard');
  assert.equal(ongoing.teamBySlot[3],'B');
  await joinPhone(1);
  const restored = next(display,'arena:state');
  assert.equal((await restored).players.find(p=>p.slot===3).team,'B');
  const reset = roster(c,r=>r.phase==='lobby');
  send(display,'lobby');
  const rematch = await reset;
  assert.deepEqual(rematch.ready,[]);
  assert.equal(rematch.difficulty,'hard');
  const solo = roster(c,r=>!r.teams);
  send(display,'teams',false);
  assert.deepEqual((await solo).teamBySlot,{});
});
