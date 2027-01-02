// One renderer on both screens. Every note is placed by audio time, not frames.
import { LANE_SPEC, groupCharts } from './charts.mjs';
import { scoreboard, contrastInk, fadePress } from './scoreboard.mjs';
import { DIFF_LABEL } from '/common/settings.js';
import { t } from '/common/i18n.js';

const formatScore = new Intl.NumberFormat('en-US');
const grades = { perfect: '#ffe070', great: '#62ffcb', good: '#81d3ff', miss: '#f68eaa', ok: '#62ffcb', ng: '#f68eaa' };
const font = (s) => '400 '+Math.round(s)+'px Anton,sans-serif';
const label = (s) => '850 '+Math.round(s)+'px "Pretendard Variable",sans-serif';
const clamp = (x, a, b) => Math.max(a,Math.min(b,x));
function box(c, x, y, w, h, r, fill, stroke) {
  c.beginPath();
  c.roundRect(x,y,w,h,r);
  c.fillStyle = fill;
  c.fill();
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1; c.stroke(); }
}

function arrow(c, x, y, dir, size, color) {
  c.save();
  c.translate(x, y);
  c.rotate(dir === 'right' ? Math.PI / 2 : dir === 'left' ? -Math.PI / 2 : 0);
  c.strokeStyle = color;
  c.lineWidth = Math.max(2,size * 0.18);
  c.lineCap = c.lineJoin = 'round';
  c.beginPath();
  c.moveTo(-size*.45,0); c.lineTo(0,-size*.45); c.lineTo(size*.45,0);
  c.moveTo(0,-size*.35); c.lineTo(0,size*.46);
  c.stroke();
  c.restore();
}

// Draw inside the caller's translated local rectangle. The hit line stays at
// the bottom, directly above the matching touch pads even in landscape.
export function drawTrack(c, w, h, notes, lanes, time, beat, pulse, presses = [], phone = false) {
  if (w < 1 || h < 1) return;
  c.save();
  c.beginPath(); c.rect(0, 0, w, h); c.clip();
  const lw = w / lanes;
  const height = clamp(Math.min(lw*.38, h*.081), 13, phone ? 48 : 37);
  const width = Math.min(lw*.83, height * 4.2);
  const target = h - height * .96;
  const duration = (lanes === 1 ? 2.4 : lanes === 2 ? 2.05 : 1.76) * (h < 250 ? .86 : 1);
  const scale = target / duration;
  const spec = LANE_SPEC[lanes];
  // The lane edges converge at the top of the TV. Timing is still linear,
  // with a fixed-width impact line and a straight touch surface on phones.
  const depth = phone ? 0 : .30;
  const xAt = (u,y) => w*.5 + (u*lw-w*.5)*(1-depth*clamp(1-y/target,0,1));
  const lanePath = (l,r) => {
    c.beginPath();
    c.moveTo(xAt(l,0),0); c.lineTo(xAt(r,0),0);
    c.lineTo(r*lw,target); c.lineTo(r*lw,h);
    c.lineTo(l*lw,h); c.lineTo(l*lw,target); c.closePath();
  };
  const glow = c.createLinearGradient(0,0,0,h);
  glow.addColorStop(0,'#14193169'); glow.addColorStop(1,'#0b0c21ed');
  lanePath(0,lanes);
  c.fillStyle = glow; c.fill();
  for (let i=0; i<lanes; i++) {
    const {color,dir} = spec[i];
    const x = (i+.5)*lw;
    const a = presses[i] || 0;
    const wash = c.createLinearGradient(0, 0, 0, h);
    wash.addColorStop(0, color+'03'); wash.addColorStop(.72,color+'17'); wash.addColorStop(1, color+'50');
    lanePath(i,i+1);
    c.fillStyle=wash; c.fill();
    if (a>0) {
      c.globalAlpha=a*.32; c.fillStyle=color; c.fill(); c.globalAlpha=1;
    }
    c.strokeStyle=color+'46'; c.lineWidth=1; c.stroke();
    c.beginPath(); c.moveTo(xAt(i+.5,0),0); c.lineTo(x,target);
    c.strokeStyle=color+'38'; c.stroke();
    c.fillStyle=color; c.fillRect(i*lw+1,target-1,lw-2,2);
    const r=height*.3;
    box(c,x-width*.5-2,target-height*.5-2,width+4,height+4,r,'#0a0d23',color);
    arrow(c,x,target,dir,height*.66,color);
    if (pulse > 0) {
      c.globalAlpha=pulse*.42;
      box(c,x-width*.5-4,target-height*.5-4,width+8,height+8,r,'transparent','#fff');
      c.globalAlpha=1;
    }
  }
  if (beat > 0) {
    for (let b = Math.ceil(time/beat); b <= (time+duration)/beat; b++) {
      c.fillStyle = b%4 === 0 ? '#ffffff38' : '#ffffff13';
      const y=target-(b*beat-time)*scale;
      c.fillRect(xAt(0,y),y,xAt(lanes,y)-xAt(0,y),1);
    }
  }
  for (const note of notes) {
    if (note.t > time+duration+.3) break;
    if (note.t + note.lenSec < time-.26 || (note.done && note.hold?.state !== 'held')) continue;
    const {color,dir} = spec[note.lane];
    const lane=note.lane+.5;
    const y=target-(note.t-time)*scale;
    const top=Math.min(target,y);
    if (note.lenSec && y-note.lenSec*scale < top) {
      const end=Math.max(-height,y-note.lenSec*scale);
      c.beginPath();
      c.moveTo(xAt(lane,end)-width*.18,end);
      c.lineTo(xAt(lane,end)+width*.18,end);
      c.lineTo(xAt(lane,top)+width*.24,top);
      c.lineTo(xAt(lane,top)-width*.24,top);
      c.closePath(); c.fillStyle=color+'a0';c.fill();c.strokeStyle=color;c.stroke();
    }
    const cy=note.done?top:y;
    const x=xAt(lane,cy);
    const k=1-depth*clamp(1-cy/target,0,1);
    const nw=width*k, nh=height*k;
    c.shadowBlur=phone?12:8;c.shadowColor=color+'88';
    box(c,x-nw*.5,cy-nh*.5+2,nw,nh,nh*.3,'#080b20',color);
    c.shadowBlur=0;
    const finish=c.createLinearGradient(0,cy-nh*.5,0,cy+nh*.5);
    finish.addColorStop(0,'#fff');finish.addColorStop(.15,color);
    finish.addColorStop(.65,color);finish.addColorStop(1,color+'cf');
    box(c,x-nw*.5,cy-nh*.5,nw,nh,nh*.3,finish,'#ffffffbd');
    arrow(c,x,cy,dir,nh*.61,'#101229');
  }
  c.restore();
}

