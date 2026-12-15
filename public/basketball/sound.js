import { speaker } from '/common/sound-output.js';
import { createSamples } from '/common/samples.js';
let ac, out, samples, crowd;
export function unlock() {
  if(!ac) {
    const Audio=window.AudioContext||window.webkitAudioContext;
    if(!Audio)return;
    ac=new Audio();out=ac.createDynamicsCompressor();out.connect(speaker(ac));
    samples=createSamples(ac,out);
    samples.preload(['perc/whistle','crowd/cheer-big','crowd/ooh','crowd/murmur-loop','ball/tennis-bounce','ui/countdown-tick']);
  }
  if(ac.state==='suspended')ac.resume().catch(()=>{});
}
for(const e of ['pointerdown','keydown','pcg-room-audio'])window.addEventListener(e,unlock);
function hit(a,b,dur,amp,type='sine') {
  const o=ac.createOscillator(),g=ac.createGain(),t=ac.currentTime;
  o.type=type;o.frequency.setValueAtTime(a,t);o.frequency.exponentialRampToValueAtTime(b,t+dur);
  g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(amp,t+.006);g.gain.exponentialRampToValueAtTime(.0001,t+dur);
  o.connect(g);g.connect(out);o.start(t);o.stop(t+dur+.01);
}
export function sound(type) {
  if(ac?.state!=='running')return;
  switch(type) {
    case 'ambience': if(!crowd)crowd=samples.loop('crowd/murmur-loop',{gain:.28});break;
    case 'play': samples.play('perc/whistle-short',{gain:.62}); break;
    case 'tick': samples.play('ui/countdown-tick',{gain:.52});break;
    case 'bounce': hit(163,58,.21,.39);samples.play('ball/tennis-bounce',{gain:.27,rate:.76});break;
    case 'pass': case 'steal': case 'block': hit(256,89,.105,.17,'triangle'); break;
    case 'rim': hit(720,575,.26,.08,'triangle');samples.play('crowd/ooh',{gain:.4}); break;
    case 'score': samples.play('crowd/cheer-big',{gain:.91}); break;
    case 'end': hit(146,143,.87,.08,'sawtooth');crowd?.stop(.3);crowd=null;break;
  }
}
