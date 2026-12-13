// Per-tab monitor bus. Do not suspend the musical clock or the separate recording path.
// Each browser tab chooses its own monitor state. Never persist test settings.
let enabled = new URLSearchParams(globalThis.location?.search || '').get('mute') !== '1';
const monitors = new Map();
const media = new Set();
export const soundEnabled = () => enabled;
let paint = () => {};
const pending = ctx => ctx.state === 'suspended' || ctx.state === 'interrupted';
function locked() {
  return enabled && [...monitors.keys()].some(pending);
}
function resumeAll() {
  if (!enabled) return;
  for (const ctx of monitors.keys()) {
    if (pending(ctx)) ctx.resume().catch(() => {});
  }
}
// A gesture can unlock audio asynchronously. Never replay stale round cues later.
export function whenSoundReady(ctx, play) {
  if (!enabled || !ctx) return;
  if (ctx.state === 'running') return play();
  if (!pending(ctx)) return;
  const deadline = performance.now() + 300;
  const cleanup = () => ctx.removeEventListener('statechange', check);
  function check() {
    if (pending(ctx)) return;
    clearTimeout(timer);
    cleanup();
    if (enabled && ctx.state === 'running' && performance.now() < deadline) play();
  }
  const timer = setTimeout(cleanup, 300);
  ctx.addEventListener('statechange', check);
}

export function speaker(ctx) {
  if (typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext) return ctx.destination;
  if (!monitors.has(ctx)) {
    const output = ctx.createGain();
    output.gain.value = enabled ? 1 : 0;
    output.connect(ctx.destination);
    monitors.set(ctx, output);
    ctx.addEventListener?.('statechange', () => {
      if (ctx.state === 'closed') monitors.delete(ctx);
      paint();
    });
    paint();
  }
  return monitors.get(ctx);
}
export function monitorElement(player) {
  media.add(player);
  player.controls = enabled;
  player.muted = !enabled;
  player.addEventListener('volumechange', () => { if (!enabled && !player.muted) player.muted = true; });
}
// Use the game's existing output. Some phone controllers only have haptics.
function acknowledge() {
  if (!enabled) return;
  const contexts = [...monitors.keys()];
  let ctx = contexts.find(c => c.state === 'running') || contexts.find(pending);
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { ctx = new AC(); speaker(ctx); } catch { return; }
    if (pending(ctx)) ctx.resume().catch(() => {});
  }
  whenSoundReady(ctx, () => {
    const t = ctx.currentTime;
    for (const [hz, delay] of [[523,0],[784,.052]]) {
      const osc = ctx.createOscillator(), g = ctx.createGain(), at = t + delay;
      osc.frequency.value = hz;
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(.055, at + .005);
      g.gain.exponentialRampToValueAtTime(.0001, at + .114);
      osc.connect(g).connect(speaker(ctx));
      osc.start(at);
      osc.stop(at + .12);
    }
  });
}
const confirmations = new WeakSet();
function gesture(e) {
  if (!enabled || e.repeat || e.target?.closest?.('#pcg-sound')) return;
  resumeAll();
  if (e.type === 'click' && e.target?.closest?.(':is(#btnStart,#btnReady,#btnGo,#ready,#start,#keyboard,#againBtn,#demo):not(:disabled,[aria-pressed="true"])')) confirmations.add(e);
}
function button() {
  const css = document.createElement('style');
  css.textContent = 'html:is([data-pcg-muted],[data-pcg-locked]) :is(.sound-chip,#soundChip,#sndChip,#sfxChip,#sound.sound){display:none!important}';
  document.head.appendChild(css);
  const b = document.createElement('button');
  b.id = 'pcg-sound'; b.type = 'button';
  b.dataset.i18n = 'off';
  b.style.cssText = 'position:fixed;z-index:99999;right:max(12px,env(safe-area-inset-right));bottom:max(12px,env(safe-area-inset-bottom));width:38px;height:38px;min-width:0;min-height:0;margin:0;padding:8px;border-radius:20px;border:1px solid #ffffff50;background:#061321c9;color:white;backdrop-filter:blur(9px);display:flex;align-items:center;justify-content:center;gap:6px;white-space:nowrap;font:bold 13px/1.2 system-ui;cursor:pointer;touch-action:manipulation;box-shadow:0 2px 16px #09131a33';
  for (const event of ['pointerdown','pointerup','touchend','keydown','click']) {
    window.addEventListener(event, gesture, {capture:true, passive:true});
  }
  // Run after the game has had a chance to create its audio graph in its own click handler.
  window.addEventListener('click', e => { if (confirmations.has(e)) acknowledge(); });
  window.addEventListener('pageshow', resumeAll);
  window.addEventListener('pcg-room-audio', e => {
    if (document.hidden) return;
    resumeAll();
    if (e.detail?.countdown) acknowledge();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) resumeAll(); });
  let last = '', unlocking = false, release;
  paint = () => {
    const blocked = unlocking || locked(), active = enabled && !blocked;
    const key = [enabled,blocked,document.documentElement.lang].join();
    if (last === key) return;
    last = key;
    b.toggleAttribute('data-locked', blocked);
    document.documentElement.toggleAttribute('data-pcg-locked', blocked);
    b.style.width = blocked ? 'auto' : '38px';
    document.documentElement.toggleAttribute('data-pcg-muted', !enabled);
    const labels = { ko:['소리 켜기','소리 끄기'], en:['Enable sound','Mute'], ja:['音をオン','消音'], zh:['开启声音','静音'] };
    b.title = (labels[document.documentElement.lang.slice(0,2)] || labels.en)[Number(active)];
    b.setAttribute('aria-label', b.title); b.setAttribute('aria-pressed', String(active));
    b.innerHTML = '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9h4l5-4v14l-5-4H3z"/><path d="'+(active?'M16 8q4 4 0 8M19 5q7 7 0 14':'M16 10l5 5m0-5-5 5')+'"/></svg>';
    if (blocked) b.append(b.title);
  };
  // Some games resume audio on pointerdown. Preserve the original action and
  // the hit area until click, even if statechange arrives between down and up.
  function hold() {
    clearTimeout(release);
    unlocking = b.hasAttribute('data-locked');
  }
  function cancel() { unlocking = false; paint(); }
  function end() { if (unlocking) release = setTimeout(cancel, 450); }
  b.addEventListener('pointerdown', e => { hold(); e.stopPropagation(); });
  b.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') hold(); });
  b.addEventListener('pointercancel', cancel);
  window.addEventListener('pointerup', end, true);
  window.addEventListener('keyup', end, true);
  window.addEventListener('blur', cancel);
  b.addEventListener('click',e=>{
    e.stopPropagation();
    clearTimeout(release);
    enabled=unlocking || locked() || !enabled;
    unlocking=false;
    resumeAll();
    for(const output of monitors.values()){
      output.gain.value=enabled?1:0;
    }
    for(const player of media) {
      player.muted=!enabled;
      player.controls=enabled;
      if(!enabled)player.pause();
    }
    if(!enabled)window.speechSynthesis?.cancel();
    paint();
    if(enabled) acknowledge();
    window.dispatchEvent(new CustomEvent('pcg-sound-change',{detail:enabled}));
  });
  paint();document.body.appendChild(b);
}
if(typeof document!=='undefined' && document.createElement && document.body?.appendChild){
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',button,{once:true});
  else button();
}
