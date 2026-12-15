// World coordinates are metres. +X is screen right, +Z is down the screen.
export const HOOP = 12.425, RIM = 3.05, CLOCK = 24, DT = 1 / 60;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const dir = team => team ? -1 : 1;
export const basket = team => ({ x: dir(team) * HOOP, z: 0 });
export const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
export const pointsAt = p => Math.abs(p.z) > 6.6 || distance(p,basket(p.team)) > 6.75 ? 3 : 2;
const lanes = [0,-5,5,-2.7,2.7];

export function seatPlayers(previous, slots, move) {
  const seats = previous.map(n => slots.includes(n) ? n : 0);
  for (const slot of slots) {
    if (seats.includes(slot)) continue;
    const a = seats.indexOf(0), b = seats.indexOf(0,5);
    if (a < 0) break;
    const na = seats.slice(0,5).filter(Boolean).length, nb = seats.slice(5).filter(Boolean).length;
    seats[na <= nb || b < 0 ? a : b] = slot;
  }
  if (move && slots.includes(move.slot) && ['A','B'].includes(move.team)) {
    const start = move.team === 'A' ? 0 : 5, idx = seats.indexOf(move.slot);
    const to = seats.indexOf(0,start);
    if (idx >= 0 && Math.floor(idx/5) !== start/5 && to >= start && to < start+5) {
      seats[idx] = 0;
      seats[to] = move.slot;
    }
  }
  return seats;
}

export function passTarget(players,p,x,z) {
  const mag = Math.hypot(x,z);
  let best = null, score = -Infinity;
  for (const q of players) {
    if (q.team !== p.team || q === p) continue;
    const d = Math.max(0.01,distance(q,p));
    const align = mag > .15 ? ((q.x-p.x)*x + (q.z-p.z)*z)/(mag*d) : 0;
    const room = Math.min(3,...players.filter(r=>r.team!==p.team).map(r=>distance(q,r)));
    const w = 8*align + room*.4 - d*.32 + dir(p.team)*(q.x-p.x)*.13;
    if (w > score) { best = q; score = w; }
  }
  return best;
}

