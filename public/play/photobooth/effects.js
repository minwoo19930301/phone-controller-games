// Original vector props. One compositor serves the local mirror, room thumbnails
// and full JPEG. Positions are fractions of the uncropped, mirrored source.
import { register, t, lang } from '/common/i18n.js';

const words = [
  ['필터와 소품', 'Filters & props', 'フィルターと小物', '滤镜和道具'],
  ['소품','Props','小物','道具'], ['색감','Tones','色味','色调'], ['장식','Decor','飾り','装饰'],
  ['모자','Hat','帽子','帽子'], ['콧수염','Moustache','ひげ','胡子'], ['선글라스','Shades','サングラス','墨镜'],
  ['고양이 귀','Cat ears','猫耳','猫耳'], ['왕관','Crown','王冠','皇冠'], ['홍조','Blush','ほっぺ','腮红'],
  ['복숭아','Peach','ピーチ','蜜桃'], ['라벤더','Lavender','ラベンダー','薰衣草'], ['흑백','Mono','白黒','黑白'],
  ['빈티지','Vintage','レトロ','复古'], ['민트','Mint','ミント','薄荷'],
  ['반짝이','Sparkles','きらきら','星光'], ['하트','Hearts','ハート','桃心'], ['꽃비','Petals','花びら','花雨'],
  ['빛샘','Light leak','光漏れ','漏光'], ['비네트','Vignette','周辺減光','暗角'],
  ['효과 초기화','Reset effects','効果をリセット','重置特效'], ['효과 닫기','Close effects','閉じる','关闭特效'],
  ['소품 크기','Prop size','小物の大きさ','道具大小'], ['끌어서 이동','Drag to move','ドラッグで移動','拖动调整位置'],
  ['여러 개를 함께 쓸 수 있어요','Mix and match effects','いくつでも重ねられます','可叠加多个效果'],
  ['예시','Sample','見本','示例']
];
register(Object.fromEntries(['en', 'ja', 'zh'].map((lang, i) => [lang, Object.fromEntries(words.map(row => [row[0], row[i + 1]]))])));

const clamp = (x, min, max) => Math.min(max, Math.max(min, x));
const groups = ['소품', '색감', '장식'];
// Position relative to the centre and short edge of the source.
const props = {
  hat: ['모자', -.315, .54, .60],
  moustache: ['콧수염', .064, .25, .36],
  glasses: ['선글라스', -.059, .49, .34],
  cat: ['고양이 귀', -.29, .52, .39],
  crown: ['왕관', -.34, .36, .62],
  blush: ['홍조', .022, .43, .21]
};
const tones = {
  peach: ['복숭아', 'screen', '#ff986e', .26],
  lilac: ['라벤더', 'soft-light', '#bb66ff', .62],
  mono: ['흑백', 'saturation', '#999999', 1],
  vintage: ['빈티지', 'multiply', '#ffce85', .41],
  mint: ['민트', 'screen', '#6af5d7', .23]
};
const decor = { stars: ['반짝이'], hearts: ['하트'], petals: ['꽃비'], leak: ['빛샘'], vignette: ['비네트'] };
const sets = [props, tones, decor];

