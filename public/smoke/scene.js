// 라운지 그리기: 사진 배경, 담배 든 손(사람마다), 불씨, 연기(GPU 입자), 천장 아래 옅은 안개.
// 좌표는 1920×1080 설계 좌표(y 아래)입니다. 화면 비율이 달라도 아래쪽(손)이 잘리지 않게 맞춥니다.
import * as THREE from 'three';

export const W = 1920, H = 1080;
const HANDS = [
  { tip: [0.152, 0.187], end: [0.263, 0.326] },
  { tip: [0.218, 0.098], end: [0.357, 0.258] },
  { tip: [0.147, 0.070], end: [0.305, 0.209] },
  { tip: [0.218, 0.092], end: [0.348, 0.242] }
];
const k = W / 1672; // 배경 사진(1672×941) → 설계 좌표
export const FAN = { x: 1420 * k, y: 140 * k };
export const TRAY = { x: 1022 * k, y: 500 * k };
const LAMPS = [[215, 205], [494, 325], [1453, 345], [1330, 140]].map(([x, y]) => new THREE.Vector2(x * k, y * k));
const BLINK = [[960, 292], [1018, 297], [728, 355], [800, 383], [673, 379]];
const MAXP = 9000;

function canvasTex(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
// 이어 붙여도 티 안 나는 잡음 무늬(R: 큰 결, G: 잔결)
function noiseTex() {
  return canvasTex(256, (g, n) => {
    const img = g.createImageData(n, n);
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const layer = (cells) => { const v = Array.from({ length: cells * cells }, rnd); return (x, y) => { const fx = x / n * cells, fy = y / n * cells, ix = fx | 0, iy = fy | 0; let tx = fx - ix, ty = fy - iy; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty); const a = (i, j) => v[((iy + j) % cells) * cells + (ix + i) % cells]; return (a(0, 0) * (1 - tx) + a(1, 0) * tx) * (1 - ty) + (a(0, 1) * (1 - tx) + a(1, 1) * tx) * ty; }; };
    const l = [4, 8, 16, 32, 64].map(layer), m = [12, 24, 48].map(layer);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = (y * n + x) * 4;
      img.data[i] = 255 * (l[0](x, y) * 0.45 + l[1](x, y) * 0.27 + l[2](x, y) * 0.16 + l[3](x, y) * 0.08 + l[4](x, y) * 0.04);
      img.data[i + 1] = 255 * (m[0](x, y) * 0.55 + m[1](x, y) * 0.3 + m[2](x, y) * 0.15);
      img.data[i + 2] = 0; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  });
}
const glowTex = () => canvasTex(64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.25, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });

const LIGHT = `uniform vec2 uLamps[4];
vec3 lampLight(vec2 p){ float l=0.; for(int i=0;i<4;i++){ vec2 d=(p-uLamps[i]-vec2(0.,120.))*vec2(1./300.,1./380.); l+=exp(-dot(d,d)); }
  return mix(vec3(.55,.58,.66), vec3(1.,.86,.66), clamp(l,0.,1.)) * (.82+.35*clamp(l,0.,1.2)); }`;

