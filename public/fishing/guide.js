import {SPECIES, RARITY_NAMES, formatKg} from './logic.js';
import {t, lang} from '/common/i18n.js';

const byId = id => document.getElementById(id);
const places = {
  cover:'수초 사이', bottom:'깊은 바닥', surface:'수면 가까이', shoal:'얕은 물 무리',
  shallows:'얕은 물가', mud:'진흙 바닥', reef:'바위 근처', current:'물살이 센 곳', open:'탁 트인 물'
};
const list = Object.values(SPECIES);
const key = 'fishing-finds-v1';
export function rarityLabel(el, tier) {
  el.dataset.tier = tier;
  el.textContent = t(RARITY_NAMES[tier]);
}

export function createGuide(view, initial) {
  const dialog = byId('fishGuide'), trigger = byId('guideOpen'), tank = byId('tank');
  const rows = byId('speciesList'), records = new Map();
  const buttons = [];
  let current = 'koi', yaw, pitch, drag;
  // Best weights belong to this display. Never store player names or room IDs.
  function read() {
    try {
      const data = JSON.parse(localStorage.getItem(key) || '{}');
      for (const fish of list) {
        const w = data?.[fish.id];
        if (Number.isFinite(w) && w >= fish.min && w <= fish.max)
          records.set(fish.id, Math.max(records.get(fish.id)||0, w));
      }
    } catch { /* Private windows can keep a session collection. */ }
  }
  function refresh() {
    const count = records.size + ' / ' + list.length;
    byId('guideCount').textContent = byId('guideTotal').textContent = count;
    byId('progressBar').style.width = 100*records.size/list.length+'%';
    buttons.forEach((b,i) => {
      const w = records.get(list[i].id);
      b.classList.toggle('caught',!!w);
      b.querySelector('small').textContent = w ? formatKg(w)+' kg' : '';
    });
  }
  function record(info) {
    read();
    current = info.species;
    if ((records.get(current)||0) < info.weight) {
      records.set(current,info.weight);
      try { localStorage.setItem(key, JSON.stringify(Object.fromEntries(records))); } catch {}
    }
    refresh();
  }
  function select(index) {
    index = (index+list.length)%list.length;
    const sp = list[index];
    current = sp.id;
    yaw = -.2; pitch = .025; drag = null;
    view.setShowcase({species:current});
    byId('specimenNo').textContent = 'Nº '+String(index+1).padStart(2,'0');
    byId('specimenName').textContent = t(sp.name);
    byId('specimenLatin').textContent = lang()==='en' ? sp.name : sp.en;
    byId('specimenRange').textContent = sp.min+' – '+sp.max+' kg';
    byId('specimenSize').textContent = Math.round(sp.len(sp.min)*100)+' – '+Math.round(sp.len(sp.max)*100)+' cm';
    byId('specimenWater').textContent = t(places[sp.habitat]);
    byId('specimenBest').textContent = records.has(current) ? formatKg(records.get(current))+' kg' : t('미발견');
    rarityLabel(byId('specimenRarity'),sp.rarity);
    buttons.forEach((el,i)=>el.setAttribute('aria-current',String(i===index)));
    buttons[index].scrollIntoView({block:'nearest',inline:'nearest'});
  }
  function open() {
    if(dialog.open)return;
    if(!buttons.length) {
      for(const [i,sp] of list.entries()){
        const button = document.createElement('button');
        button.type = 'button';
        button.innerHTML = '<img alt="" width="100" height="50"><span></span><small></small>';
        button.firstChild.src = './portraits/'+sp.id+'.webp';
        button.querySelector('span').textContent=t(sp.name);
        button.dataset.species=sp.id;
        button.onclick=()=>select(i);
        rows.append(button); buttons.push(button);
      }
    }
    read(); refresh();
    document.body.classList.add('browsing');
    dialog.showModal();
    select(list.findIndex(sp=>sp.id===current));
  }
  function close() {
    if(!dialog.open)return;
    dialog.close();
    document.body.classList.remove('browsing');
    drag=null;
    view.setShowcase(null);
  }
  const turn = delta => select(list.findIndex(sp=>sp.id===current)+delta);
  trigger.onclick = open;
  byId('guideBack').onclick = close;
  byId('guidePrev').onclick = ()=>turn(-1);
  byId('guideNext').onclick = ()=>turn(1);
  dialog.oncancel = e=>{e.preventDefault();close();};
  dialog.onkeydown = e=>{
    e.stopPropagation();
    if(e.key==='ArrowRight'||e.key==='ArrowLeft') {
      e.preventDefault();turn(e.key==='ArrowRight'?1:-1);
    }
  };
  tank.onpointerdown = e=>{
    if(e.button!==0 || drag || e.target.closest('button'))return;
    tank.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,yaw,pitch};
  };
  tank.onlostpointercapture=()=>{ drag=null; };
  tank.onpointermove=e=>{
    if(drag?.id!==e.pointerId)return;
    yaw=drag.yaw+(e.clientX-drag.x)*6/tank.clientWidth;
    pitch=Math.max(-1.1,Math.min(1.1,drag.pitch+(e.clientY-drag.y)*3/tank.clientHeight));
  };
  const rect={book:true};
  function inset() {
    const r=tank.getBoundingClientRect();
    return Object.assign(rect,{x:r.left,y:r.top,w:r.width,h:r.height,yaw,pitch});
  }
  read();refresh();
  if (Object.hasOwn(SPECIES,initial)) {
    current=initial;
    open();
  }
  return {get open(){return dialog.open;}, close, record, inset};
}
