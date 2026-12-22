// Team simulation. Home is the origin. Positive x points at third, positive z at centre field.
export const BASES = [[0,0],[-19.4,19.4],[0,38.8],[19.4,19.4],[0,0]];
export const TEAM = [{name:'블루',color:'#57bbff'}, {name:'레드',color:'#ff6961'}];
const DEFENCE = [[-19,27,'1루 내야'], [19,27,'3루 내야'], [-29,69,'우익수'], [29,69,'좌익수']];
const clamp = (x,min,max) => Math.max(min,Math.min(max,x));
const distance = (p,x,z) => Math.hypot(p.x-x,p.z-z);
export function teamRoster(slots) {
  const sides = [[],[]];
  for (let i=0;i<10;i++) sides[i%2].push(slots[i] ?? 111+i);
  return sides;
}
export function newTeam(slots,innings=2) {
  const teams = teamRoster(slots);
  const d = {
    team:true,teams,order:teams.flat(),innings,hi:0,n:0,batIndex:[0,0],pitchIndex:[0,0],
    schedule:Array.from({length:innings*2},(_,i)=>({inning:Math.floor(i/2),side:i%2})),
    line:teams.map(()=>Array(innings).fill(null)), totals:teams.map(()=>({r:0,h:0,hr:0,so:0})),
    stats:Object.fromEntries(teams.flat().map(s=>[s,{r:0,h:0,hr:0,so:0,k:0,bb:0}])),
    b:0,s:0,o:0,pa:0,bases:[0,0,0],track:[]
  };
  assign(d);
  return d;
}
export function assign(d) {
  const h=d.schedule[d.hi];
  if (!h) return false;
  const a=h.side,q=1-a,def=d.teams[q],pi=d.pitchIndex[q]%5;
  h.bat=d.teams[a][d.batIndex[a]%5];
  h.pit=def[pi];
  // A five-player batting order can come back to a runner still on third
  // after two outs. The last available teammate takes that base.
  const stillRunning=d.bases.indexOf(h.bat);
  if(stillRunning!==-1){
    for(let i=1;i<5;i++) {
      const sub=d.teams[a][(d.batIndex[a]+5-i)%5];
      if(!d.bases.includes(sub)){ d.bases[stillRunning]=sub; break; }
    }
  }
  d.line[a][h.inning]??=0;
  d.field=DEFENCE.map(([x,z,label],i)=>({x,z,label,slot:def[(pi+i+1)%5],running:false}));
  d.bunt=false; d.steal=0; d.play=null;
  return true;
}
export function teamNextHalf(d) {
  d.hi++; d.b=d.s=d.o=d.pa=0;
  d.bases=[0,0,0]; d.track=[];
  return assign(d);
}
export function teamRoles(d) {
  const h=d.schedule[d.hi];
  const roles=Object.fromEntries(d.order.map(slot=>[slot,'wait']));
  if (!h) return roles;
  for (const p of d.field) roles[p.slot]='field';
  for (const slot of d.bases) if (slot) roles[slot]='runner';
  roles[h.pit]='pitch'; roles[h.bat]='bat';
  return roles;
}
export function stealFrom(d,slot) {
  const h=d.schedule[d.hi];
  for (let i=1;i>=0;i--) if (d.bases[i] && !d.bases[i+1] && (d.bases[i]===slot || h.bat===slot)) return i+1;
  return 0;
}
export function teamPitch(d,ev) {
  const {bat,pit,side,inning}=d.schedule[d.hi], stats=d.stats[bat], club=d.totals[side];
  let tag=ev.kind,text=ev.text||'',runs=0,paEnd=false;
  const score=slot=>{ runs++;d.stats[slot].r++; };
  if(tag==='ball') {
    text='볼';
    if(++d.b===4) {
      tag='walk'; text='볼넷'; stats.bb++; paEnd=true;
      let s=bat;
      for(let i=0;s&&i<3;i++) [s,d.bases[i]]=[d.bases[i],s];
      if(s) score(s);
    }
  } else if(tag==='foul' && !d.bunt) {
    text='파울'; d.s=Math.min(2,d.s+1);
  } else if(['strike','whiff','foul'].includes(tag)) {
    text=tag==='strike'?'스트라이크':tag==='foul'?'번트 파울':'헛스윙';
    if(++d.s===3) {
      d.o++; stats.k++; d.stats[pit].so++; d.totals[1-side].so++;
      paEnd=true; tag='k'; text=d.bunt?'번트 삼진':'삼진';
    }
  } else if(tag==='out') {
    d.o++; paEnd=true;
  } else if(tag==='hit') {
    paEnd=true;
    const next=[0,0,0], n=ev.bases;
    if (ev.outSlot) { d.o++; tag='out'; }
    else { stats.h++;club.h++; if(n===4) {stats.hr++;club.hr++;} }
    for(const [index,slot] of [bat,...d.bases].entries()) {
      if(!slot||slot===ev.outSlot)continue;
      if(index+n>=4) { if(d.o<3) score(slot); }
      else next[index+n-1]=slot;
    }
    d.bases=next;
  }
  if(d.steal && d.o<3 && ['strike','whiff','ball','k'].includes(tag)){
    const i=d.steal-1;
    if(d.bases[i]&&!d.bases[i+1]){
      if(ev.stealOut){ d.o++; text+=' · 도루 아웃'; }
      else { d.bases[i+1]=d.bases[i]; text+=' · 도루 성공'; }
      d.bases[i]=0;
    }
  }
  d.steal=0;d.bunt=false;
  d.line[side][inning]+=runs; club.r+=runs;
  if(paEnd) {
    d.b=d.s=0; d.pa++; d.batIndex[side]++; d.pitchIndex[1-side]++;
  }
  return {tag,text,paEnd,runs,halfEnd:d.o>=3};
}

