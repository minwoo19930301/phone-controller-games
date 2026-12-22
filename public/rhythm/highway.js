// One renderer on both screens. Every note is placed by audio time, not frames.
import { LANE_SPEC } from './charts.mjs';
import { DIFF_LABEL } from '/common/settings.js';
import { t } from '/common/i18n.js';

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
  const glow = c.createLinearGradient(0,0,0,h);
  glow.addColorStop(0,'#15163055'); glow.addColorStop(1,'#0b0c21ee');
  c.fillStyle = glow; c.fillRect(0, 0, w, h);
  for (let i=0; i<lanes; i++) {
    const {color,dir} = spec[i];
    const x = (i+.5)*lw;
    const a = presses[i] || 0;
    const wash = c.createLinearGradient(0, 0, 0, h);
    wash.addColorStop(0, color+'02'); wash.addColorStop(.7,color+'14'); wash.addColorStop(1, color+'55');
    c.fillStyle = wash; c.fillRect(i*lw+1, 0, lw-2, h);
    if (a>0) {
      c.globalAlpha = a*.4; c.fillStyle = color; c.fillRect(i*lw,0,lw,h); c.globalAlpha=1;
    }
    c.fillStyle = color+'2a'; c.fillRect(x-1,0,2,h);
    c.fillStyle = color; c.fillRect(i*lw+1,target-1,lw-2,2);
    const r = height*.3;
    box(c,x-width*.5-2,target-height*.5-2,width+4,height+4,r,'#0a0d23',color);
    arrow(c,x,target,dir,height*.66,color);
    if (pulse > 0) {
      c.globalAlpha = pulse*.42;
      box(c,x-width*.5-4,target-height*.5-4,width+8,height+8,r,'transparent','#fff');
      c.globalAlpha=1;
    }
  }
  if (beat > 0) {
    for (let b = Math.ceil(time/beat); b <= (time+duration)/beat; b++) {
      c.fillStyle = b%4 === 0 ? '#ffffff38' : '#ffffff13';
      c.fillRect(0, target-(b*beat-time)*scale, w, 1);
    }
  }
  for (const note of notes) {
    if (note.t > time+duration+.3) break;
    if (note.t + note.lenSec < time-.26 || (note.done && note.hold?.state !== 'held')) continue;
    const {color,dir} = spec[note.lane];
    const x = (note.lane+.5)*lw;
    const y = target-(note.t-time)*scale;
    const top = Math.min(target,y);
    if (note.lenSec && y-note.lenSec*scale < top) {
      box(c,x-width*.24,y-note.lenSec*scale,width*.48,top-y+note.lenSec*scale,height*.22,color+'ad',color);
    }
    const cy = note.done ? top : y;
    c.shadowBlur = phone ? 14 : 7; c.shadowColor = color+'9c';
    box(c,x-width*.5,cy-height*.5,width,height,height*.32,color,'#ffffffb0');
    c.shadowBlur=0;
    box(c,x-width*.42,cy-height*.44,width*.84,height*.085,2,'#ffffff75');
    arrow(c,x,cy,dir,height*.65,'#101229');
  }
  c.restore();
}

