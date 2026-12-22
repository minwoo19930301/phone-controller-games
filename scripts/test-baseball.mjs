import {test} from 'node:test';
import assert from 'node:assert/strict';
import {teamJoin,BASES,teamRoster,newTeam,teamRoles,teamNextHalf,assign,teamPitch,stealFrom,beginPlay,moveField,queuePass,fieldStep,runnerCoords} from '../public/baseball/team.mjs';
import fs from 'node:fs';
// duel.js 는 node 에서 CommonJS 로 읽혀, 글자로 읽어 data: 주소로 불러옵니다.
const {newDuel,duelJoin}=await import('data:text/javascript;base64,'+fs.readFileSync(new URL('../public/baseball/duel.js',import.meta.url)).toString('base64'));

const ten=Array.from({length:10},(_,i)=>i+1);
test('1~10개 폰을 차례대로 두 팀에 배치하고 빈 자리만 AI로 채운다',()=>{
  for(let n=1;n<=10;n++){
    const sides=teamRoster(ten.slice(0,n));
    assert.deepEqual(sides.map(s=>s.length),[5,5]);
    assert.equal(new Set(sides.flat()).size,10);
    assert.deepEqual(sides.flat().filter(id=>id<=10).sort((a,b)=>a-b),ten.slice(0,n));
  }
  assert.deepEqual(teamRoster(ten),[[1,3,5,7,9],[2,4,6,8,10]]);
});

test('타석마다 타자·투수 순환, 3아웃마다 공수 교대, 2회 말에 경기 종료',()=>{
  const d=newTeam(ten);
  for(let half=0;half<4;half++){
    assert.equal(d.hi,half);
    assert.equal(d.schedule[half].side,half%2);
    assert.equal(d.o,0);
    assert.deepEqual(d.bases,[0,0,0]);
    for(let i=0;i<3;i++){
      const roles=teamRoles(d),h=d.schedule[half];
      assert.equal(roles[h.bat],'bat');
      assert.equal(roles[h.pit],'pitch');
      assert.equal(Object.values(roles).filter(r=>r==='field').length,4);
      const old=h.bat,pit=h.pit;
      assert.equal(teamPitch(d,{kind:'out'}).halfEnd,i===2);
      assign(d);
      assert.notEqual(h.bat,old);
      assert.notEqual(h.pit,pit);
    }
    assert.equal(teamNextHalf(d),half<3);
  }
  assert.deepEqual(d.line,[[0,0],[0,0]]);
});

test('볼넷은 밀리는 주자만 보내고 만루 홈런은 네 명의 득점을 올린다',()=>{
  const d=newTeam(ten);
  for(let i=0;i<3;i++){
    for(let b=0;b<4;b++)teamPitch(d,{kind:'ball'});
    assign(d);
  }
  assert.deepEqual(d.bases,[5,3,1]);
  assert.equal(teamPitch(d,{kind:'hit',bases:4}).runs,4);
  assert.equal(d.totals[0].r,4);
  assert.equal(d.totals[0].hr,1);
  assert.deepEqual(d.bases,[0,0,0]);
  assert.equal(d.line[0][0],4);
  for(const s of [1,3,5,7])assert.equal(d.stats[s].r,1);
});

test('도루는 빈 베이스로만 가능하며 타자 또는 해당 주자가 선택한다',()=>{
  const d=newTeam(ten);d.bases=[3,5,0];
  assert.equal(stealFrom(d,3),0);
  assert.equal(stealFrom(d,2),0);
  assert.equal(stealFrom(d,1),2);
  d.steal=stealFrom(d,5);
  teamPitch(d,{kind:'strike'});
  assert.deepEqual(d.bases,[3,0,5]);
  d.o=2;d.steal=stealFrom(d,3);
  assert.ok(teamPitch(d,{kind:'ball',stealOut:true}).halfEnd);
  assert.deepEqual(d.bases,[0,0,5]);
});

test('투 스트라이크 일반 파울은 유지되고 번트 파울은 삼진',()=>{
  const d=newTeam(ten);d.s=2;
  assert.equal(teamPitch(d,{kind:'foul'}).paEnd,false);
  d.bunt=true;
  assert.equal(teamPitch(d,{kind:'foul'}).tag,'k');
  assert.deepEqual([d.s,d.b,d.o],[0,0,1]);
  assert.equal(d.totals[1].so,1);
});