export function beginPlay(d,hit) {
  const {bat}=d.schedule[d.hi];
  const [x,,z]=hit.path.at(-1);
  const n=hit.homer?4:hit.dist>108?3:hit.dist>77?2:1;
  const roll=hit.homer?0:Math.min(15,Math.max(0,hit.fence-hit.dist-2),hit.bunt?7:hit.ev*.105);
  const p=d.play={
    x,z,roll,n,ball:hit.path[0],holder:0,age:0,flight:(hit.path.length-1)/120,
    routes:[bat,...d.bases].map((slot,i)=>({slot,from:i,to:Math.min(4,i+n)})).filter(r=>r.slot),
    passed:null, queued:{},direction:[Math.sin(hit.spray*Math.PI/180),Math.cos(hit.spray*Math.PI/180)]
  };
  return p;
}
export function runnerCoords(route,ticks) {
  const u=Math.min(route.to-.0001,route.from+Math.max(0,ticks));
  const i=Math.floor(u),v=u-i,[x,z]=BASES[i],[nx,nz]=BASES[i+1];
  return {slot:route.slot,x:x+(nx-x)*v,z:z+(nz-z)*v,yaw:Math.atan2(nx-x,nz-z),running:route.from+ticks<route.to};
}
// A single lead runner can be challenged. Targets beyond home cannot be selected.
export function queuePass(d,slot,base){
  const p=d.play;
  if(!p || p.passed || !d.field.some(f=>f.slot===slot) || ![1,2,3,4].includes(base))return false;
  p.queued[slot]=base;
  return true;
}
export function moveField(d,dt,now) {
  const p=d.play;
  const [gx,gz]=p && !p.passed ? [p.x,p.z] : [0,0];
  const nearest=p && d.field.reduce((a,b)=>distance(a,gx,gz)<distance(b,gx,gz)?a:b);
  for(const f of d.field) {
    let ux=0,uz=0;
    const manual=f.input && now-f.input.at<330;
    if(manual){ux=f.input.x;uz=f.input.z;}
    const range=distance(f,gx,gz);
    if(p && f===nearest && !p.holder && !p.passed && range>.15 && p.age>.14) {
      const assist=manual?(range<6?.92:.38):1;
      ux=ux*(1-assist)+(gx-f.x)/range*assist;
      uz=uz*(1-assist)+(gz-f.z)/range*assist;
    }
    if(p?.holder===f.slot)ux=uz=0;
    f.running=Math.hypot(ux,uz)>.1;
    if(!f.running)continue;
    const step=8.6*dt/Math.max(1,Math.hypot(ux,uz));
    f.z=clamp(f.z+uz*step,1,108);
    const edge=Math.min(f.z+6,Math.sqrt(112**2-f.z**2));
    f.x=clamp(f.x+ux*step,-edge,edge);
    f.yaw=Math.atan2(ux,uz);
  }
}
export function fieldStep(d,hit,age,human) {
  const p=d.play;
  p.age=age;
  const hitText=['','안타','2루타','3루타','홈런'][p.n];
  const safe={kind:'hit',bases:p.n,text:hitText};
  if(hit.homer){
    p.ball=hit.path[Math.min(hit.path.length-1,Math.floor(age*120))];
    return age>=p.flight?safe:null;
  }
  if(p.passed){
    const pass=p.passed,u=clamp((age-pass.at)/pass.time,0,1);
    p.ball=[pass.x+(pass.end[0]-pass.x)*u,1.25+4*u*(1-u)*pass.time,pass.z+(pass.end[1]-pass.z)*u];
    if(u<1)return null;
    const runner=p.routes.filter(r=>r.to===pass.base).at(0);
    if(runner&&pass.at+pass.time<(runner.to-runner.from)*3.65){
      return {kind:'hit',bases:p.n,outSlot:runner.slot,text:(pass.base===4?'홈':pass.base+'루')+' 송구 아웃'};
    }
    return {...safe,text:hitText+' · 세이프'};
  }
  if(p.holder){
    const f=d.field.find(f=>f.slot===p.holder);
    const picked=p.queued[p.holder];
    if(age-p.heldSince>(picked ? .12 : human(f.slot) ? 1.12 : .26)){
      const base=picked||Math.min(4,p.n);
      const end=BASES[base];
      p.passed={at:age,time:.14+distance(f,...end)/34,x:f.x,z:f.z,end,base};
      p.holder=0;
    }
    return null;
  }
  const t=clamp((age-p.flight)/1.45,0,1);
  if(age>=p.flight) {
    const [x,,z]=hit.path.at(-1);
    const r=p.roll*(2*t-t*t);
    p.x=x+r*p.direction[0]; p.z=z+r*p.direction[1];
    p.ball=[p.x,.095+Math.abs(Math.sin(t*10))*(1-t)*.84,p.z];
  } else p.ball=hit.path[Math.floor(age*120)];
  if(p.ball[1]<2.4 && age>.12 && (age>=p.flight || p.ball[1]<=hit.path[Math.max(0,Math.floor(age*120)-1)][1])){
    const near=d.field.find(f=>distance(f,p.ball[0],p.ball[2])<2.65);
    if(near){
      p.holder=near.slot; p.heldSince=age;
      p.ball=[near.x,1.2,near.z];
      if(age<p.flight && hit.la>=9) return {kind:'out',text:'뜬공 아웃'};
    }
  }
  return age>Math.max(p.flight+.9,5.4)?safe:null;
}

// 경기 중에 들어온 폰: 사람이 더 적은 팀의 AI 한 명을 넘겨받습니다. 점수·이닝·볼카운트는 그대로입니다.
// 지금 타석·마운드에 선 AI 는 가능하면 건드리지 않습니다.
export function teamJoin(d,slot) {
  if(d.order.includes(slot))return false;
  const humans=d.teams.map(team=>team.filter(s=>s<=100).length);
  const h=d.schedule[d.hi];
  for(const side of [0,1].sort((a,b)=>humans[a]-humans[b])) {
    const ai=d.teams[side].filter(s=>s>100);
    if(!ai.length)continue;
    const out=ai.find(s=>s!==h?.bat&&s!==h?.pit)??ai[0];
    const swap=s=>s===out?slot:s;
    d.teams[side]=d.teams[side].map(swap);
    d.order=d.order.map(swap);
    d.bases=d.bases.map(swap);
    for(const half of d.schedule) {
      if(half.bat===out)half.bat=slot;
      if(half.pit===out)half.pit=slot;
    }
    for(const f of d.field)f.slot=swap(f.slot);
    delete d.stats[out];
    d.stats[slot]={r:0,h:0,hr:0,so:0,k:0,bb:0};
    return true;
  }
  return false;
}
