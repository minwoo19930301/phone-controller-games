import test from 'node:test';
import assert from 'node:assert/strict';
import {createMatch,seatPlayers,passTarget,pointsAt,HOOP,CLOCK,DT} from '../public/basketball/sim.mjs';

const ten=Array.from({length:10},(_,i)=>i+1);
function run(match,seconds,inputs={}) {
  const events=[];
  for(let n=0;n<Math.round(seconds/DT);n++)events.push(...match.step(inputs));
  return events;
}
function live(seed=1) {
  const m=createMatch({seed});
  m.roster(ten,new Set(ten));run(m,3);
  return m;
}

test('Ten seats stay balanced, full teams reject an eleventh player or switch',()=>{
  const seats=seatPlayers(Array(10).fill(0),ten);
  assert.deepEqual(seats,[1,3,5,7,9,2,4,6,8,10]);
  assert.deepEqual(seatPlayers(seats,[...ten,11],{slot:1,team:'B'}),seats);
  const next=seatPlayers(seats,ten.slice(0,9),{slot:1,team:'B'});
  assert.equal(next[9],1);
  assert.equal(next[0],0);
});

test('Vacant seats and dropped phones have AI until reconnection, with possession preserved',()=>{
  const m=createMatch(),seats=[0,0,0,0,0,1,0,0,0,0];
  m.roster(seats,new Set([1]));
  assert.equal(m.state.ball.owner,5);
  run(m,3);
  const p=m.state.players[5];p.pts=9;
  m.roster(seats,new Set());
  assert.ok(m.state.players.every(q=>q.cpu));
  m.roster(seats,new Set([1]));
  assert.ok(!p.cpu&&p.pts===9&&m.state.ball.owner===5);
});

test('Aimed passes lead a teammate, neutral passes find an open teammate, off-ball actions cannot shoot',()=>{
  const m=live(),s=m.state,p=s.players[0];
  const right=passTarget(s.players,p,.7,1);
  assert.equal(right.team,0);assert.ok(right.z>0);
  assert.notEqual(passTarget(s.players,p,0,0),p);
  m.action(2,'shoot');assert.equal(s.ball.flight,null);
  m.action(0,'pass',{x:.7,y:-1});
  assert.equal(s.ball.flight.to,right.id);
  run(m,.9,{[right.slot]:{x:.5,y:.35}});
  assert.equal(s.ball.owner,right.id);
  assert.equal(s.team,0);
});

test('A human can call for the pass from an AI teammate',()=>{
  const m=live(),s=m.state;
  m.roster([0,1,0,0,0,0,0,0,0,0],new Set([1]));
  m.action(1,'pass');
  assert.equal(s.ball.flight.to,1);
  run(m,.8);assert.equal(s.ball.owner,1);
});

test('Shot arc and corners are mirrored. A made basket restarts with the other team',()=>{
  for(const team of [0,1]) {
    const hoop=team?-HOOP:HOOP;
    assert.equal(pointsAt({team,x:hoop,z:6.65}),3);
    assert.equal(pointsAt({team,x:hoop,z:6.5}),2);
    const sign=team?-1:1;
    assert.equal(pointsAt({team,x:hoop-6.76*sign,z:0}),3);
    assert.equal(pointsAt({team,x:hoop-6.73*sign,z:0}),2);
  }
  for(const pts of [2,3]) {
    const m=live(),s=m.state;
    s.players[0].x=HOOP-(pts===3?7:4);
    m.action(0,'shoot',{power:.64});
    assert.equal(s.ball.flight.pts,pts);
    assert.ok(s.ball.flight.good);
    run(m,.55);assert.ok(s.ball.y>3.05);
    run(m,.7);assert.equal(s.score[0],pts);
    assert.equal(s.phase,'break');
    run(m,2);assert.equal(s.team,1);assert.ok(s.ball.owner>=5);
    assert.ok(s.possession>23);
  }
});

test('Blocking a live shot and stealing the dribble both change possession and start a cooldown',()=>{
  for(const shot of [false,true]){
    const m=live(),s=m.state;
    run(m,.5);
    const back=s.players[5];back.x=s.players[0].x+1.15;back.z=0;
    if(shot)m.action(0,'shoot');
    m.action(5,'defend');run(m,.16);
    assert.equal(s.team,1);assert.ok(back.cd>0);
    assert.equal(shot?back.blocks:back.steals,1);
    assert.deepEqual(s.score,[0,0]);
  }
});

test('Boost drains stamina and recovers. Court lines, shot clock and final whistle stop play',()=>{
  const m=live(),s=m.state;
  run(m,1,{1:{x:-1,y:1,s:true}});
  assert.ok(s.players[0].stamina<.72);
  assert.ok(s.players[0].x>=-14);
  run(m,2.5);
  assert.equal(s.players[0].stamina,1);
  s.possession=.05;run(m,.1);
  assert.equal(s.note,'clock');assert.equal(s.possession,CLOCK);
  run(m,1.4);assert.equal(s.team,1);
  s.time=.05;run(m,.1);assert.equal(s.phase,'over');
  const end=m.state.score.slice();m.action(s.ball.owner,'shoot');run(m,3);
  assert.deepEqual(m.state.score,end);
});

test('A shot released before the horn still counts',()=>{
  const m=live(),s=m.state;
  s.players[0].x=10;
  s.time=.01;s.possession=.01;
  m.action(0,'shoot',{power:.48});run(m,1.1);
  assert.equal(s.phase,'over');assert.equal(s.score[0],2);
});

test('Full 5v5 bot matches finish, score, rebound and stay in bounds for every difficulty',()=>{
  for(const difficulty of ['easy','normal','hard']){
    const m=createMatch({seed:3,seconds:120,difficulty}),s=m.state;
    const seen=new Set();
    for(let i=0;i<15000 && s.phase!=='over';i++) {
      for(const e of m.step())seen.add(e.type);
      for(const p of s.players)assert.ok(Math.abs(p.x)<=14&&Math.abs(p.z)<=7.5);
      assert.ok(Number.isFinite(s.ball.y));
    }
    assert.equal(s.phase,'over');
    assert.ok(s.score.every(n=>n>0));
    for(const kind of ['pass','shot','score','rebound','end'])assert.ok(seen.has(kind));
    for(const team of [0,1])assert.equal(s.score[team],s.players.filter(p=>p.team===team).reduce((n,p)=>n+p.pts,0));
  }
});