export const newFx = n => ({ press: Array(n).fill(0), popup: null });
export function createHighways(canvas) {
  const c = canvas.getContext('2d');
  let w, h, dpr, groups = [], panels = [];
  function resize() {
    w=innerWidth; h=innerHeight; dpr=Math.min(2,devicePixelRatio || 1);
    panels = scoreboard(groups,w,h);
    canvas.width=w*dpr; canvas.height=h*dpr;
    c.setTransform(dpr,0,0,dpr,0,0);
  }
  resize();
  window.addEventListener('resize',resize);
  const clear=()=>c.clearRect(0,0,w,h);
  function layout(players) {
    groups = groupCharts(players);
    panels = scoreboard(groups,w,h);
    for(const p of players) p.fx.ink=contrastInk(p.color);
  }
  function drawGroup(group, panel, songT, now, beat, pulse) {
    const { diff, input, chart, lanes } = group[0];
    const { x,y,w:width,h:height,cols,scale:k,head,rowH,gridY,trackH } = panel;
    c.save();
    c.translate(x,y);
    box(c,0,0,width,height,17*k,'#090b1ddc','#c8caff54');
    c.textBaseline='middle';
    c.fillStyle='#fff'; c.textAlign='left'; c.font=label(20*k);
    c.fillText(t(DIFF_LABEL[diff])+(input==='motion'?' · '+t('모션'):''),16*k,head*.5,width*.42);
    c.textAlign='right'; c.font=font(16*k); c.fillStyle='#c8d0eb';
    c.fillText(lanes+' KEY    /    '+ group.length +' P',width-16*k,head*.5,width*.46);
    c.save();
    c.translate(0,head);
    // The first hit must never consume a note for anyone else.
    drawTrack(c,width,trackH,chart.notes,lanes,songT,beat,pulse);
    c.restore();
    const lw=width/lanes;
    for(let lane=0; lane<lanes; lane++){
      const hits=group.filter(p=>p.connected && p.fx.press[lane]>0);
      for(const [index,p] of hits.entries()){
        c.globalAlpha=Math.min(1,p.fx.press[lane]*2);
        c.fillStyle=p.color;
        c.fillRect(lane*lw+index*lw/hits.length,head+trackH-6*k,lw/hits.length,6*k);
      }
    }
    c.globalAlpha=1;
    const cellW=(width-12)/cols;
    const fs=Math.min(17*k,rowH*.49,cellW*.147);
    const margin=clamp(cellW*.055,4,11);
    for (const [i,p] of group.entries()) {
      const left=6+(i%cols)*cellW, top=gridY+Math.floor(i/cols)*rowH;
      const pressed=Math.max(...p.fx.press);
      const pop=p.fx.popup;
      const showGrade=group.length<=4 && pop && now-pop.at<.52 && p.connected;
      const roomy=cellW>186 && rowH>40;
      c.globalAlpha=p.connected?1:.45;
      const radius=Math.max(1,Math.min(7,rowH*.23));
      box(c,left+2,top+2,cellW-4,rowH-4,radius,'#e4efff13');
      if(pressed && p.connected){
        c.globalAlpha=Math.min(1,pressed*2.5);
        box(c,left+2,top+2,cellW-4,rowH-4,radius,p.color);
        c.globalAlpha=1;
      }
      const ink=pressed>.25?p.fx.ink:'#f4f6ff';
      c.fillStyle=ink;
      const score=p.judge.score;
      if (rowH>=100 && cellW>=160) {
        const sz=Math.min(36*k,rowH*.25,cellW*.135);
        c.font=label(sz*.65); c.textAlign='left';
        c.fillText(p.name,left+margin,top+rowH*.19,cellW-2*margin);
        c.font=font(sz); c.fillText(p.connected?formatScore.format(score):'—',left+margin,top+rowH*.47,cellW-2*margin);
        c.font=label(sz*.51);
        c.fillText('COMBO × '+p.judge.st.combo,left+margin,top+rowH*.76,cellW*.48);
        if(showGrade){
          c.fillStyle=pressed?ink:grades[pop.j];
          c.textAlign='right';
          c.fillText(pop.j.toUpperCase(),left+cellW-margin,top+rowH*.76,cellW*.40);
        }
        const barW=cellW-2*margin;
        box(c,left+margin,top+rowH*.89,barW,4,2,'#9ba6db33');
        box(c,left+margin,top+rowH*.89,barW*p.judge.st.life,4,2,pressed?ink:'#b8e7ea');
        continue;
      }
      if(score!==p.fx.score){
        p.fx.score=score;
        p.fx.text=formatScore.format(score);
      }
      const value=!p.connected?'—':showGrade&&!roomy?pop.j.toUpperCase():p.fx.text;
      c.font=font(fs); c.textAlign='right';
      const right=left+cellW-margin;
      const mid=top+rowH*.5;
      const budget=Math.min(cellW*.52,c.measureText(value).width);
      if(showGrade&&!pressed&&!roomy)c.fillStyle=grades[pop.j];
      c.fillText(value,right,mid,Math.max(budget,1));
      const space=cellW-2*margin-Math.max(budget,cellW*.40)-7;
      const sub=roomy&&p.connected;
      const nameY=sub?mid-rowH*.16:mid;
      c.font=label(fs); c.textAlign='left'; c.fillStyle=ink;
      // Never squash ten characters into a two-digit nameplate. Use the
      // slot as a stable disambiguator when screen space is very limited.
      const id=p.slot+'P';
      let name=p.name;
      if(c.measureText(name).width>space*1.18){
        const short=Array.from(name).slice(0,2).join('')+'…'+id;
        name=c.measureText(short).width<space*1.22 ? short : id;
      }
      c.fillText(name,left+margin,nameY,Math.max(1,space));
      if(sub){
        c.font=label(Math.min(13*k,rowH*.25));
        c.fillStyle=showGrade&&!pressed?grades[pop.j]:ink;
        const combo=p.judge.st.combo;
        const detail=showGrade?pop.j.toUpperCase():combo?'COMBO × '+combo:p.name===id?'':id;
        c.fillText(detail,left+margin,mid+rowH*.18,cellW-2*margin);
      }
    }
    c.restore();
  }
  return {
    resize, layout, clear,
    press(p,lane) { p.fx.press[lane]=1; },
    judged(p, ev, now) { p.fx.popup={j:ev.j,at:now}; },
    step(players,dt) {
      for (const {fx} of players)
        for (let i=0;i<fx.press.length;i++) fx.press[i]=fadePress(fx.press[i],dt);
    },
    draw(players,time,now,{beats,beatPulse}) {
      clear();
      if (!groups.length) return;
      groups.forEach((group,i)=>drawGroup(group,panels[i],time,now,beats[1]?.t,beatPulse));
    }
  };
}
