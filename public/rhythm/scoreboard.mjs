// All three charts share a hit line. Allocate extra score columns to a crowded
// difficulty instead of forcing the same cell size onto a group of one and 38.
export function scoreboard(groups, width, height) {
  if (!groups.length) return [];
  const gap = Math.max(6, Math.min(width*.012, 22));
  const span = Math.min(groups.length * 700, width * .96 - (groups.length - 1) * gap);
  const scale = Math.max(.64, Math.min(1.25, height/710, width/(350*groups.length)));
  const head = 48*scale;
  const y = Math.min(94, height*.14);
  const panelH = height-y-gap;
  const weights = groups.map(g => Math.sqrt(g.length));
  const total = weights.reduce((a,b)=>a+b);
  const base = span*.58/groups.length;
  let x = (width-span-gap*(groups.length-1))*.5;
  const panels = groups.map((g,i)=>{
    const w = base+span*.42*weights[i]/total;
    const desired = g.length>15 ? 104 : 135;
    const perCell = Math.min(desired, Math.max(72, height*.176));
    const cols = Math.max(1, Math.min(g.length, Math.round((w-12)/perCell)));
    const rows = Math.ceil(g.length/cols);
    const grid = {x,y,w,h:panelH,cols,rows,scale,head};
    x += w + gap;
    return grid;
  });
  const gridH = Math.min(panelH*(height<540?.44:.35), Math.max(...panels.map(p=>p.rows*(p.rows===1?58:36)*scale)));
  const trackH = panelH - head - gridH - 12*scale;
  for (const panel of panels) {
    panel.gridY = head+trackH+4*scale;
    panel.trackH = trackH;
    panel.rowH = gridH/panel.rows;
  }
  return panels;
}

// Only a live press can reveal a personal colour. Fading to zero must also
// clear any per-lane strip, even after an unusually long animation frame.
export const PRESS_SECONDS = .18;
export const fadePress = (value,dt) => Math.max(0,value - Math.max(0,dt)/PRESS_SECONDS);
export function contrastInk(hex) {
  const rgb = parseInt(hex.slice(1),16);
  const linear = byte => byte<=10 ? byte/3294.6 : ((byte/255+.055)/1.055)**2.4;
  const light = .2126*linear(rgb>>16) + .7152*linear((rgb>>8)&255) + .0722*linear(rgb&255);
  return light>.19?'#050920':'#fff';
}