export const newFx = (n) => ({ press: Array(n).fill(0), popup: null, comboPop: 0 });
export function createHighways(canvas) {
  const c = canvas.getContext('2d');
  let w, h, dpr;
  function resize() {
    w=innerWidth; h=innerHeight; dpr=Math.min(2,devicePixelRatio || 1);
    canvas.width=w*dpr; canvas.height=h*dpr;
    c.setTransform(dpr,0,0,dpr,0,0);
  }
  resize();
  window.addEventListener('resize',resize);
  const clear=()=>c.clearRect(0,0,w,h);
  function layout(players) {
    const rows=players.length>7 ? 2 : 1;
    const cols=Math.ceil(players.length/rows);
    const gap=clamp(w*.009,6,18);
    const cw=Math.min(450, (w*.97+gap)/cols-gap);
    const ch=(h-90)/rows-gap;
    players.forEach((p,i)=>{
      const row=Math.floor(i/cols);
      const count=Math.min(cols,players.length-row*cols);
      p.rect={x:(w+gap-count*(cw+gap))/2+(i%cols)*(cw+gap),y:90+row*(ch+gap),w:cw,h:ch};
    });
  }
  function drawPlayer(p, songT, now, beat, pulse) {
    const {x,y,w,h}=p.rect;
    const {fx, judge, color}=p;
    const k = clamp(Math.min(w/235,h/430),.63,1.2);
    const top=87*k, foot=42*k;
    const badge=40*k, inset=12*k;
    c.save(); c.translate(x,y);
    box(c,0,0,w,h,16*k,'#070a20db',color+'94');
    c.textBaseline='middle';
    c.textAlign='center';
    // 이름표: 직접 적은 긴 이름은 칸을 넓히고, 그래도 넘치면 말줄임.
    c.font=font(19*k);
    const max=Math.max(badge,w*.52);
    let name=p.name;
    if(c.measureText(name).width>max-10){while(name.length>1&&c.measureText(name+'…').width>max-10)name=name.slice(0,-1);name+='…';}
    const tag=Math.min(max,Math.max(badge,c.measureText(name).width+12));
    box(c,inset,inset,tag,badge,10*k,color);
    c.fillStyle='#101123';
    c.fillText(name,inset+tag/2,inset+badge/2);
    c.fillStyle='#fff'; c.font=font(30*k); c.textAlign='right';
    c.fillText(judge.score.toLocaleString('en-US'),w-inset,inset+badge/2,w-tag-3*inset);
    c.font=label(16*k); c.fillStyle=color; c.textAlign='left';
    c.fillText(t(DIFF_LABEL[p.diff]), inset,65*k,w*.45);
    c.textAlign='right'; c.font=font((16+fx.comboPop*2)*k); c.fillStyle='#f5f7ff';
    c.fillText(judge.st.combo+' COMBO',w-inset,65*k,w*.48);
    c.fillStyle='#ffffff24'; c.fillRect(0,top-3,w,3);
    c.fillStyle=judge.st.life < .25 ? '#ff4468' : color;
    c.fillRect(0,top-3,w*judge.st.life,3);
    c.translate(0,top);
    drawTrack(c,w,h-top-foot,judge.notes,p.lanes,songT,beat,pulse,fx.press);
    const pop=fx.popup;
    c.textAlign='center';
    if (!p.connected) {
      c.font=label(16*k); c.fillStyle='#ff88ae'; c.fillText(t('연결 끊김'),w/2,h-top-foot*.5);
    } else if (pop && now-pop.at<.7) {
      const age=now-pop.at;
      c.globalAlpha=clamp((.7-age)*4,0,1);
      c.fillStyle=grades[pop.j]; c.font=font((23+4*Math.exp(-age*14))*k);
      c.fillText(pop.j.toUpperCase(),w/2,h-top-foot*.49,w-10);
    } else {
      c.fillStyle='#cbcde2'; c.font=font(14*k);
      c.fillText(p.input === 'motion' ? 'MOTION' : p.lanes+' KEY',w/2,h-top-foot*.5);
    }
    c.restore();
  }
  return {
    resize, layout, clear,
    press(p,lane) { p.fx.press[lane]=1; },
    judged(p, ev, now) { p.fx.popup={j:ev.j,at:now}; },
    step(players,dt) {
      for (const {fx} of players) {
        for (let i=0;i<fx.press.length;i++) fx.press[i]=Math.max(0,fx.press[i]-dt*6);
        fx.comboPop=Math.max(0,fx.comboPop-dt*6);
      }
    },
    draw(players,time,now,{beats,beatPulse}) {
      clear(); layout(players);
      for (const p of players) drawPlayer(p,time,now,beats[1]?.t,beatPulse);
    }
  };
}