function fill(g, path, color, line, thickness = 2) {
  const p = new Path2D(path);
  g.fillStyle = color;
  g.fill(p);
  if (line) { g.lineJoin = 'round'; g.lineWidth = thickness; g.strokeStyle = line; g.stroke(p); }
}
function oval(g, x, y, w, h, color) {
  g.fillStyle = color;
  g.beginPath();
  g.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
  g.fill();
}
const star = 'M0 -13 Q1 -2 10 0 Q1 2 0 13 Q-1 2 -10 0 Q-1 -2 0 -13';
const heart = 'M0 9 C-19 -2 -6 -15 0 -6 C6 -15 19 -2 0 9';
function prop(g, key, x, y, width, squash = 1) {
  g.save();
  g.translate(x, y);
  g.scale(width / 100, width / 100 * squash);
  const ink = '#34192e';
  if (key === 'hat') {
    g.rotate(-.08);
    oval(g, 0, 17, 49, 10, ink);
    fill(g, 'M-32 13 L-29 -16 Q-28 -28 0 -27 Q28 -28 29 -16 L32 13 Q0 25 -32 13', '#ff666b', ink);
    fill(g, 'M-31 0 Q0 9 31 0 L32 13 Q0 22 -32 13Z', '#9c243d', ink, 1);
    fill(g, 'M-49 14 Q0 24 49 14 Q47 26 0 25 Q-47 26 -49 14', '#ffab75', ink);
    fill(g, 'M-24 -11 Q-23 -22 -8 -21 Q-17 -16 -24 -11', '#ffdac0');
    g.translate(16, 8); g.scale(.88, .88);
    fill(g, heart, '#ffe889', ink);
  } else if (key === 'crown') {
    fill(g, 'M-41 19 L-48 -19 -21 -4 0 -26 21 -4 48 -19 41 19 Q0 28 -41 19Z', '#ffca4a', ink, 3);
    fill(g, 'M-40 9 Q0 16 40 9 L40 18 Q0 26 -40 18Z', '#ff9760');
    for (const [x,y] of [[-46,-19],[0,-24],[46,-19]]) oval(g,x,y,5,5,'#ffeb98');
    fill(g, heart, '#fa4474', '#fff4ad');
  } else if (key === 'glasses') {
    fill(g, 'M-48 -10 Q-24 -18 0 -9 Q24 -18 48 -10 L45 4 Q43 16 29 16 Q12 18 7 4 Q0 -7 -7 4 Q-12 18 -29 16 Q-43 16 -45 4Z', ink, '#ffbf80', 2.5);
    for (const d of [-25,25]) {
      g.save(); g.translate(d,0);
      fill(g, 'M-17 -6 Q0 -12 17 -6 Q11 13 0 12 Q-13 13 -17 -6', '#251f48');
      fill(g, 'M-15 -5 L-3 -8 -12 4Z M1 -8 L5 -7 -9 8 -10 6Z', '#82caff');
      g.restore();
    }
  } else {
    for (const side of [1, -1]) {
      g.save(); g.scale(side, 1);
      if (key === 'moustache') {
        fill(g, 'M-1 -9 C13 -25 25 9 38 0 Q47 -4 42 -12 C58 -4 44 15 26 15 Q7 15 -1 4Z', '#42213b', '#220f21', 2.3);
        fill(g, 'M4 -7 Q9 -16 22 -3 Q12 -8 4 -7', '#ae6372');
      } else if (key === 'cat') {
        fill(g, 'M11 5 Q29 -20 43 -20 Q51 -9 46 18 Q30 5 11 5', '#392d49', '#fff2df');
        fill(g, 'M22 2 Q36 -12 41 -12 L42 10Z', '#ff87ac');
        oval(g, 38,-5,2,2,'#ffdec6');
      } else {
        oval(g, 34,0,16,9,'#ff537a80');
        fill(g, 'M26 4 L28 -4 31 -4 29 4Z M34 4 L36 -4 39 -4 37 4Z', '#ffd0c8');
      }
      g.restore();
    }
  }
  g.restore();
}

function layer(g, id, w, h) {
  g.save();
  if (tones[id]) {
    const [, blend, color, opacity] = tones[id];
    g.globalCompositeOperation = blend;
    g.globalAlpha = opacity;
    g.fillStyle = color;
    g.fillRect(0, 0, w, h);
  } else if (id === 'leak' || id === 'vignette') {
    const light = id === 'leak';
    const grad = g.createRadialGradient(light ? 0 : w/2, light ? h : h/2, 0, light ? 0 : w/2, light ? h : h/2, Math.hypot(w,h)*.55);
    grad.addColorStop(0, light ? '#ffdc8ae5' : '#18082600');
    grad.addColorStop(.52, light ? '#ff4e6240' : '#18082605');
    grad.addColorStop(1, light ? '#ff475200' : '#180826cc');
    g.fillStyle = grad; g.fillRect(0,0,w,h);
  } else {
    const m = Math.min(w,h);
    for (let i = 0; i < 14; i++) {
      const a = i * Math.PI / 7 + (id === 'hearts' ? .21 : id === 'stars' ? 0 : -.16);
      const r = .43 + .035 * Math.sin(7 * i);
      g.save();
      g.translate(w * (.5 + Math.cos(a)*r), h * (.5 + Math.sin(a)*r));
      g.rotate(Math.sin(i) * .65);
      const k = m / 300 * (i%3 === 0 ? 1.28 : .63);
      g.scale(k,k);
      if (id === 'stars') fill(g, star, i%2 ? '#fff4a7' : '#fff', '#ffda70', .8);
      else if (id === 'hearts') fill(g, heart, i%2 ? '#ff628d' : '#ffa1be', '#fff0df', 1.5);
      else {
        for (let j=0;j<5;j++) { g.rotate(Math.PI * .4); oval(g,0,6,4,6,'#ffe1ee'); }
        oval(g,0,0,3,3,'#ffc333');
      }
      g.restore();
    }
  }
  g.restore();
}