test('야수 이동은 입력이 끊기면 멈추며, 자동 포구 이후 1루 송구로 아웃',()=>{
  const d=newTeam(ten),f=d.field[0];
  f.input={at:1,x:1,z:0};
  moveField(d,.1,2);
  const x=f.x;
  assert.ok(x>-19);
  moveField(d,.1,520);
  assert.equal(f.x,x);
  const hit={path:[[0,.8,0],[-18,.1,27]],fence:110,dist:33,ev:100,la:3,spray:0};
  const p=beginPlay(d,hit);
  assert.equal(queuePass(d,1,1),false);
  assert.equal(queuePass(d,4,7),false);
  assert.ok(queuePass(d,4,1));
  fieldStep(d,hit,.18,()=>true);
  assert.equal(p.holder,4);
  fieldStep(d,hit,.35,()=>true);
  assert.equal(p.passed.base,1);
  const event=fieldStep(d,hit,1.5,()=>true);
  assert.equal(event.outSlot,1);
  teamPitch(d,event);
  assert.deepEqual(d.bases,[0,0,0]);
  assert.equal(d.o,1);
});

test('뜬공은 실제 글러브 근처에서만 아웃되고 주자는 원래 베이스에 남는다',()=>{
  const d=newTeam(ten);
  d.bases=[3,0,0];
  const path=Array.from({length:121},(_,k)=>[-19,5-k/25,27]);
  const hit={path,fence:110,dist:33,ev:90,la:26,spray:0};
  beginPlay(d,hit);
  const out=fieldStep(d,hit,.84,()=>false);
  assert.equal(out.kind,'out');
  teamPitch(d,out);
  assert.deepEqual(d.bases,[3,0,0]);
  assert.equal(d.o,1);
});

test('세 번째 아웃이 송구로 확정되면 앞선 주자 득점이 무효다',()=>{
  const d=newTeam(ten);
  d.bases=[3,5,7];d.o=2;
  const r=teamPitch(d,{kind:'hit',bases:1,outSlot:1});
  assert.equal(r.runs,0);
  assert.equal(r.halfEnd,true);
  assert.equal(d.totals[0].h,0);
});

test('홈런 비행 중 실시간 공 위치, 1루와 2루를 지나는 주루 경로',()=>{
  const d=newTeam(ten);
  const path=Array.from({length:121},(_,i)=>[0,2,i]);
  const hit={path,fence:110,dist:120,ev:180,la:28,spray:0,homer:true};
  const p=beginPlay(d,hit);
  assert.equal(fieldStep(d,hit,.5,()=>false),null);
  assert.deepEqual(p.ball,[0,2,60]);
  for(let i=1;i<4;i++) {
    const runner=runnerCoords(p.routes[0],i);
    assert.deepEqual([runner.x,runner.z],BASES[i]);
  }
  assert.equal(fieldStep(d,hit,1,()=>false).bases,4);
});

test('타순이 한 바퀴 돌면 베이스에 남은 다음 타자에게 대주자가 붙는다',()=>{
  const d=newTeam(ten);
  for(const kind of ['hit','out','out','hit','hit']){
    teamPitch(d,{kind,bases:1});assign(d);
  }
  assert.equal(d.schedule[0].bat,1);
  assert.ok(!d.bases.includes(1));
  assert.equal(new Set(d.bases).size,3);
  assert.equal(Object.values(teamRoles(d)).filter(r=>r==='runner').length,3);
});

test('팀 야구 중도 합류: 사람이 적은 팀의 AI 를 넘겨받고 점수·카운트는 그대로',()=>{
  const d=newTeam([1]);
  d.totals[0].r=2;d.o=1;d.s=2;
  const h=d.schedule[0],bat=h.bat,pit=h.pit;
  assert.equal(teamJoin(d,2),true);
  assert.equal(teamJoin(d,2),false);
  assert.ok(d.teams[1].includes(2));
  assert.equal(d.order.length,10);
  assert.equal(new Set(d.order).size,10);
  assert.equal(h.bat,bat);
  assert.notEqual(pit,2);
  assert.equal(d.totals[0].r,2);
  assert.deepEqual([d.o,d.s],[1,2]);
  assert.equal(teamRoles(d)[2]!==undefined,true);
  for(let s=3;s<=10;s++)assert.equal(teamJoin(d,s),true);
  assert.deepEqual(d.teams.map(t=>t.filter(s=>s<=10).length),[5,5]);
});

test('투타 대결 중도 합류: 남은 이닝 타순에 붙고 지난 타석과 점수는 그대로',()=>{
  const d=newDuel([1,2]);
  d.stats[1].r=3;
  const done=JSON.stringify(d.schedule.slice(0,1));
  assert.equal(duelJoin(d,3),true);
  assert.equal(duelJoin(d,3),false);
  assert.equal(JSON.stringify(d.schedule.slice(0,1)),done);
  assert.equal(d.stats[1].r,3);
  assert.deepEqual(d.schedule.filter(h=>h.bat===3).map(h=>h.inning),[0,1]);
  assert.equal(d.schedule.length,6);
  assert.ok(d.schedule.every(h=>h.bat!==h.pit));
});
