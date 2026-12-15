import { getSong } from '/rhythm/album.mjs';
import { genChart } from '/rhythm/charts.mjs';
import { notesForLateJoin } from '/rhythm/late-join.mjs';
import { drawTrack } from '/rhythm/highway.js';

// Keep a local chart. Only audio clock samples and judgements cross the wire.
export function createRoll(canvas, rtt) {
  const c = canvas.getContext('2d');
  let part = null, origin = null, raf = 0;
  const time = () => origin == null ? -3.4 : (performance.now()-origin)/1000;
  function sync(round, t, displayRtt) {
    if (!part || round !== part.round || !Number.isFinite(t)) return;
    const offset = performance.now()-t*1000-(rtt()+displayRtt)/2;
    if (origin == null || Math.abs(offset-origin)>160) origin=offset;
    else origin+=(offset-origin)*.25;
  }
  function draw() {
    if (!part) return;
    raf = requestAnimationFrame(draw);
    const w=canvas.clientWidth,h=canvas.clientHeight, d=Math.min(2,devicePixelRatio || 1);
    if (!w || !h) return;
    if (canvas.width!==Math.floor(w*d) || canvas.height!==Math.floor(h*d)) {
      canvas.width=w*d; canvas.height=h*d;
      c.setTransform(d,0,0,d,0,0);
    }
    c.clearRect(0,0,w,h);
    const t=time();
    const pos=t/part.beat;
    drawTrack(c,w,h,part.notes,part.lanes,t,part.beat,t<0 ? 0 : Math.exp(-(pos-Math.floor(pos))*6),[],true);
  }
  function update(state, player) {
    const song = getSong(state.song?.id);
    if (!player?.playing || !song) {
      cancelAnimationFrame(raf);
      part=null; origin=null;
      return;
    }
    const key=[state.round,song.id,player.diff,player.input,player.fromTime].join('/');
    if (part?.key!==key) {
      const chart=genChart(song,{difficulty:player.diff,input:player.input});
      const notes=notesForLateJoin(chart.notes,player.fromTime).map(n=>({...n}));
      part={key,round:state.round,notes,lanes:chart.lanes,beat:60/song.bpm};
      origin=null;
      cancelAnimationFrame(raf);
      draw();
    }
    sync(state.round,state.songT,state.displayRtt);
  }
  function judged(d) {
    const n=part?.notes.find(n=>n.lane===d.lane && n.t===d.t);
    if (!n) return;
    n.done=true;
    n.hold=n.lenSec && !['miss','ok','ng'].includes(d.j) ? { state:'held' } : null;
  }
  return {update,sync,judged,time};
}
