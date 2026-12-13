// Build the original Rhythm Star masters with Node and ffmpeg. No samples or
// third party MIDI. Keep the performance grid in album.mjs for the note judge.
import { SONGS, pitch } from '../public/rhythm/album.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const hz=44100, tau=2*Math.PI;
const f=m=>440*2**((m-69)/12);
const size=8192;
const waves={};
for (const [type, spectrum] of Object.entries({
  air:[1,.26,.17,.12,.045,.038,.022,.014],
  glass:[1,.13,.045,.034,.21,.04,.003,.065],
  brass:[1,.5,.34,.25,.2,.16,.14,.12,.1,.09,.072,.06,.04,.03,.02],
  odd:[1,0,.31,0,.19,0,.11,0,.07,0,.05,0,.025],
  pick:[1,.7,.38,.04,.32,.12,.05,.2,.14,.085,.03,.08,.05,.06,.025,.035],
  sine:[1], sub:[1,.32,.17,.09,.045,.035]
})) {
  waves[type]=Float32Array.from({length:size},(_,i)=>spectrum.reduce((v,k,j)=>v+k*Math.sin(tau*i*(j+1)/size),0));
}
const osc=(table,phase)=>table[(phase*size)&(size-1)];
function render(song) {
  const {key,voice,bpm,bars,parts}=song, beat=60/bpm;
  const n=Math.round(song.lengthSec*hz), at=b=>Math.round(b*beat*hz);
  const bus=()=>new Float32Array(n);
  const L=bus(),R=bus(), kick=bus(), duck=bus(), echoL=bus(),echoR=bus();
  let seed=bpm*3661;
  const noise=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2147483648-1);
  const rock=voice==='rock', city=voice==='city', liquid=voice==='liquid';
  const pump=rock?.13:city?.18:liquid?.35:.62;
  function tone(b,len,midi,g,pan,type,{detune=0, decay=0, attack=.005, release=.06, bend=0, vib=0, send=0, grit=0}={}){
    const start=at(b), dt=1/hz, end=Math.min(n,start+Math.ceil((len*beat+release)*hz));
    const out=waves[type], freq=f(midi)*2**(detune/1200);
    const l=g*Math.sqrt(1-pan),r=g*Math.sqrt(1+pan);
    const pluck=Math.exp(-decay/hz), slide=Math.exp(-75/hz);
    let amp=1, offset=bend,phase=0;
    for(let i=start;i<end;i++){
      const t=(i-start)*dt, env=Math.min(1,t/attack,(end-i)*dt/release);
      phase+=freq*dt*(1+offset+(vib&&t>.12?vib*Math.sin(t*32):0));
      let y=osc(out,phase);
      if(grit) y=Math.tanh(grit*y);
      y*=amp*env;
      L[i]+=y*l; R[i]+=y*r;
      if(send){echoL[i]+=y*l*send;echoR[i]+=y*r*send;}
      amp*=pluck;offset*=slide;
    }
  }
  for(const [b,d,m,v] of parts.drums){
    const i0=at(b), long=m===49, sn=m===38, bass=m===36;
    const seconds=bass?.38:sn?.25:long?1.32:m===46?.155:.062;
    let low=0,last=0,phase=0;
    const end=Math.min(n,i0+Math.round(seconds*hz));
    for(let i=i0;i<end;i++){
      const t=(i-i0)/hz,x=noise();
      if(bass){
        phase+=(49+142*Math.exp(-t*39)+130*Math.exp(-t*350))/hz;
        const thump=Math.tanh(Math.sin(phase*tau)*1.68)*Math.exp(-t*(rock?18:11));
        kick[i]+=v*(thump*.87+x*.24*Math.exp(-t*360));
        duck[i]=Math.max(duck[i],v*pump*Math.min(1,t*1200)*Math.exp(-t*11));
      }else if(sn){
        low+=(x-low)*.5;
        const snap=(x-low)*.52*Math.exp(-t*17)+low*.44*Math.exp(-t*23);
        const rim=Math.sin(190*t*tau+2*(1-Math.exp(-t*110)))*.5*Math.exp(-t*29);
        const clap=(t<.035 && !rock)?x*.16*(1+Math.cos(t*525)):0;
        L[i]+=v*(snap+rim+clap);R[i]+=v*(snap+rim+clap*.85);
        echoL[i]+=.06*v*snap;
      }else{
        const hi=x-last;
        last=x;
        low+=(hi-low)*.63;
        const y=(hi-low*.9)*v*(long?.22:.18)*Math.exp(-t*(long?4.2:m===42?85:23));
        L[i]+=y*(long?1:.68);R[i]+=y*(long?.68:1);
      }
    }
  }
  for(const [b,len,m,v,deg] of parts.melody){
    const {chorus,section}=bars[Math.floor(b/4)];
    const soft=section==='break'||section==='intro'&&b<8;
    const g=(soft?.17:chorus?.20:.185)*v;
    const lead=soft?'glass':({rock:'pick',city:'air',future:'odd',bubble:'glass',liquid:'air',trance:'brass'})[voice];
    const opts={vib:.004,decay:soft||city?1.45:.65,release:.095,attack:.009,bend:rock?-.042:.013,send:.22,grit:rock&&!soft?1.65:0};
    tone(b,len*.92,m,g,0,lead,opts);
    tone(b,len*.93,m-12,g*.5,0,'air',{...opts,decay:1.4});
    if (!soft) for (const k of [-1,1]) {
      tone(b,len*.92,m,g*.34,k*.83,voice==='bubble'?'odd':'brass',{detune:k*8,attack:.016,release:.1,decay:1.65,send:.14});
    }
    if (section==='final') tone(b,len*.85,pitch(key,deg+2),g*.42,.34,'air',{attack:.03,decay:1.05,send:.18});
  }
  for(const {root,start:b,chorus,section,fill,end} of bars){
    const soft=section==='break'||section==='intro'&&b<8;
    const build=section==='build', last=section==='out', pumpChord=voice==='future'||voice==='trance';
    const chord=[0,2,4,city||liquid||soft?6:8].map(x=>pitch(key,root+x));
    const bass=chord[0]-(chord[0]>66?36:24);
    const positions=end?[0]:soft?[0,2.5]:city?[0,.75,1.5,2.5,3.5]:rock?[0,.5,1,1.5,2,2.5,3,3.5]:
      liquid?[0,1.75,2.5]:voice==='future'?[0,.75,1.5,2.75,3.5]:voice==='trance'?[.25,.5,.75,1.25,1.5,1.75,2.25,2.5,2.75,3.25,3.5,3.75]:[.5,1.5,2.5,3.5];
    for(let j=0;j<positions.length;j++){
      const t=positions[j], len=(positions[j+1]??4)-t;
      const hi=city&&j%2||rock&&j%4===3||voice==='trance'&&j%3===1;
      tone(b+t,len*.88,bass+(hi?12:0),soft?.118:.213,0,'sub',{decay:soft?1.7:.75,attack:.004,release:.025,bend:.025});
      if (!soft) tone(b+t,len*.84,bass+12,.063,0,rock?'pick':'brass',{decay:3.7,grit:rock?1.5:0});
    }
    const stabs=end||soft?[[0,3.55]]:rock?[[0,.9],[1,.32],[1.5,.9],[2.5,.4],[3,.8]]:
      city?[[0,.38],[.75,.52],[1.75,.5],[2.5,.52],[3.5,.45]]:
      voice==='bubble'?[[.5,.34],[1.5,.34],[2.5,.34],[3.5,.34]]:
      voice==='future'&&chorus?[[0,.62],[.75,.32],[1.5,.92],[2.75,.43],[3.5,.45]]:[[0,1.9],[2,1.88]];
    for (const [t,d] of stabs) {
      for(const [j,note] of chord.entries()) {
        if(rock&&j===3)continue;
        const midi=note-12-(note>81?12:0);
        const patch=soft||city?'air':rock?'pick':pumpChord?'brass':'air';
        const gain=(chorus?.057:.043)*(j===3?.64:1);
        for(const side of [-1,1]) tone(b+t,d,midi,gain,side*.88,patch,{
          detune:side*(4+j*2),attack:soft?.09:.009,decay:soft?.5:city?4.6:.86,release:.09,grit:rock?2.25:0,send:soft?.11:.035
        });
      }
    }
    if (!end && (!rock||soft||build)) {
      const order=liquid?[3,2,0,1,2,1,0,2]:city?[2,0,3,1]:[0,2,1,3,2,1,3,2];
      const step=pumpChord&&!soft?.25:city?1:.5;
      for(let i=0;i<4/step;i++){
        if (city && i%2===0 || fill&&i*step>=3)continue;
        const m=chord[order[i%order.length]]+(i%4===1&&!city?12:0);
        tone(b+step*i,step*.67,m,(soft?.056:.039),i%2?.65:-.65,'glass',{decay:13,release:.08,send:.24});
      }
    }
    if (fill&&!last){
      const from=at(b), to=at(b+4);
      let smooth=0;
      for(let i=from;i<to;i++){
        const k=(i-from)/(to-from);
        smooth+=(noise()-smooth)*(.01+.4*k*k);
        const sweep=k*k*.29*smooth;
        L[i]+=sweep;R[i]+=sweep;
      }
    }
  }
  const stereo=new Float32Array(n*2);
  const delay=at(.75), rightDelay=at(.5);
  let l=0,r=0,dcL=0,dcR=0,peak=0;
  for(let i=0;i<n;i++){
    l+=((echoR[i-delay]||0)-l)*.43;
    r+=((echoL[i-rightDelay]||0)-r)*.4;
    echoL[i]+=.32*l;echoR[i]+=.32*r;
    const fade=Math.min(1,(n-i)/hz/.72);
    const a=(L[i]+l)*(1-duck[i])+kick[i], b=(R[i]+r)*(1-duck[i])+kick[i];
    dcL+=(a-dcL)*.0022; dcR+=(b-dcR)*.0022;
    stereo[2*i]=Math.tanh((a-dcL)*1.15)*fade;
    stereo[2*i+1]=Math.tanh((b-dcR)*1.15)*fade;
    peak=Math.max(peak,Math.abs(stereo[2*i]),Math.abs(stereo[2*i+1]));
  }
  if(!Number.isFinite(peak)||peak<.5)throw Error(song.id);
  const target=fileURLToPath(new URL('../public/rhythm/tracks/'+song.id+'.mp3',import.meta.url));
  const result=spawnSync('ffmpeg',['-loglevel','error','-y','-f','f32le','-ar',String(hz),'-ac','2','-i','pipe:0',
    '-af','highpass=f=28,treble=g=1.7:f=5300,volume=0.60,alimiter=limit=0.84:level=false:latency=true',
    '-metadata','title='+song.en,'-metadata','album=Rhythm Star','-codec:a','libmp3lame','-b:a','160k',target],{input:Buffer.from(stereo.buffer)});
  if(result.status!==0)throw result.error||Error(result.stderr.toString());
  console.log(song.id, song.lengthSec.toFixed(2), 'seconds', peak.toFixed(3));
}
for(const song of SONGS)render(song);
