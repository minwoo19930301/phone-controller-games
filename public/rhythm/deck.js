import { speaker } from '/common/sound-output.js';

// Schedule previews, full performances and seeks against the same audio clock.
// Keep only the most recent two decoded masters in memory.
export function createDeck() {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const output = ctx.createGain();
  output.gain.value = .9;
  output.connect(speaker(ctx));
  const decoded = new Map(), pending = new Map();
  let song, buffer, playing;
  function prepare(track) {
    const key = track.id;
    if (decoded.has(key)) return Promise.resolve(decoded.get(key));
    if (pending.has(key)) return pending.get(key);
    const request = new AbortController();
    const timeout = setTimeout(() => request.abort(), 35000);
    const job = fetch(new URL('./tracks/'+key+'.mp3',import.meta.url), { signal: request.signal })
      .then(r => { if (!r.ok) throw Error('Track '+r.status); return r.arrayBuffer(); })
      .then(bytes => ctx.decodeAudioData(bytes))
      .then(audio => {
        if (Math.abs(audio.duration-track.lengthSec)>.1) throw Error('Track length mismatch');
        if (decoded.size>=2) decoded.delete(decoded.keys().next().value);
        decoded.set(key,audio);
        return audio;
      })
      .finally(() => { clearTimeout(timeout); pending.delete(key); });
    pending.set(key,job);
    return job;
  }
  function source(audio,at,offset,length,preview) {
    const node = ctx.createBufferSource(), fader = ctx.createGain();
    node.buffer = audio;
    node.connect(fader).connect(output);
    const gain = preview ? .69 : .96;
    fader.gain.setValueAtTime(0,at);
    fader.gain.linearRampToValueAtTime(gain,at+(preview?.14:.003));
    if (preview) {
      fader.gain.setValueAtTime(gain,at+length-1.3);
      fader.gain.linearRampToValueAtTime(0,at+length);
    }
    node.onended = () => { node.disconnect(); fader.disconnect(); };
    node.start(at,offset,length);
    return () => {
      const now = ctx.currentTime;
      fader.gain.cancelScheduledValues(now);
      fader.gain.setTargetAtTime(0,now,.012);
      node.stop(now+.065);
    };
  }
  function preview(track) {
    let cancelled=false, stop;
    prepare(track).then(audio=>{
      if (!cancelled) stop=source(audio,ctx.currentTime,track.previewBeat*60/track.bpm,15,true);
    }).catch(()=>{}); // A failed preview is retried when the player starts.
    return () => { cancelled=true; stop?.(); };
  }
  function stop() { playing?.(); playing=null; }
  function start({at,fromBeat=0}) {
    stop();
    const offset=Math.max(0,fromBeat*60/song.bpm);
    playing=source(buffer,at,offset,Math.max(0,buffer.duration-offset),false);
  }
  return {ctx, output, resume:()=>ctx.resume(), prepare, preview, start, stop,
    load(track,audio){ song=track; buffer=audio; },
    setVolume(v,t){ output.gain.setTargetAtTime(v,ctx.currentTime,t); }};
}
