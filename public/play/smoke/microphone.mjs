import { createBlowDetector, BLOW } from '../../smoke/blow.mjs';

// Keep each capture self-contained. A permission response may arrive after
// the user has finished, hidden the page or started a different session.
export function createLoungeMic({audio, capture, session, quiet, state, sample}) {
  let active = null;
  function stop(next='off') {
    const current = active;
    if (!current) return;
    active = null;
    clearInterval(current.timer);
    for (const node of current.nodes) node.disconnect();
    for (const track of current.stream?.getTracks() || []) track.stop();
    if (current.previous && session?.type === 'play-and-record') {
      try { session.type = current.previous; } catch {}
    }
    sample(0,null);
    state(next);
  }
  async function start() {
    if (active) return;
    const run = active = { nodes:[] };
    state('asking');
    try {
      const ctx = audio();
      if (!ctx) throw new Error('Audio unavailable');
      if (session) {
        try { run.previous = session.type; session.type = 'play-and-record'; } catch {}
      }
      const stream = await capture({ audio: { echoCancellation:false, noiseSuppression:false, autoGainControl:false, channelCount:1 } });
      if (run !== active) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      run.stream = stream;
      const track = stream.getAudioTracks()[0];
      if (!track || track.readyState === 'ended') throw new Error('No live microphone');
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser(), mute = ctx.createGain();
      run.nodes.push(src,analyser,mute);
      analyser.fftSize = BLOW.frame;
      mute.gain.value = 0;
      src.connect(analyser); analyser.connect(mute).connect(ctx.destination);
      const detector = createBlowDetector(ctx.sampleRate);
      const frames = new Float32Array(analyser.fftSize);
      let last = performance.now();
      track.addEventListener('ended',()=>{ if (active === run) stop('denied'); },{once:true});
      run.timer = setInterval(()=>{
        const now = performance.now(), dt = Math.min(100,now-last);
        last = now;
        if (ctx.state !== 'running' || quiet(now)) {
          detector.reset(); sample(0,null); return;
        }
        analyser.getFloatTimeDomainData(frames);
        const o = detector.push(frames,dt);
        sample(o.on ? Math.max(.08,o.level) : 0,o.end ? {at:now,puff:o.end.puff} : null);
      },33);
      state('on');
    } catch {
      if (active === run) stop('denied');
    }
  }
  return {start,stop};
}
