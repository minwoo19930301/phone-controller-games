// Perspective room and sculpted foreground rigs, with a half-resolution GPU plume pass.
import * as THREE from 'three';
import { closedLighter } from '../play/smoke/lighter.js';
import { createPasses } from './passing.mjs';
import { buildLounge } from './lounge.js';
import { W, H, loungeZoom } from './framing.mjs';

const FAN = new THREE.Vector2();
export const TRAY = { x: W / 2, y: H / 2 };
const LAMPS = Array.from({length:4},()=>new THREE.Vector2());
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
const LIGHT = `uniform vec2 uLamps[4];
vec3 lampLight(vec2 p){ float l=0.; for(int i=0;i<4;i++){ vec2 d=(p-uLamps[i]-vec2(0.,120.))*vec2(1./300.,1./380.); l+=exp(-dot(d,d)); }
  return mix(vec3(.55,.58,.66), vec3(1.,.86,.66), clamp(l,0.,1.)) * (.82+.35*clamp(l,0.,1.2)); }`;

export async function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = .88;
  renderer.autoClear = false;
  const cam = new THREE.OrthographicCamera(0, W, 0, H, -10, 10);
  cam.position.z = 5;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(46, innerWidth / innerHeight, .012, 64);
  const {makeHand, makeRail, bowl, room, tick, lights, vent, lightRoom, lightHands} = await buildLounge(scene, renderer);
  const proj = new THREE.Vector3();
  function designPoint(point, out) {
    proj.copy(point).project(camera);
    out.x = view.x0 + (proj.x + 1) * .5 * innerWidth / view.s;
    out.y = view.y0 + (1 - proj.y) * .5 * innerHeight / view.s;
  }
  const noise = noiseTex();
  const view = { x0: 0, y0: 0, s: 1 }; // 설계 좌표 → CSS 픽셀

  const quad = new THREE.PlaneGeometry(1, 1);
  { const uv = quad.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i)); const p = quad.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, -p.getY(i)); quad.setIndex([0, 1, 2, 2, 1, 3]); }
  const flat = (params) => new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, side: THREE.DoubleSide, ...params });
  const PREMULT = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
  const VS = 'varying vec2 vUv; varying vec2 vP; void main(){ vUv=uv; vec4 w=modelMatrix*vec4(position,1.); vP=w.xy; gl_Position=projectionMatrix*viewMatrix*w; }';

  const smokeScene = new THREE.Scene(), top = new THREE.Scene();
  // The camera tracks the front row. The second row is physically farther back.
  const hands = new Map(), rails = [];
  // Larger groups use the occlusion baked into the hand mesh.
  function receiveHandShadows() {
    const near=hands.size<=4;
    for (const h of hands.values()) h.root.traverse(part=>{
      if (part.isMesh) part.receiveShadow=near && part.castShadow;
    });
  }
  function addHand(id, variant, flip) {
    const h = makeHand(id, variant, flip);
    hands.set(id,h);
    if(hands.size<=5) receiveHandShadows();
    return h;
  }
  function removeHand(id) {
    const h = hands.get(id);
    if (!h) return;
    scene.remove(h.root);
    h.dispose();
    hands.delete(id);
    if(hands.size===4) receiveHandShadows();
  }
  const pitch = Math.tan(camera.fov * Math.PI / 360);
  function placeHand(h, state, t) {
    const metres = .302 / h.h;
    const depth = metres * innerHeight / (view.s * 2 * pitch);
    const x = (h.x - W / 2) * metres;
    const y = (view.y0 + innerHeight / view.s / 2 - h.y) * metres + .092;
    if(h.back){
      const rail=rails[h.row] ??= makeRail();
      if(!rail.visible){
        // Put the rail between adjoining rows in camera space.
        rail.visible=true;
        const z=depth*.88;
        const v=(view.y0+innerHeight/view.s/2-h.baseY)*metres+.018;
        rail.position.set(camera.position.x,camera.position.y+v*.88,camera.position.z-z);
        rail.scale.x=2.04*z*pitch*camera.aspect;
      }
    }
    h.root.position.set(camera.position.x + x, camera.position.y + y, camera.position.z - depth);
    const side = Math.sign(h.root.scale.x);
    h.sleeve.scale.y = h.back ? .31 : 1;
    h.sleeve.position.y = h.back ? -.07 : -.159;
    // Rotate the whole grip about the wrist so that the paper and the
    // projected source of the plume always follow the same physical motion.
    const rest = Math.max(0, 1 - state.raise);
    const lift = Math.max(0, (state.raise - 1) / .34);
    h.grip(state.has ? 0 : rest);
    h.root.rotation.set(
      -.11 + .036*Math.sin(t*.88+h.id) + lift*.19 - rest*.11 - .17*state.flick,
      Math.atan2(-x,depth) - side*(.32+h.variant*.086 + .13*lift) + state.roll*.28,
      side*((hands.size>3?.18+.046*h.variant:.26+.07*h.variant) + .105*lift + .061*state.flick)
        - h.angle + .025*Math.sin(t*.91+h.id) - .082*state.roll
    );
    const scale = .8+.2*state.alpha;
    h.root.scale.set(side<0?-scale:scale,scale,scale);
    h.cig.visible=!!state.has;
    h.setCig({...state,lit: state.heat > .01, t});
    designPoint(h.tip3,h.tip);
  }

  // ---------- 연기 ----------
  const sg = new THREE.InstancedBufferGeometry();
  sg.setAttribute('position', quad.attributes.position); sg.setAttribute('uv', quad.attributes.uv); sg.setIndex(quad.index);
  const attr = (name) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(MAXP * 4), 4); a.setUsage(THREE.DynamicDrawUsage); sg.setAttribute(name, a); return a; };
  const aA = attr('aA'), aB = attr('aB'), aC = attr('aC'); // aA: 위치·속도, aB: 태어난 때·수명·크기·자람, aC: 씨앗·진하기·흔들림·팬
  for (let i = 0; i < MAXP; i++) aB.array[i * 4] = -1e4;
  sg.instanceCount = MAXP;
  const smokeMat = flat({ uniforms: { uT: { value: 0 }, uNoise: { value: noise }, uLamps: { value: LAMPS }, uFan: { value: FAN } }, ...PREMULT,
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
      float d=smoothstep(.28,.82,a*.62+b*.55); float h=1.-smoothstep(200.,1080.,vP.y)*.65;
      float al=clamp(uH*d*h,0.,.42); vec3 col=lampLight(vP)*.6; gl_FragColor=vec4(col*al,al); }` });
  const haze = new THREE.Mesh(quad, hazeMat); haze.scale.set(W, H, 1); haze.position.set(W / 2, H / 2, 0); smokeScene.add(haze); haze.renderOrder = -1;

  const rt = new THREE.WebGLRenderTarget(16, 16, { depthBuffer: false });
  const comp = new THREE.Mesh(quad, flat({ uniforms: { map: { value: rt.texture } }, vertexShader: VS,
    fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main(){ gl_FragColor=texture2D(map,vec2(vUv.x,1.-vUv.y)); }', ...PREMULT }));
  top.add(comp);

  const lighter = closedLighter(scene.environment);
  const passes = createPasses(lighter, camera, hands);
  scene.add(passes.root);

  let zoom = loungeZoom(0), distance = .44;
  function framePeople(n, dt, t, handHeight) {
    tick(Date.now());
    for(const rail of rails)if(rail)rail.visible=false;
    const depth = .302 * innerHeight / ((handHeight || 730) * view.s * 2 * pitch);
    distance += (Math.min(2, depth) - distance) * (1 - Math.exp(-dt * 5));
    camera.position.set(.06*Math.sin(t*.21), 1.19+.013*Math.sin(t*.37), 2.04+distance);
    camera.updateMatrixWorld();
    designPoint(bowl,TRAY);
    designPoint(vent,FAN);
    for(let i=0;i<lights.length;i++)designPoint(lights[i],LAMPS[i]);
    const target = loungeZoom(n);
    if (zoom === target) return;
    zoom += (target - zoom) * (1 - Math.exp(-dt * 5));
    if (Math.abs(zoom - target) < .0001) zoom = target;
    frameView();
  }
  // Focus on the hands. Render the actual room from the moving camera and
  // soften distant highlights in linear light before tone mapping.
  const interior = new THREE.WebGLRenderTarget(1,1,{
    type:renderer.extensions.has('EXT_color_buffer_float') ? THREE.HalfFloatType : THREE.UnsignedByteType
  });
  const lens = new THREE.Mesh(new THREE.PlaneGeometry(2,2),new THREE.ShaderMaterial({
    uniforms: { picture:{value:interior.texture}, radius:{value:new THREE.Vector2()} },
    depthWrite:false, depthTest:false,
    vertexShader:`varying vec2 coord;
      void main(){coord=uv; gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:`varying vec2 coord;
      uniform sampler2D picture;
      uniform vec2 radius;
      void main(){
        vec3 col=texture2D(picture,coord).rgb;
        for(int i=1;i<13;i++){
          float a=float(i)*2.399963;
          vec2 d=vec2(cos(a),sin(a))*sqrt(float(i)/12.);
          col+=texture2D(picture,coord+d*radius).rgb;
        }
        float edge=smoothstep(.15,.75,length(coord-.5));
        gl_FragColor=vec4(col*((1.-.52*edge)/13.),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  lens.frustumCulled=false;
  const sky=scene.background;
  canvas.addEventListener('webglcontextrestored', () => { renderer.shadowMap.needsUpdate=true; });
  function resize() {
    const cw = innerWidth, ch = innerHeight, dpr = Math.min(devicePixelRatio || 1, 1.5);
    camera.aspect = cw / ch; camera.updateProjectionMatrix();
    renderer.setPixelRatio(dpr); renderer.setSize(cw, ch, false);
    interior.setSize(Math.ceil(cw*.67),Math.ceil(ch*.67));
    lens.material.uniforms.radius.value.set(.004 * ch/cw,.004);
    rt.setSize(Math.ceil(cw * .55), Math.ceil(ch * .55));
    frameView();
  }
  // Keep the particle target at fixed resolution while the lens moves.
  function frameView() {
    const cw = innerWidth, ch = innerHeight;
    const s = Math.max(cw / W, ch / H) * zoom, vw = cw / s, vh = ch / s;
    cam.left = (W - vw) / 2; cam.right = cam.left + vw; cam.bottom = H; cam.top = H - vh; cam.updateProjectionMatrix();
    view.s = s; view.x0 = cam.left; view.y0 = cam.top;
    comp.scale.set(vw, vh, 1); comp.position.set(cam.left + vw / 2, cam.top + vh / 2, 0);
  }
  addEventListener('resize', resize); resize();

  function render(t, dt, hazeAmount) {
    smokeMat.uniforms.uT.value = t; hazeMat.uniforms.uT.value = t; hazeMat.uniforms.uH.value = hazeAmount; now = t;
    passes.update(dt);
    passes.root.visible = false;
    if (hi > lo) {
      for (const a of [aA, aB, aC]) { a.clearUpdateRanges(); a.addUpdateRange(lo, hi - lo); a.needsUpdate = true; }
      lo = MAXP * 4; hi = 0;
    }
    renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(smokeScene, cam);
    for(const rail of rails)if(rail){rail.userData.shown=rail.visible;rail.visible=false;}
    for (const h of hands.values()) h.root.visible=false;
    lightRoom();
    scene.background=sky; room.visible=true;
    renderer.setRenderTarget(interior); renderer.clear(); renderer.render(scene,camera);
    for(const rail of rails)if(rail)rail.visible=rail.userData.shown;
    for (const h of hands.values()) h.root.visible=true;
    passes.root.visible = true;
    lightHands(hands);
    scene.background=null; room.visible=false;
    renderer.setRenderTarget(null); renderer.setClearColor(0x0b0705, 1); renderer.clear();
    renderer.render(lens,cam); renderer.render(scene, camera); renderer.render(top, cam);
  }
  // Prime one example of each programme before a phone scans the QR.
  // Retain the reusable geometry while releasing this sample's local state.
  const sample = makeHand(0,0,false);
  const rail = makeRail();
  rails[1] = rail;
  sample.setCig({len:1,ash:.02,lit:true,heat:.35,t:0});
  sample.root.traverse(m=>{
    if(m.material?.map) renderer.initTexture(m.material.map);
  });
  await Promise.all([renderer.compileAsync(sample.root,camera,scene),renderer.compileAsync(rail,camera,scene),renderer.compileAsync(lighter,camera,scene)]);
  rail.visible=false;
  scene.remove(sample.root);
  sample.dispose();
  lo = MAXP * 4;
  return { renderer, view, scene, camera, framePeople, addHand, removeHand, placeHand, hands, emit, fly:passes.fly, render, resize, toScreen: (x, y) => ({ x: (x - view.x0) * view.s, y: (y - view.y0) * view.s }) };
}
