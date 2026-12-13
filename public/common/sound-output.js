// Per-tab monitor bus. Do not suspend the musical clock or the separate recording path.
// Each browser tab chooses its own monitor state. Never persist test settings.
let enabled = new URLSearchParams(globalThis.location?.search || '').get('mute') !== '1';
const monitors = new Map();
const media = new Set();
export const soundEnabled = () => enabled;
export function speaker(ctx) {
  if (typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext) return ctx.destination;
  if (!monitors.has(ctx)) {
    const output = ctx.createGain();
    output.gain.value = enabled ? 1 : 0;
    output.connect(ctx.destination);
    monitors.set(ctx, output);
    ctx.addEventListener?.('statechange', () => {
      if (ctx.state === 'closed') monitors.delete(ctx);
    });
  }
  return monitors.get(ctx);
}
export function monitorElement(player) {
  media.add(player);
  player.controls = enabled;
  player.muted = !enabled;
  player.addEventListener('volumechange', () => { if (!enabled && !player.muted) player.muted = true; });
}
function button() {
  const css = document.createElement('style');
  css.textContent = 'html[data-pcg-muted] :is(.sound-chip,#soundChip,#sndChip,#sfxChip,#sound.sound){display:none!important}';
  document.head.appendChild(css);
  const b = document.createElement('button');
  b.id = 'pcg-sound'; b.type = 'button';
  b.dataset.i18n = 'off';
  b.style.cssText = 'position:fixed;z-index:99999;right:max(12px,env(safe-area-inset-right));bottom:max(12px,env(safe-area-inset-bottom));width:38px;height:38px;min-width:0;min-height:0;margin:0;padding:8px;border-radius:50%;border:1px solid #ffffff50;background:#061321c9;color:white;backdrop-filter:blur(9px);display:grid;place-items:center;cursor:pointer;touch-action:manipulation;box-shadow:0 2px 16px #09131a33';
  const paint = () => {
    document.documentElement.toggleAttribute('data-pcg-muted', !enabled);
    const labels = { ko:['소리 켜기','소리 끄기'], en:['Enable sound','Mute'], ja:['音をオン','消音'], zh:['开启声音','静音'] };
    b.title = (labels[document.documentElement.lang.slice(0,2)] || labels.en)[Number(enabled)];
    b.setAttribute('aria-label', b.title); b.setAttribute('aria-pressed', String(enabled));
    b.innerHTML = '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9h4l5-4v14l-5-4H3z"/><path d="'+(enabled?'M16 8q4 4 0 8M19 5q7 7 0 14':'M16 10l5 5m0-5-5 5')+'"/></svg>';
  };
  b.addEventListener('pointerdown',e=>e.stopPropagation());
  b.addEventListener('click',e=>{
    e.stopPropagation();
    enabled=!enabled;
    for(const [ctx,output] of monitors){
      if(enabled && ctx.state==='suspended')ctx.resume().catch(()=>{});
      output.gain.value=enabled?1:0;
    }
    for(const player of media) {
      player.muted=!enabled;
      player.controls=enabled;
      if(!enabled)player.pause();
    }
    if(!enabled)window.speechSynthesis?.cancel();
    paint();
    window.dispatchEvent(new CustomEvent('pcg-sound-change',{detail:enabled}));
  });
  paint();document.body.appendChild(b);
}
if(typeof document!=='undefined' && document.createElement && document.body?.appendChild){
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',button,{once:true});
  else button();
}
