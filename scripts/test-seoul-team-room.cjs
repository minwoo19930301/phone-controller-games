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
  assert.equal(defaults.bots,true);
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
  assert.equal(match.players.length,14);
  for (const team of ['A','B']) assert.equal(match.players.filter(p=>p.team===team).length,7);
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
  // 2P was absent at the start. Returning to its reserved seat still requires
  // choosing a character, whereas an active human above reconnected directly.
  const guest=open(), payload={role:'controller',room:code,token:'team-room-test-2'};
  const leaks=[];
  for(const event of ['arena:map','arena:state'])guest.on(event,()=>leaks.push(event));
  const queued=roster(guest,r=>r.waiting.includes(2));
  guest.emit('join',payload);
  const queue=await queued;
  assert.equal(queue.joinHP,5);
  assert.equal(queue.joinableCount,11);
  send(guest,'ready',true); // Not loaded yet.
  const selecting=roster(guest,r=>r.loaded.includes(2));
  send(guest,'loaded');
  assert.deepEqual((await selecting).waiting,[2]);
  const choice=next(guest,'arena:avatar',n=>n===0);
  guest.emit('arena',{type:'avatar',avatar:0});
  await choice;
  const stillBot=await next(display,'arena:state');
  assert.equal(stillBot.players[1].bot,true);
  assert.deepEqual(leaks,[]);
  const entered=next(guest,'arena:state'), map=next(guest,'arena:map');
  const confirmedGuest=roster(guest,r=>!r.waiting.length);
  send(guest,'ready',true);
  const [joinedFrame,joinedMap]=await Promise.all([entered,map,confirmedGuest]);
  assert.deepEqual(leaks.slice(0,2),['arena:map','arena:state']);
  assert.ok(joinedMap.cover.length&&joinedMap.loot.length);
  assert.equal(joinedFrame.players.length,14);
  assert.equal(joinedFrame.round,match.round);
  assert.ok(!joinedFrame.players[1].bot&&joinedFrame.players[1].protected>0);
  assert.equal(joinedFrame.players[1].team,stillBot.players[1].team);
  assert.equal(joinedFrame.players[1].avatar,joinedFrame.players[0].avatar);
  const returning=open(), resumed=next(returning,'arena:state');
  const regular=roster(returning,r=>!r.waiting.length);
  returning.emit('join',payload);
  await regular;
  assert.deepEqual((await resumed).players[1],joinedFrame.players[1]);
  const reset = roster(c,r=>r.phase==='lobby');
  send(display,'lobby');
  const rematch = await reset;
  assert.deepEqual(rematch.ready,[]);
  assert.equal(rematch.difficulty,'hard');
  const solo = roster(c,r=>!r.teams);
  send(display,'teams',false);
  assert.deepEqual((await solo).teamBySlot,{});

  // A keyboard player owns slot 1. Late phones use the remaining slots and
  // can play alongside the host even when the lobby disabled the bots.
  const host=open(), newRoom=next(host,'room');
  host.emit('join',{role:'display',game:'seoul'});
  const other=await newRoom;
  const off=roster(host,r=>!r.bots);
  send(host,'loaded');send(host,'bots',false);
  await off;
  const hostStarts=next(host,'arena:state');
  send(host,'start');
  const single=await hostStarts;
  assert.ok(single.keyboard&&single.players.length===1);
  const phone=open(), assigned=next(phone,'assigned');
  const pending=roster(phone,r=>r.waiting.includes(2));
  phone.emit('join',{role:'controller',room:other.code,token:'keyboard-guest-test'});
  assert.equal((await assigned).slot,2);
  assert.equal((await pending).joinableCount,12);
  const active=next(phone,'arena:state');
  send(phone,'loaded');send(phone,'ready',true);
  const two=await active;
  assert.ok(two.keyboard&&two.players.length===2);
  assert.deepEqual(two.players[0],single.players[0]);
  await next(phone,'arena:state',s=>s.wait===0);
  const look=next(host,'arena:state',s=>s.players[0].pitch===.27&&s.players[1].pitch===-.36);
  host.emit('arena',{type:'move',pitch:.27});
  phone.emit('arena',{type:'move',pitch:-.36,slot:1});
  await look;
});