function tile(canvas, id) {
  const g = canvas.getContext('2d');
  const w = canvas.width = 120, h = canvas.height = 84;
  if (props[id]) prop(g, id, w/2,h/2,102);
  else {
    const bg = g.createLinearGradient(0,0,w,h);
    bg.addColorStop(0, '#7d88df'); bg.addColorStop(1, '#fec6a1');
    g.fillStyle = bg; g.fillRect(0,0,w,h);
    oval(g,40,34,16,16,'#ffeabb');
    fill(g, 'M0 65L26 53 53 69 90 39 120 64V84H0Z','#664965');
    layer(g, id, w,h);
  }
}

// Files are chosen in the native camera app. This illustrated stand-in lets
// players place props beforehand without opening a second camera stream.
function samplePortrait() {
  const c = document.createElement('canvas');
  c.width = 480; c.height = 640;
  const g = c.getContext('2d');
  g.fillStyle = '#c6b6ef'; g.fillRect(0,0,480,640);
  oval(g,240,600,210,180,'#665ba1');
  oval(g,240,272,135,155,'#492736');
  oval(g,240,300,112,137,'#ffdbb7');
  fill(g,'M116 254Q120 130 232 128Q379 142 357 269Q294 247 240 192Q195 246 116 254','#492736');
  for (const x of [184,296]) oval(g,x,292,11,16,'#34182b');
  fill(g, 'M205 376 Q240 389 275 376 Q240 422 205 376', '#b54566');
  return c;
}

