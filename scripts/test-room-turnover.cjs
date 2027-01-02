// Verify that an idle display can reopen its previous code as a clean room.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {io:connect} = require('socket.io-client');
const {once} = require('node:events');
const ttl = process.env.CHECK_REAL_ROOM_TTL ? 600000 : 350;
process.env.ROOM_TTL_MS = String(ttl);
process.env.ROOM_PLAY_LIMIT_MS = '0';
process.env.ROOM_HARD_LIMIT_MS = '0';
const {httpServer,io,rooms} = require('../server');

test('an idle QR can reopen without mixing the previous and current audience', {timeout:ttl+12000}, async t=>{
  await new Promise(resolve=>httpServer.listen(0,'127.0.0.1',resolve));
  const url = 'http://127.0.0.1:'+httpServer.address().port;
  const clients = [];
  function join(data) {
    const socket = connect(url,{transports:['websocket'],forceNew:true,reconnection:false});
    clients.push(socket);
    socket.emit('join',data);
    return socket;
  }
  t.after(async()=>{
    for (const s of clients) s.close();
    await new Promise(resolve=>io.close(resolve));
    for (const room of rooms.values()) {
      for (const e of room.slots.values()) clearTimeout(e.timer);
      clearTimeout(room.cleanup);
    }
    rooms.clear();
  });
  const first = join({role:'display',game:'rhythm'});
  const [{code}] = await once(first,'room');
  const previous = join({role:'controller',room:code,token:'previous-participant'});
  const [initial] = await once(previous,'assigned');
  const closed = once(previous,'room_closed');
  const start = Date.now();
  first.close();
  await closed;
  assert.ok(Date.now()-start >= ttl-15);
  assert.equal(rooms.has(code),false);
  assert.equal(previous.connected,true);
  const memberships = io.sockets.sockets.get(previous.id).rooms;
  assert.deepEqual([...memberships],[previous.id]);
  const reopened = join({role:'display',game:'rhythm',room:code});
  const [fresh] = await once(reopened,'room');
  assert.equal(fresh.code,code);
  assert.equal(fresh.fresh,true);
  const current = join({role:'controller',room:code,token:'current-participant'});
  const [seat] = await once(current,'assigned');
  assert.equal(seat.slot,initial.slot);
  const results=[];
  previous.on('cue',d=>results.push(d));
  const notify = (slot,n)=>reopened.emit('d2c',{event:'cue',...slot,data:{n}});
  const firstCue = once(current,'cue');
  notify({slot:seat.slot},1);
  assert.equal((await firstCue)[0].n,1);
  const broadcast = once(current,'cue');
  notify({},2);
  assert.equal((await broadcast)[0].n,2);
  await previous.timeout(2000).emitWithAck('ping_rtt',1);
  assert.deepEqual(results,[]);
});
