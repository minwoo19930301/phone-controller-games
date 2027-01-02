// Run on loopback only, independently of the development server.
// node scripts/check-party-sessions.mjs [seconds] [game,game,...]
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { io as connect } from 'socket.io-client';

const events = { rhythm:'step', orchestra:'play', smoke:'inhale', fishing:'cast',
  spot:'mark', burger:'kitchen', lasertag:'fire', gun:'shoot', triathlon:'tap' };
const seconds = Number(process.argv[2] ?? 90);
const games = process.argv[3]?.split(',') ?? Object.keys(events);
assert.ok(Number.isFinite(seconds) && seconds > 0, 'Enter a positive duration in seconds');
assert.ok(games.every(id=>Object.hasOwn(events,id)));
process.env.ROOM_PLAY_LIMIT_MS = '0';
process.env.ROOM_HARD_LIMIT_MS = '0';
const { httpServer, io, rooms } = (await import('../server.js')).default;
const sockets = new Set();
const start = Date.now();
let sent=0, delivered=0, reconnects=0, maxLatency=0;
let reportAt=0;
const checkTime = () => Math.round((Date.now()-start)/1000);

function attach(url){
  const socket = connect(url,{transports:['websocket'],autoConnect:false,forceNew:true,reconnection:false});
  sockets.add(socket);
  socket.on('disconnect',()=>sockets.delete(socket));
  return socket;
}

function sendThenReceive(socket, event, data, reply){
  return new Promise((resolve,reject)=>{
    const timeout=setTimeout(()=>reject(new Error('No '+reply+' for '+event)),6000);
    socket.once(reply,d=>{clearTimeout(timeout);resolve(d)});
    socket.emit(event,data);
    if(!socket.connected)socket.connect();
  });
}

async function setup(url,game) {
  const host=attach(url);
  const {code,max}=await sendThenReceive(host,'join',{role:'display',game},'room');
  const squad={game,code,host,players:[],max,expected:new Map()};
  const event=events[game];
  host.on(event, data=>{
    const {slot,seq}=data;
    assert.equal(squad.expected.get(slot)?.seq,seq,game+' wrong input seat or order');
    host.emit('d2c',{slot,event:'cue',data:{seq,slot,game}});
  });
  squad.enter=async (slot,replace=false)=>{
    const token=game+'-party-session-'+slot;
    const p=attach(url);
    const assignment=await sendThenReceive(p,'join',{role:'controller',token,room:code},'assigned');
    assert.equal(assignment.slot,slot,game+' lost seat');
    assert.equal(assignment.rejoined,replace);
    p.on('cue',cue=>{
      assert.equal(cue.game,game);
      assert.equal(cue.slot,slot,game+' cue delivered to wrong phone');
      const pending=squad.expected.get(slot);
      assert.equal(pending?.seq,cue.seq,game+' duplicate cue');
      squad.expected.delete(slot);
      maxLatency=Math.max(maxLatency,Date.now()-pending.at);
      delivered++;
    });
    squad.players[slot-1]=p;
  };
  for(let i=1;i<=max;i++)await squad.enter(i);
  const extra=attach(url);
  assert.equal((await sendThenReceive(extra,'join',{role:'controller',room:code,token:'one-more-'+game},'room_full')).max,max);
  extra.close();
  host.emit('d2c',{event:'game_state',data:{phase:game==='fishing'||game==='smoke'?'open':'playing'}});
  return squad;
}

async function drain(squads){
  const until=Date.now()+5500;
  while(squads.some(s=>s.expected.size) && Date.now()<until)await sleep(10);
  for(const s of squads)assert.equal(s.expected.size,0,s.game+' missing cue');
}

async function run() {
  await new Promise(resolve=>httpServer.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+httpServer.address().port;
  const squads=await Promise.all(games.map(game=>setup(url,game)));
  console.log('Connected',squads.map(s=>s.game+' '+s.max).join(', '));
  const cycle=Math.min(60000,Math.max(1000,seconds*1000/(2*games.length)));
  let replaceAt=Date.now()+cycle;
  do {
    const at=Date.now();
    if(at>=replaceAt){
      const s=squads[reconnects%squads.length];
      const index=(s.max-1+Math.floor(reconnects/squads.length))%s.max;
      const old=s.players[index];
      const liveSwap=reconnects%2===0;
      const retired=liveSwap?new Promise(resolve=>old.once('replaced',resolve)):null;
      if(!liveSwap){old.close();await sleep(200);}
      await s.enter(index+1,true);
      if(retired){
        let timer;
        try {
          await Promise.race([retired,new Promise((_,reject)=>{
            timer=setTimeout(()=>reject(new Error('device handoff timed out')),3000);
          })]);
        } finally {clearTimeout(timer);}
        old.emit('c2d',{event:events[s.game],data:{seq:-1}});
        await old.timeout(2500).emitWithAck('ping_rtt',Date.now());
        old.close();
      }
      reconnects++;
      replaceAt=Date.now()+cycle;
    }
    for(const s of squads){
      for(const [index,p] of s.players.entries()){
        const seq=++sent;
        s.expected.set(index+1,{seq,at:Date.now()});
        p.emit('c2d',{event:events[s.game],data:{seq,slot:0}});
      }
    }
    await drain(squads);
    assert.equal(delivered,sent);
    assert.equal(rooms.size,squads.length);
    if(Date.now()>=reportAt){
      console.log(JSON.stringify({at:new Date().toISOString(),seconds:checkTime(),sent,delivered,reconnects,maxLatency,heapMB:Math.round(process.memoryUsage().heapUsed/1048576)}));
      reportAt=Date.now()+60000;
    }
    await sleep(Math.max(0,at+1000-Date.now()));
  }while(Date.now()-start<seconds*1000);
  console.log('PASS',JSON.stringify({seconds:checkTime(),sent,delivered,reconnects,maxLatency}));
}
try { await run(); }
finally {
  for(const p of sockets)p.close();
  await new Promise(resolve=>io.close(resolve));
  for(const room of rooms.values()){
    for(const key of ['cleanup','limitTimer','warnTimer','hardTimer'])clearTimeout(room[key]);
    for(const entry of room.slots.values())clearTimeout(entry.timer);
  }
  rooms.clear();
}