// Source-space units use the shorter edge as 1.0. Transform after centre
// cropping so a sticker stays over the same point as the cut ratio changes.
function geometry(w, h, sw, sh) {
  return { w, h, unit: Math.min(sw, sh) * Math.max(w / sw, h / sh) };
}
export function createEffects() {
  const $ = id => document.getElementById(id);
  const panel = document.createElement('div');
  panel.className = 'fx-panel';
  if (['ko','en','ja','zh'].includes(lang())) panel.translate = false;
  panel.hidden = true;
  panel.innerHTML = `
    <div class="fx-tools">
      <button id="fxToggle" aria-expanded="false" aria-controls="fxBody">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 1Q10 11 18 12Q10 13 9 23Q8 13 0 12Q8 11 9 1M19 0Q20 5 24 6Q20 7 19 12Q18 7 14 6Q18 5 19 0"/></svg>
        <span>${t('필터와 소품')}</span><b id="fxCount"></b>
      </button>
      <div class="fx-tabs">${groups.map((label, i)=>`<button data-fx-tab="${i}">${t(label)}</button>`).join('')}</div>
      <button id="fxClear" aria-label="${t('효과 초기화')}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10a8 8 0 1 1 1 7M4 4v6h6"/></svg></button>
    </div>
    <div id="fxBody" hidden>
      <div class="fx-shelf"></div>
      <div class="fx-adjust">
        <label for="fxSize"></label>
        <input id="fxSize" aria-label="${t('소품 크기')}" type="range" min="35" max="200" value="100" step="1">
        <span>${t('끌어서 이동')}</span>
      </div>
      <p class="fx-tip">${t('여러 개를 함께 쓸 수 있어요')}</p>
    </div>`;
  $('camCard').after(panel);
  const shelf = panel.querySelector('.fx-shelf');
  const adjust = panel.querySelector('.fx-adjust');
  const mirror = document.createElement('canvas');
  mirror.id = 'fxMirror';
  mirror.hidden = true;
  const sample = samplePortrait();
  const active = new Set();
  const manual = new Map();
  let current = null, tab = 0, opened = false;
  let box, source, fileMode = false, previewFrame = 0, lastFrame = 0, geo;
  let drag = null, face = null, detecting = false, lastDetection = 0, detector;
  const editing = () => opened && !panel.hidden;
  function position(id, frame = geo) {
    const [, y, width, ratio] = props[id];
    const p = face ? { x: face.x, y: face.y + (y + .06) * face.scale, scale: face.scale } : { x: 0, y, scale: 1 };
    if (!frame) return manual.get(id) || p;
    const limitX = .477 * frame.w / frame.unit;
    const limitY = .477 * frame.h / frame.unit;
    if (manual.has(id)) {
      const m = manual.get(id);
      return { ...m, x: clamp(m.x, -limitX, limitX), y: clamp(m.y, -limitY, limitY) };
    }
    // A landscape cut removes the top of a portrait. Reserve the eye line,
    // then fit the entire headpiece between it and the top of this crop.
    const isHeadwear = id === 'hat' || id === 'cat' || id === 'crown';
    const eyeLine = (face?.y ?? -.059) - .10 * p.scale;
    const lower = isHeadwear ? Math.max(-limitY * .56, eyeLine) : limitY;
    const available = lower + limitY;
    p.squash = isHeadwear ? clamp(available / (p.scale * width * ratio), .76, 1) : 1;
    p.scale = Math.min(p.scale, 2 * limitX / width, available / (width * ratio * p.squash));
    const halfWidth = width * p.scale / 2;
    const halfHeight = halfWidth * ratio * p.squash;
    p.x = clamp(p.x, -limitX + halfWidth, limitX - halfWidth);
    p.y = clamp(p.y, -limitY + halfHeight, lower - halfHeight);
    return p;
  }
  // Native, on-device tracking only. Manual placement always wins.
  function track(now, sw, sh) {
    if (detecting || now - lastDetection < 300 || !window.FaceDetector || detector === null ||
        !(source instanceof HTMLVideoElement) || ![...active].some(id => props[id] && !manual.has(id))) return;
    const video = source;
    lastDetection = now;
    detecting = true;
    (async () => {
      try {
        detector ??= new FaceDetector({ fastMode: true, maxDetectedFaces: 1 });
        const [hit] = await detector.detect(video);
        if (!hit || source !== video || fileMode) return;
        const r = hit.boundingBox, m = Math.min(sw,sh);
        const x = (sw/2 - r.x - r.width/2) / m;
        const y = (r.y + .4 * r.height - sh/2) / m;
        const scale = clamp(r.width / m / .46, .35, 2);
        if (face) {
          face.x += .6*(x-face.x); face.y += .6*(y-face.y); face.scale += .5*(scale-face.scale);
        } else face = { x,y,scale };
      } catch { detector = null; }
      finally { detecting = false; }
    })();
  }

  function render(canvas, sw, sh) {
    if (!active.size) return canvas;
    const g = canvas.getContext('2d');
    const frame = geometry(canvas.width, canvas.height, sw, sh);
    const { w,h,unit } = frame;
    g.save();
    g.resetTransform();
    for (const id of active) if (tones[id]) layer(g,id,w,h);
    for (const id of active) if (decor[id]) layer(g,id,w,h);
    for (const id of active) if (props[id]) {
      const p = position(id, frame);
      prop(g,id, w/2 + p.x*unit, h/2 + p.y*unit, unit*props[id][2]*p.scale, p.squash);
    }
    g.restore();
    return canvas;
  }
  function draw(now) {
    previewFrame = 0;
    const standIn = fileMode && editing();
    const src = standIn ? sample : source;
    mirror.hidden = !src || panel.hidden || (!active.size && !standIn);
    if (mirror.hidden) return;
    if (!standIn) previewFrame = requestAnimationFrame(draw);
    if (now && now - lastFrame < 40) return;
    const video = src instanceof HTMLVideoElement;
    const sw = video ? src.videoWidth : src.width, sh = video ? src.videoHeight : src.height;
    const w = box.clientWidth, h = box.clientHeight;
    if (!w || !h || !sw || !sh || (video && src.readyState < 2)) return;
    if (now) { lastFrame = now; track(now, sw, sh); }
    const dpr = Math.min(devicePixelRatio || 1, 720 / Math.max(w,h));
    const width = Math.round(w*dpr), height = Math.round(h*dpr);
    if (mirror.width !== width || mirror.height !== height) { mirror.width = width; mirror.height = height; }
    geo = geometry(w,h,sw,sh);
    if (current && editing() && !manual.has(current)) {
      const scale = Math.round(position(current).scale*100);
      if (Number($('fxSize').value) !== scale) $('fxSize').value = scale;
    }
    const g = mirror.getContext('2d');
    g.setTransform(video ? -1 : 1, 0, 0, 1, video ? width : 0, 0);
    const k = Math.max(width/sw, height/sh);
    g.drawImage(src,(width-sw*k)/2,(height-sh*k)/2,sw*k,sh*k);
    render(mirror,sw,sh);
  }
  function repaint() {
    cancelAnimationFrame(previewFrame);
    draw(0);
  }
  const observer = new ResizeObserver(repaint);
  function mount(next, src, file = false) {
    if (next !== box) {
      observer.disconnect();
      box = next;
      observer.observe(box);
      box.dataset.fxSample = t('예시');
      box.appendChild(mirror);
    }
    if (src !== source) face = null;
    source = src;
    fileMode = file;
    refresh();
  }
  function refresh() {
    const open = editing();
    const lobby = panel.parentNode === $('wScroll');
    panel.classList.toggle('fx-open', open);
    $('wScroll').classList.toggle('fx-editing', open && lobby);
    $('vShoot').classList.toggle('fx-editing', open && !lobby);
    $('camBoxWait').classList.toggle('fx-example', open && fileMode && lobby);
    $('camFrame').classList.toggle('fx-example', open && fileMode && !lobby);
    $('fxToggle').setAttribute('aria-expanded', String(open));
    $('fxToggle').setAttribute('aria-label', t(open ? '효과 닫기' : '필터와 소품'));
    $('fxBody').hidden = !open;
    $('fxCount').textContent = active.size || '';
    $('fxClear').disabled = !active.size;
    for (const button of panel.querySelectorAll('[data-fx-tab]')) {
      const i = Number(button.dataset.fxTab);
      button.setAttribute('aria-pressed', String(i === tab));
      button.classList.toggle('fx-used', Object.keys(sets[i]).some(k => active.has(k)));
    }
    for (const b of shelf.children) b.setAttribute('aria-pressed', String(active.has(b.dataset.fx)));
    adjust.hidden = !current;
    panel.querySelector('.fx-tip').hidden = Boolean(current);
    mirror.classList.toggle('fx-drag', open && Boolean(current));
    if (current) {
      $('fxSize').value = Math.round(position(current).scale*100);
      adjust.querySelector('label').textContent = t(props[current][0]);
    }
    repaint();
  }
  function setTab(i) {
    tab = i;
    shelf.innerHTML = Object.entries(sets[i]).map(([id, [label]]) =>
      `<button data-fx="${id}"><canvas aria-hidden="true"></canvas><span>${t(label)}</span></button>`).join('');
    for (const btn of shelf.children) tile(btn.firstChild,btn.dataset.fx);
    shelf.scrollLeft = 0;
    refresh();
  }
  function setPage(page) {
    const show = page === 'shoot' || page === 'lobby';
    const parent = page === 'shoot' ? $('vShoot') : $('wScroll');
    if (panel.hidden === !show && (!show || parent === panel.parentNode)) return;
    if (!show || parent !== panel.parentNode) opened = false;
    panel.hidden = !show;
    if (show) {
      if (page === 'shoot') $('sStage').after(panel);
      else $('camCard').after(panel);
    }
    refresh();
  }
  $('fxToggle').onclick = () => {
    opened = !opened;
    if (opened) $('wScroll').scrollTop = 0;
    refresh();
  };
  $('fxClear').onclick = () => { active.clear(); manual.clear(); current = null; refresh(); };
  for (const b of panel.querySelectorAll('[data-fx-tab]')) b.onclick = () => setTab(Number(b.dataset.fxTab));
  shelf.onclick = e => {
    const id = e.target.closest('[data-fx]')?.dataset.fx;
    if (!id) return;
    if (active.has(id)) {
      active.delete(id);
      if (current === id) current = [...active].reverse().find(key => props[key]);
    } else {
      active.add(id);
      if (props[id]) current = id;
    }
    refresh();
  };
  $('fxSize').oninput = e => {
    if (current) manual.set(current,{ ...position(current), scale: Number(e.target.value) / 100 });
    repaint();
  };
  mirror.addEventListener('pointerdown', e => {
    if (!current || !geo || drag) return;
    e.preventDefault();
    const rect = mirror.getBoundingClientRect();
    const unit = geo.unit * rect.width / geo.w;
    const x = (e.clientX - rect.left - rect.width/2) / unit, y = (e.clientY - rect.top - rect.height/2) / unit;
    for (const key of [...active].reverse()) {
      if (!props[key]) continue;
      const p = position(key), w = props[key][2] * p.scale;
      if (Math.abs(p.x-x) <= w/2 && Math.abs(p.y-y) <= Math.max(12/unit, w * props[key][3] / 2)) {
        current = key; break;
      }
    }
    drag = { pointer: e.pointerId, key: current, start: position(current), x: e.clientX, y: e.clientY, unit, rect };
    mirror.setPointerCapture(e.pointerId);
    refresh();
  });
  mirror.addEventListener('pointermove', e => {
    if (drag?.pointer !== e.pointerId) return;
    const { key,start,x,y,unit,rect } = drag;
    const lx = rect.width * .46 / unit, ly = rect.height * .46 / unit;
    manual.set(key, { ...start, x: clamp(start.x+(e.clientX-x)/unit,-lx,lx), y: clamp(start.y+(e.clientY-y)/unit,-ly,ly) });
    repaint();
  });
  mirror.addEventListener('lostpointercapture', () => { drag = null; });
  setTab(0);
  return { mount, render, setPage };
}