export function createMatch({seconds = 180, seed = 41, difficulty = 'normal'} = {}) {
  const random = () => ((seed = (Math.imul(seed,1664525) + 1013904223) >>> 0) / 4294967296);
  const aiSkill = ({easy:0,normal:1,hard:2})[difficulty] ?? 1;
  const players = Array.from({length:10},(_,id) => ({
    id, team:id<5?0:1, lane:id%5, slot:0, cpu:true,
    x:0,z:0,vx:0,vz:0,yaw:0, stamina:1, jump:0, guard:0, shoot:0, pass:0, cd:0, think:0,
    pts:0, assists:0, steals:0, blocks:0
  }));
  const ball = { x:0, y:1, z:0, owner:0, flight:null };
  const S = { players, ball, score:[0,0], team:0, time:seconds, elapsed:0, possession:CLOCK, phase:'ready',
    pause:2.8, plays:0, passes:0, held:0, note:'ready', lastPoints:0, lastShooter:null };
  let pending = [], assist = null;
  const event = (type, p, pts = 0) => pending.push({type,id:p?.id,team:p?.team,pts});
  const opponents = p => players.filter(q=>q.team!==p.team);
  const nearest = (group, point) => group.reduce((a,b) => distance(a,point) < distance(b,point) ? a : b);
  function give(p, reset) {
    if (reset || p.team !== S.team) {
      S.plays++;
      S.possession = CLOCK;
      S.passes = 0;
      assist = null;
    }
    ball.owner = p.id; ball.flight = null;
    S.team = p.team; S.held = 0;
    p.think = .38 + random()*.32;
  }
  function dribble(p) {
    const high = Math.abs(Math.sin(S.elapsed*6.15));
    ball.x = p.x + Math.sin(p.yaw)*.32 - Math.cos(p.yaw)*.43;
    ball.z = p.z + Math.cos(p.yaw)*.32 + Math.sin(p.yaw)*.43;
    ball.y = .175 + high*.84;
  }
  function setup(team) {
    const side = dir(team);
    const five = players.filter(p=>p.team===team);
    const active = five.filter(p=>!p.cpu);
    const inbound = active.length ? active[S.plays % active.length] : five[0];
    for (const p of players) {
      const i = p === inbound ? 0 : p.team === team && !p.lane ? inbound.lane : p.lane;
      p.x = side*(p.team===team?[-10.7,-6.8,-6.8,-2,-2][i]:[1.7,3.5,3.5,6,6][i]);
      p.z = lanes[i];
      p.yaw = dir(p.team)*Math.PI/2;
      p.vx=p.vz=p.jump=p.shoot=p.guard=p.cd=p.pass=0;
    }
    give(inbound,true);
    dribble(inbound);
  }
  setup(0);
  function roster(seats, connected) {
    for (const p of players) {
      p.slot = seats[p.id] || 0;
      p.cpu = !p.slot || !connected.has(p.slot);
    }
    if (S.phase === 'ready') {
      const human = players.find(p=>!p.cpu);
      S.plays=0;
      setup(human?.team || 0);
    }
  }
  function finish() {
    if (S.phase === 'over') return;
    S.time=0; S.phase='over'; S.note='end'; event('end');
  }
  function restart(note, team) {
    if (S.time <= 0) return finish();
    S.note=note; S.phase='break'; S.pause=note==='score'?1.75:1.1;
    S.team=team; S.possession=CLOCK;
    ball.owner=-1; ball.flight=null;
    for(const p of players) p.vx=p.vz=0;
  }
  function launch(type,p,end,time,height,extra = {}) {
    ball.owner=-1;
    ball.flight={ type,from:p.id,sx:ball.x,sz:ball.z,sy:ball.y, ...end,time,height,t:0,...extra };
  }
  function pass(p,x,z,receiver) {
    const q = receiver || passTarget(players,p,x,z);
    if (!q) return;
    p.yaw=Math.atan2(q.x-p.x,q.z-p.z);
    p.pass=.32;
    ball.x=p.x; ball.y=1.32; ball.z=p.z;
    const time = clamp(distance(p,q)/17,.19,.78);
    launch('pass',p,{x:q.x,y:1.2,z:q.z},time,.25+time*.4,{to:q.id});
    S.passes++; event('pass',p);
  }
  function release(p,power) {
    const hoop=basket(p.team), d=distance(p,hoop), pts=pointsAt(p);
    const defenders=opponents(p);
    const pressure=clamp((2-distance(p,nearest(defenders,p)))/1.45,0,1);
    const optimal=clamp(.36+d*.047,.36,.8);
    const touch=p.cpu? .06*(aiSkill-1):.13-.32*Math.abs(power-optimal);
    const chance=clamp(.88-.047*d-.22*pressure+touch-Math.max(0,d-8)*.065,.035,.97);
    const good=random()<chance;
    const angle=random()*Math.PI*2;
    p.shoot=.6; p.jump=.6;
    p.yaw=Math.atan2(hoop.x-p.x,-p.z);
    ball.x=p.x+.27*Math.sin(p.yaw);ball.z=p.z+.27*Math.cos(p.yaw);ball.y=2.03;
    const time=clamp(.63+d*.061,.68,1.65);
    launch('shot',p,{x:hoop.x+(good?0:.24*Math.cos(angle)),z:good?0:.24*Math.sin(angle),y:RIM},
      time,1.225*time*time,{good,pts});
    event('shot',p,pts);
  }
  function defend(p) {
    if (p.cd>0 || p.team===S.team) return;
    const q=players[ball.owner];
    p.cd=1.03; p.guard=.5;
    if (q && distance(q,p)<1.75 && S.held>.29 && random() < (p.cpu ? .24+aiSkill*.075:.76)) {
      p.steals++; give(p,true); event('steal',p); return;
    }
    p.jump=.53;
  }
  function action(id, kind, data={}) {
    if (S.phase!=='live' || S.time<=0) return;
    const p=players[id]; if(!p)return;
    if(kind==='defend') return defend(p);
    if(ball.owner!==id) {
      const passer=players[ball.owner];
      if(kind==='pass' && passer?.cpu && passer.team===p.team && S.held>.15) pass(passer,0,0,p);
      return;
    }
    if(kind==='pass') pass(p, +data.x||0,-data.y||0);
    if(kind==='shoot') release(p,clamp(+data.power||.52,.1,1));
  }
  function ballStep(dt) {
    const f=ball.flight;
    if (!f) {
      const p=players[ball.owner];
      if (p) {
        if(Math.floor((S.elapsed-dt)*6.15/Math.PI)!==Math.floor(S.elapsed*6.15/Math.PI)) event('bounce',p);
        dribble(p);
      }
      return;
    }
    f.t+=dt;
    const u=clamp(f.t/f.time,0,1);
    if(f.type==='pass') {
      const r=players[f.to];
      f.x=r.x+r.vx*(f.time-f.t)*.65; f.z=r.z+r.vz*(f.time-f.t)*.65;
    }
    ball.x=f.sx+(f.x-f.sx)*u;ball.z=f.sz+(f.z-f.sz)*u;
    ball.y=f.sy+(f.y-f.sy)*u+4*u*(1-u)*f.height;
    const p=players[f.from];
    if(f.type!=='rebound' && u>.05 && u<.93) {
      const blocker=players.find(q=>q.team!==p.team && q.guard>0 && distance(q,ball)<.95 && ball.y<2.82);
      if(blocker) {
        if(f.type==='shot') blocker.blocks++; else blocker.steals++;
        event(f.type==='shot'?'block':'steal',blocker); give(blocker,true); return;
      }
    }
    if(u<1)return;
    if(f.type==='pass') {
      assist=p;
      give(players[f.to],false);
    } else if(f.type==='shot') {
      if(f.good) {
        S.score[p.team]+=f.pts; p.pts+=f.pts; S.lastPoints=f.pts; S.lastShooter=p.id;
        if(assist&&assist!==p&&S.held<4)assist.assists++;
        event('score',p,f.pts);restart('score',1-p.team);
      } else {
        event('rim',p);assist=null;
        if(S.time<=0) return finish();
        const side=random()>.5?1:-1;
        launch('rebound',p,{x:dir(p.team)*(9.2+random()*2.5),z:side*(1+random()*2.8),y:1.62},.76,.72);
      }
    } else {
      const q=nearest(players,ball), sameTeam=q.team===S.team;
      give(q,true); if(sameTeam)S.possession=14;
      event('rebound',q);
    }
  }
  function brain(p,dt) {
    const holder=players[ball.owner], f=ball.flight, attack=p.team===S.team, s=dir(p.team);
    let tx=p.x,tz=p.z,boost=false;
    p.think-=dt;
    if(f?.type==='rebound') {tx=f.x;tz=f.z;}
    else if(holder===p) {
      const d=distance(p,basket(p.team)), guard=distance(p,nearest(opponents(p),p));
      if(p.think<=0) {
        p.think=.32+random()*.33;
        if(d<2.75 || S.possession<1.8 || S.time<1.2 || (d<8.5 && (random()<.2 || S.held>2.6))) {
          action(p.id,'shoot');return {};
        }
        if(S.passes<4 && S.held>.85 && (guard<1.75||random()<.32)) {
          const humans=players.filter(q=>!q.cpu&&q.team===p.team);
          const q=humans.length&&random()<.78 ? nearest(humans,p) : passTarget(players,p,s,0);
          if(q)pass(p,q.x-p.x,q.z-p.z);
          return {};
        }
      }
      tx=11.8*s;tz=clamp(p.z*.5,-2.2,2.2);boost=d>11;
    } else if(attack) {
      const front=clamp(s*ball.x+5,-3.6,8.6);
      tx=s*(front+[0,-1,-1,2.6,2.6][p.lane]);
      tz=lanes[p.lane]+Math.sin(S.elapsed+p.id)*.52;
      if(f?.type==='pass' && f.to===p.id) { tx=p.x;tz=p.z; }
    } else {
      const marks=players.filter(q=>q.team!==p.team);
      const mark=marks[p.lane];
      const post=dir(S.team)*HOOP;
      const gap=distance(mark,p), chase=mark===holder;
      tx=mark.x+clamp((post-mark.x)*.28,-2.6,2.6); tz=mark.z*.74;
      if(chase && gap<2.9) {tx=mark.x+dir(S.team)*1.02;tz=mark.z;}
      boost=gap>5;
      if(p.think<=0) {
        p.think=.31+random()*.4;
        if((chase && gap<1.5 && random()<.17+aiSkill*.07) ||
          (f?.type==='shot'&&distance(ball,p)<1.3&&random()<.38)) defend(p);
      }
    }
    const dx=tx-p.x,dz=tz-p.z,len=Math.max(.95,Math.hypot(dx,dz));
    return {x:dx/len,y:-dz/len,s:boost};
  }
  function step(inputs={},dt=DT) {
    const advance=() => {
      if(S.phase==='over')return;
      for(const p of players)for(const k of ['pass','jump','guard','shoot','cd']) p[k]=Math.max(0,p[k]-dt);
      if(S.phase!=='live') {
        S.pause-=dt;
        if(S.note==='score') ball.y=Math.max(.16,ball.y-dt*4.8);
        if(S.pause<=0) {
          if(S.phase==='break')setup(S.team);
          S.phase='live';S.note='';event('play');
        }
        return;
      }
      S.elapsed+=dt; S.time=Math.max(0,S.time-dt); S.held+=dt;
      if(ball.flight?.type!=='shot' && ball.flight?.type!=='rebound') S.possession=Math.max(0,S.possession-dt);
      if(S.time<=0 && ball.flight?.type!=='shot')return finish();
      if(S.possession<=0)return restart('clock',1-S.team);
      for(const p of players) {
        const v=p.cpu?brain(p,dt):inputs[p.slot]||{};
        const x=+v.x||0,z=-v.y||0,n=Math.max(1,Math.hypot(x,z));
        const boosting=v.s&&p.stamina>.035&&Math.hypot(x,z)>.12;
        p.stamina=clamp(p.stamina+dt*(boosting?-.32:.17),0,1);
        const speed=(boosting?7.4:5.05)*(p.cpu ? .88+.04*aiSkill:1)*(p.shoot>0 ? .14:1);
        p.vx+=(x/n*speed-p.vx)*.21;p.vz+=(z/n*speed-p.vz)*.21;
        p.x+=p.vx*dt;p.z+=p.vz*dt;
        if(Math.hypot(p.vx,p.vz)>.34 && p.shoot<=0 && p.pass<=0) p.yaw=Math.atan2(p.vx,p.vz);
        else if(p.shoot<=0&&p.pass<=0&&p.id!==ball.owner) p.yaw=Math.atan2(ball.x-p.x,ball.z-p.z);
      }
      for(let i=0;i<10;i++)for(let j=i+1;j<10;j++) {
        const a=players[i],b=players[j],d=distance(a,b);
        if(d>=.84)continue;
        const scale=(.84-d)*.5/(d||1),x=(a.x-b.x||(!d?1:0))*scale,z=(a.z-b.z)*scale;
        a.x+=x;b.x-=x;a.z+=z;b.z-=z;
      }
      for(const p of players){p.x=clamp(p.x,-13.56,13.56);p.z=clamp(p.z,-7.14,7.14);}
      ballStep(dt);
    };
    advance();
    const out=pending;pending=[];return out;
  }
  return {state:S,roster,action,step};
}