export async function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.autoClear = false;
  const cam = new THREE.OrthographicCamera(0, W, 0, H, -10, 10);
  cam.position.z = 5;
  const loader = new THREE.TextureLoader();
  const load = (u) => loader.loadAsync(u).then((t) => { t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.anisotropy = 4; return t; });
  const [plate, ...handTex] = await Promise.all(['img/lounge.webp', 'img/hand1.webp', 'img/hand2.webp', 'img/hand3.webp', 'img/hand4.webp'].map(load));
  const noise = noiseTex(), glow = glowTex();
  const view = { x0: 0, y0: 0, s: 1 }; // 설계 좌표 → CSS 픽셀

  const quad = new THREE.PlaneGeometry(1, 1);
  { const uv = quad.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i)); const p = quad.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, -p.getY(i)); quad.setIndex([0, 1, 2, 2, 1, 3]); }
  const flat = (params) => new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide, ...params });
  const PREMULT = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
  const VS = 'varying vec2 vUv; varying vec2 vP; void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.); vP=w.xy; gl_Position=projectionMatrix*viewMatrix*w; }';

  // ---------- 배경 ----------
  const back = new THREE.Scene(), mid = new THREE.Scene(), smokeScene = new THREE.Scene(), top = new THREE.Scene();
  const bg = new THREE.Mesh(quad, flat({ uniforms: { map: { value: plate }, uT: { value: 0 } }, vertexShader: VS,
    fragmentShader: 'uniform sampler2D map; uniform float uT; varying vec2 vUv; void main(){ vec3 c=texture2D(map,vUv).rgb; vec2 d=(vUv-vec2(.5,.45))*vec2(1.,.8); c*=1.-dot(d,d)*.35; c*=1.+.012*sin(uT*1.7)*step(vUv.y,.45); gl_FragColor=vec4(c,1.); }' }));
  bg.scale.set(W, W * 941 / 1672, 1); bg.position.set(W / 2, W * 941 / 1672 / 2, 0); back.add(bg);
  const glowSprite = (color, size, scene = back) => {
    const m = new THREE.Mesh(quad, new THREE.MeshBasicMaterial({ map: glow, color, transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
    m.scale.set(size, size, 1); scene.add(m); return m;
  };
  const blinks = BLINK.map(([x, y], i) => { const m = glowSprite(0xff2a20, 26); m.position.set(x * k, y * k, 1); m.userData.ph = i * 1.9; return m; });
  const halos = LAMPS.slice(0, 3).map((l) => { const m = glowSprite(0xff9c40, 420); m.material.opacity = 0.11; m.position.set(l.x, l.y, 1); return m; });

  // ---------- 손 ----------
  const HAND_FS = `uniform sampler2D map, uNoise; uniform vec2 uTip, uEnd; uniform float uLen, uAsh, uHeat, uDim, uFade, uAlpha, uT, uHas; varying vec2 vUv;
  void main(){
    vec4 c=texture2D(map,vUv);
    vec2 sz=vec2(512.,768.), p=vUv*sz, a=uEnd*sz, ax=uTip*sz-a; float L=length(ax); vec2 n=ax/L;
    float t=dot(p-a,n)/L, d=abs(dot(p-a,vec2(-n.y,n.x)));
    float len=uLen*uHas;
    if(d<19. && t>.02 && t<1.09){
      if(t>len){ c.a=0.; }
      if(uAsh>.004 && t>len && t<=len+uAsh && d<11.5-2.*texture2D(uNoise,vUv*11.).g){ float g=.34+.45*texture2D(uNoise,vUv*vec2(17.,23.)).g; c=vec4(vec3(g,g*.97,g*.93)*(1.-.35*d/12.),1.); }
      float ring=1.-smoothstep(0.,.045,abs(t-len));
      if(ring>0. && d<11.5 && uHeat>.01){ float fl=texture2D(uNoise,vUv*9.+vec2(uT*.11,uT*.07)).g; vec3 hot=mix(vec3(.55,.08,.0),vec3(1.,.62,.18),clamp(uHeat*fl*1.6,0.,1.)); c.rgb=mix(c.rgb,hot,ring*min(1.,uHeat*1.7)); c.a=max(c.a,ring); }
    }
    c.rgb*=uDim;
    c.a*=uAlpha*(1.-smoothstep(uFade,1.,vUv.y));
    gl_FragColor=vec4(c.rgb*c.a,c.a);
  }`;
  const hands = new Map();
  function addHand(id, variant, flip) {
    const def = HANDS[variant % HANDS.length];
    const mat = flat({ uniforms: { map: { value: handTex[variant % 4] }, uNoise: { value: noise }, uTip: { value: new THREE.Vector2(...def.tip) }, uEnd: { value: new THREE.Vector2(...def.end) },
      uLen: { value: 1 }, uAsh: { value: 0 }, uHeat: { value: 0 }, uDim: { value: 1 }, uFade: { value: 0.97 }, uAlpha: { value: 0 }, uT: { value: 0 }, uHas: { value: 0 } }, vertexShader: VS, fragmentShader: HAND_FS, ...PREMULT });
    const mesh = new THREE.Mesh(quad, mat); mid.add(mesh);
    const ember = glowSprite(0xff6a1a, 40, mid); ember.renderOrder = 100; ember.material.opacity = 0;
    const h = { mesh, ember, def, flip: !!flip, x: W / 2, y: H + 200, w: 300, h: 450, angle: 0, tip: { x: 0, y: 0 }, dim: 1, fade: 0.97, z: 0 };
    hands.set(id, h); return h;
  }
  function setLook(h, variant, flip) {
    const def = HANDS[variant % 4]; const u = h.mesh.material.uniforms;
    h.def = def; h.flip = !!flip; u.map.value = handTex[variant % 4]; u.uTip.value.set(...def.tip); u.uEnd.value.set(...def.end);
  }
  function removeHand(id) { const h = hands.get(id); if (!h) return; mid.remove(h.mesh, h.ember); h.mesh.material.dispose(); h.ember.material.dispose(); hands.delete(id); }
  // 한 손의 자리(x,y 는 그림 아래 가운데)와 담배 상태를 반영하고 불씨 위치를 계산합니다.
  function placeHand(h, s, t) {
    const sx = h.flip ? -1 : 1;
    h.mesh.scale.set(h.w * sx, h.h, 1);
    h.mesh.position.set(h.x, h.y - h.h / 2, 0); h.mesh.rotation.z = h.angle;
    h.mesh.renderOrder = h.z;
    const u = h.mesh.material.uniforms;
    u.uLen.value = s.len; u.uAsh.value = s.ash; u.uHeat.value = s.heat; u.uDim.value = h.dim; u.uFade.value = h.fade; u.uAlpha.value = s.alpha; u.uT.value = t; u.uHas.value = s.has;
    const e = h.def.end, tp = h.def.tip, len = s.len * s.has;
    const px = (e[0] + (tp[0] - e[0]) * len - 0.5) * h.w * sx, py = (e[1] + (tp[1] - e[1]) * len - 0.5) * h.h;
    const c = Math.cos(h.angle), sn = Math.sin(h.angle);
    h.tip.x = h.x + px * c - py * sn; h.tip.y = h.y - h.h / 2 + px * sn + py * c;
    h.ember.position.set(h.tip.x, h.tip.y, 1);
    const flick = 0.88 + 0.12 * Math.sin(t * 13 + h.x) * Math.sin(t * 7.3);
    h.ember.scale.setScalar((h.w / 300) * (26 + 62 * s.heat) * flick);
    h.ember.material.opacity = Math.min(1, s.heat * 1.15) * s.alpha * s.has;
    h.ember.renderOrder = h.z + 0.5;
  }

  // ---------- 연기 ----------
  const sg = new THREE.InstancedBufferGeometry();
  sg.setAttribute('position', quad.attributes.position); sg.setAttribute('uv', quad.attributes.uv); sg.setIndex(quad.index);
  const attr = (name) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAXP * 4), 4); a.setUsage(THREE.DynamicDrawUsage); sg.setAttribute(name, a); return a; };
  const aA = attr('aA'), aB = attr('aB'), aC = attr('aC'); // aA: 위치·속도, aB: 태어난 때·수명·크기·자람, aC: 씨앗·진하기·흔들림·팬
  for (let i = 0; i < MAXP; i++) aB.array[i * 4] = -1e4;
  sg.instanceCount = MAXP;
  const smokeMat = flat({ uniforms: { uT: { value: 0 }, uNoise: { value: noise }, uLamps: { value: LAMPS }, uFan: { value: new THREE.Vector2(FAN.x, FAN.y) } }, ...PREMULT,
    vertexShader: `attribute vec4 aA,aB,aC; uniform float uT; uniform vec2 uFan; varying vec2 vUv, vQ; varying float vA, vSeed; varying vec2 vP;
    vec2 swirl(vec2 p, float t){ return vec2(sin(p.y*.0121+t*.53)+.6*sin(p.y*.027-t*.71+p.x*.004), sin(p.x*.0103-t*.41)+.6*sin(p.x*.023+t*.67+p.y*.005)); }
    void main(){
      float age=uT-aB.x, life=aB.y;
      if(age<0.||age>life){ gl_Position=vec4(2.,2.,2.,1.); return; }
      float u=age/life;
      vec2 p=aA.xy+aA.zw*(1.-exp(-age*1.1))/1.1;
      p.y-=age*(14.+10.*fract(aC.x*7.3));
      p+=swirl(p+aC.x*31., uT*.6)*aC.z*min(age*age*.35+age*.25, 3.2)*24.;
      float pull=smoothstep(2.2,life,age)*aC.w;
      p=mix(p,uFan+vec2((fract(aC.x*13.)-.5)*200.,0.),pull*pull*.85);
      float size=aB.z+aB.w*sqrt(age);
      float an=aC.x*6.28+age*(fract(aC.x*3.1)-.5)*1.1;
      vec2 q=position.xy; vQ=q*2.;
      vec2 r=vec2(q.x*cos(an)-q.y*sin(an), q.x*sin(an)+q.y*cos(an));
      vUv=r*.62+vec2(fract(aC.x*5.7),fract(aC.x*9.1))+age*.025;
      vA=aC.y*smoothstep(0.,.18,age)*pow(1.-u,1.35)*pow(aB.z/size+.22,.55);
      vSeed=aC.x;
      p+=q*size; vP=p;
      gl_Position=projectionMatrix*viewMatrix*vec4(p,0.,1.);
    }`,
    fragmentShader: `uniform sampler2D uNoise; varying vec2 vUv, vQ, vP; varying float vA, vSeed; ${LIGHT}
    void main(){
      float r=dot(vQ,vQ); if(r>1.) discard;
      vec2 n=texture2D(uNoise,vUv).rg;
      vec2 n2=texture2D(uNoise,vUv*1.9+n*.35).rg;
      float d=smoothstep(.34,.78,n2.r*.7+n.g*.45);
      float a=vA*(1.-r)*(1.-r)*(.18+1.35*d);
      a=clamp(a,0.,.9);
      vec3 col=lampLight(vP)*vec3(.80,.80,.82)*(.86+.28*n2.g);
      gl_FragColor=vec4(col*a,a);
    }` });
  const smokeMesh = new THREE.Mesh(sg, smokeMat); smokeMesh.frustumCulled = false; smokeScene.add(smokeMesh);
  let head = 0, lo = MAXP, hi = 0, now = 0;
  function emit(x, y, vx, vy, { life = 6, size = 30, grow = 40, alpha = 0.3, sway = 1, pull = 1, delay = 0 } = {}) {
    const i = head * 4; head = (head + 1) % MAXP;
    aA.array.set([x, y, vx, vy], i); aB.array.set([now + delay, life, size, grow], i); aC.array.set([Math.random(), alpha, sway, pull], i);
    lo = Math.min(lo, i); hi = Math.max(hi, i + 4);
  }

  // 안개: 내뿜은 양만큼 쌓이고 환풍기가 천천히 걷어 갑니다.
  const hazeMat = flat({ uniforms: { uT: { value: 0 }, uH: { value: 0 }, uNoise: { value: noise }, uLamps: { value: LAMPS } }, vertexShader: VS, ...PREMULT,
    fragmentShader: `uniform float uT,uH; uniform sampler2D uNoise; varying vec2 vUv,vP; ${LIGHT}
    void main(){ float a=texture2D(uNoise,vP/1500.+vec2(uT*.006,uT*.002)).r, b=texture2D(uNoise,vP/700.-vec2(uT*.011,-uT*.004)).r;
      float d=smoothstep(.28,.82,a*.62+b*.55); float h=smoothstep(1080.,200.,vP.y)*.65+.35;
      float al=clamp(uH*d*h,0.,.42); vec3 col=lampLight(vP)*.6; gl_FragColor=vec4(col*al,al); }` });
  const haze = new THREE.Mesh(quad, hazeMat); haze.scale.set(W, H, 1); haze.position.set(W / 2, H / 2, 0); smokeScene.add(haze); haze.renderOrder = -1;

  const rt = new THREE.WebGLRenderTarget(16, 16, { depthBuffer: false });
  const comp = new THREE.Mesh(quad, flat({ uniforms: { map: { value: rt.texture } }, vertexShader: VS,
    fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main(){ gl_FragColor=texture2D(map,vec2(vUv.x,1.-vUv.y)); }', ...PREMULT }));
  top.add(comp);

  // 라이터를 옆 사람에게 건넬 때 날아가는 금빛
  const flyers = [];
  function fly(from, to) {
    const m = glowSprite(0xffc860, 90, top); m.renderOrder = 5;
    flyers.push({ m, from, to, t: 0 });
  }

  function resize() {
    const cw = innerWidth, ch = innerHeight, dpr = Math.min(devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(dpr); renderer.setSize(cw, ch, false);
    const s = Math.max(cw / W, ch / H), vw = cw / s, vh = ch / s;
    cam.left = (W - vw) / 2; cam.right = cam.left + vw; cam.bottom = H; cam.top = H - vh; cam.updateProjectionMatrix();
    view.s = s; view.x0 = cam.left; view.y0 = cam.top;
    rt.setSize(Math.ceil(cw * 0.45), Math.ceil(ch * 0.45));
    comp.scale.set(vw, vh, 1); comp.position.set(cam.left + vw / 2, cam.top + vh / 2, 0);
  }
  addEventListener('resize', resize); resize();

  function render(t, dt, hazeAmount) {
    bg.material.uniforms.uT.value = t; smokeMat.uniforms.uT.value = t; hazeMat.uniforms.uT.value = t; hazeMat.uniforms.uH.value = hazeAmount; now = t;
    for (const b of blinks) b.material.opacity = Math.max(0, Math.sin(t * 2.1 + b.userData.ph)) ** 6;
    halos.forEach((m, i) => { m.material.opacity = 0.1 + 0.012 * Math.sin(t * 3.1 + i * 2); });
    for (let i = flyers.length - 1; i >= 0; i--) {
      const f = flyers[i]; f.t += dt / 0.9;
      const u = Math.min(1, f.t), e = u * u * (3 - 2 * u);
      f.m.position.set(f.from.x + (f.to.x - f.from.x) * e, f.from.y + (f.to.y - f.from.y) * e - Math.sin(u * Math.PI) * 180, 1);
      f.m.scale.setScalar(60 + 60 * Math.sin(u * Math.PI));
      if (f.t >= 1) { top.remove(f.m); f.m.material.dispose(); flyers.splice(i, 1); }
    }
    if (hi > lo) {
      for (const a of [aA, aB, aC]) { a.clearUpdateRanges(); a.addUpdateRange(lo, hi - lo); a.needsUpdate = true; }
      lo = MAXP * 4; hi = 0;
    }
    renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(smokeScene, cam);
    renderer.setRenderTarget(null); renderer.setClearColor(0x0b0705, 1); renderer.clear();
    renderer.render(back, cam); renderer.render(mid, cam); renderer.render(top, cam);
  }
  lo = MAXP * 4;
  return { renderer, view, addHand, setLook, removeHand, placeHand, hands, emit, fly, render, resize, toScreen: (x, y) => ({ x: (x - view.x0) * view.s, y: (y - view.y0) * view.s }) };
}
