// 홈런 더비 경기장 소품: 주변광(환경 맵), 관중 그림 굽기, 홈플레이트·베이스·투수판·마운드, 펜스 쿠션, 백스톱.
// 모두 한 번 만들어 두는 정적인 것들이라 재질별로 합쳐 그리기 호출을 줄입니다.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeCrowd } from '/common/human.js';

const RD = Math.PI / 180;

function rnd(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}
export function canvasTex(w, h, draw, opts = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (opts.srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (opts.repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(opts.repeat[0], opts.repeat[1]);
  }
  return t;
}
// 지오메트리 속성을 position·normal·uv(·color) 로 맞춰 합치기
function clean(g, keepColor = false) {
  const n = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv', ...(keepColor ? ['color'] : [])].includes(k)) n.deleteAttribute(k);
  return n;
}
function tint(g, color) {
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

// ---------- 주변광 ----------
// 밤 경기장: 어두운 하늘, 지평선의 관중석 띠, 조명탑 네 무더기, 아래는 잔디. 헬멧·방망이·가죽에 비치는 빛.
export function makeEnvironment(renderer) {
  const env = new THREE.Scene();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `varying vec3 vP;
      void main(){
        float h = vP.y;
        vec3 c = mix(vec3(0.05, 0.09, 0.2), vec3(0.015, 0.03, 0.08), smoothstep(0.15, 0.8, h));
        c = mix(vec3(0.16, 0.2, 0.32), c, smoothstep(0.02, 0.15, h));
        // 관중석 띠(따뜻한 회색)
        c = mix(c, vec3(0.32, 0.27, 0.26), smoothstep(0.0, 0.03, h) * (1.0 - smoothstep(0.1, 0.16, h)));
        // 아래 잔디
        c = mix(c, vec3(0.06, 0.16, 0.07), smoothstep(0.0, -0.06, h));
        gl_FragColor = vec4(c, 1.0);
      }`
  }));
  env.add(sky);
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.95, 0.85).multiplyScalar(14) });
  for (const deg of [-62, -28, 28, 62, 152, -152]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(9, 4), lamp);
    const az = deg * RD;
    const el = 26 * RD;
    m.position.set(Math.sin(az) * Math.cos(el) * 40, Math.sin(el) * 40, Math.cos(az) * Math.cos(el) * 40);
    m.lookAt(0, 0, 0);
    env.add(m);
  }
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(env, 0.02);
  pmrem.dispose();
  env.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
  });
  return rt.texture;
}

// ---------- 관중 그림 굽기 ----------
// 공통 키트 관중(makeCrowd)을 계단 관람석에 앉혀 한 번 그려, 관중석 그릇에 바를 텍스처로 씁니다.
// 경기장에서 보는 방향(조금 올려다봄)으로 평행 투영해 구우면, 비탈에 발랐을 때 그쪽에서 3D 와 같게 보입니다.
// 돌려주는 값: { texture, tileW(가로 m), tileL(비탈 길이 m) }
export function bakeCrowd(renderer, { rows = 14, cols = 46, seat = 0.56, depth = 0.85, rise = 0.425, slopeDeg = 26.6, viewUp = 4, colours, seed = 5, size = [2048, 1024] } = {}) {
  const bake = new THREE.Scene();
  const rowLen = Math.hypot(depth, rise);
  const W = cols * seat;
  const L = rows * rowLen;
  // 계단: 앞이 z=0, 뒤로(-z) 올라갑니다. 사람은 +z(경기장)를 봅니다.
  const r = rnd(seed);
  const parts = [];
  for (let j = -1; j <= rows; j++) {
    const z = -j * depth;
    const y = j * rise;
    // 디딤판과 턱
    const tread = new THREE.BoxGeometry(W + seat * 4, 0.06, depth);
    tread.translate(W / 2, y - 0.03, z - depth / 2);
    parts.push(tint(clean(tread), j % 2 ? '#4a5160' : '#454c5a'));
    const riser = new THREE.BoxGeometry(W + seat * 4, rise, 0.05);
    riser.translate(W / 2, y - rise / 2, z + 0.025);
    parts.push(tint(clean(riser), '#2b303a'));
    // 의자: 앉는 판 + 등받이(파란 플라스틱)
    // 통로 계단(타일 첫 칸, 옆 타일과 이어지는 cols 칸): 의자 대신 줄 가운데에 반 단을 하나 더, 단 끝에 노란 줄
    if (j >= 0) {
      const ax = seat * 0.5;
      const aw = seat * 0.96;
      const top = new THREE.BoxGeometry(aw, 0.012, depth);
      top.translate(ax, y + 0.006, z - depth / 2);
      parts.push(tint(clean(top), '#6b7280'));
      const half = new THREE.BoxGeometry(aw, rise / 2, depth / 2);
      half.translate(ax, y + rise / 4, z - depth * 0.75);
      parts.push(tint(clean(half), '#6b7280'));
      for (const [ny, nz] of [[y, z], [y + rise / 2, z - depth / 2]]) {
        const nose = new THREE.BoxGeometry(aw, 0.02, 0.05);
        nose.translate(ax, ny + 0.012, nz - 0.025);
        parts.push(tint(clean(nose), '#e6c229'));
      }
      // 손잡이 기둥
      const post = new THREE.CylinderGeometry(0.02, 0.02, 0.9, 6);
      post.translate(ax, y + 0.45, z - depth * 0.3);
      parts.push(tint(clean(post), '#c9ced6'));
    }
    for (let i = -2; i < cols + 2; i++) {
      if (i === 0 || i === cols) continue; // 통로
      const x = (i + 0.5) * seat;
      const sb = new THREE.BoxGeometry(seat * 0.82, 0.05, 0.38);
      sb.translate(x, y + 0.42, z - 0.3);
      const bk = new THREE.BoxGeometry(seat * 0.82, 0.4, 0.05);
      bk.rotateX(-0.12);
      bk.translate(x, y + 0.62, z - 0.52);
      const sc = r() < 0.12 ? '#9a2630' : '#1f3f7a';
      parts.push(tint(clean(sb), sc), tint(clean(bk), sc));
    }
  }
  const standGeo = mergeGeometries(parts);
  const stand = new THREE.Mesh(standGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
  bake.add(stand);
  // 사람: 빈자리 조금, 가장자리는 옆 타일과 이어지게 한 칸씩 더 앉힘
  const pos = [];
  for (let j = 0; j < rows; j++) {
    for (let i = -1; i <= cols; i++) {
      if (i === 0 || i === cols) continue; // 통로
      if (r() < 0.07) continue;
      pos.push({ x: (i + 0.5) * seat + (r() - 0.5) * 0.06, y: j * rise, z: -j * depth - 0.18 + (r() - 0.5) * 0.05, yaw: (r() - 0.5) * 0.4 });
    }
  }
  const crowd = makeCrowd({ count: pos.length, positions: pos, colours, seed: seed + 11, seated: true, variants: 12 });
  bake.add(crowd.root);
  crowd.update(0.4);
  bake.add(new THREE.HemisphereLight('#c8d6ff', '#3a3226', 1.3));
  const key = new THREE.DirectionalLight('#fff2dc', 2.2);
  key.position.set(-6, 14, 18);
  bake.add(key);
  const fill = new THREE.DirectionalLight('#bcd0ff', 0.6);
  fill.position.set(8, 6, 10);
  bake.add(fill);
  // 평행 투영: 비탈 면(가로 W, 비탈 L)이 그림 전체에 꼭 맞게
  const th = slopeDeg * RD;
  const up = viewUp * RD;
  const D = new THREE.Vector3(0, Math.sin(up), -Math.cos(up)); // 보는 방향(경기장에서 관중석 쪽)
  // 그림 세로축에 비친 비탈 길이: 올려다볼수록 짧아집니다
  const H = L * Math.sin(th - up);
  const center = new THREE.Vector3(W / 2, (L / 2) * Math.sin(th), -(L / 2) * Math.cos(th));
  const cam = new THREE.OrthographicCamera(-W / 2, W / 2, H / 2, -H / 2, 0.1, 200);
  cam.position.copy(center).addScaledVector(D, -60);
  cam.up.set(0, 1, 0);
  cam.lookAt(center);
  const rt = new THREE.WebGLRenderTarget(size[0], size[1], { samples: 4, colorSpace: THREE.SRGBColorSpace, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 8, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  bake.background = new THREE.Color('#2b303a');
  const prev = renderer.getRenderTarget();
  const prevTone = renderer.toneMapping;
  renderer.setRenderTarget(rt);
  renderer.clear();
  renderer.render(bake, cam);
  renderer.setRenderTarget(prev);
  renderer.toneMapping = prevTone;
  const tex = rt.texture;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  // 정리(구운 바리에이션 기하는 키트 모듈 안에 캐시로 남습니다)
  standGeo.dispose();
  stand.material.dispose();
  crowd.root.traverse((o) => {
    if (o.isInstancedMesh) o.dispose();
  });
  return { texture: tex, tileW: W, tileL: L };
}

// ---------- 홈플레이트·베이스·투수판 ----------
// 흙 묻은 흰 고무: 가장자리로 갈수록 흙빛
const rubberTex = () => canvasTex(256, 256, (g, w, h) => {
  const r = rnd(3);
  g.fillStyle = '#f2efe6';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(${150 + r() * 40},${100 + r() * 30},${60 + r() * 20},${0.05 + r() * 0.12})`;
    const s = 1 + r() * 5;
    g.fillRect(r() * w, r() * h, s, s);
  }
  const e = g.createRadialGradient(w / 2, h / 2, w * 0.25, w / 2, h / 2, w * 0.72);
  e.addColorStop(0, 'rgba(160,110,70,0)');
  e.addColorStop(1, 'rgba(160,110,70,.35)');
  g.fillStyle = e;
  g.fillRect(0, 0, w, h);
});

export function makePlate() {
  const g = new THREE.Group();
  // 오각형: 앞(투수 쪽 +z) 0.432m, 뒤 꼭짓점이 포수 쪽
  const pts = [[-0.216, 0.216], [0.216, 0.216], [0.216, 0], [0, -0.216], [-0.216, 0]];
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const top = new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 3, curveSegments: 4 });
  top.rotateX(-Math.PI / 2);
  // 윗면 uv: x,z 를 0~1 로
  {
    const p = top.attributes.position;
    const uv = top.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) + 0.23) / 0.46, (p.getZ(i) + 0.23) / 0.46);
  }
  const plate = new THREE.Mesh(top, new THREE.MeshStandardMaterial({ map: rubberTex(), roughness: 0.75 }));
  plate.position.y = 0.035;
  plate.receiveShadow = true;
  // 검은 고무 테두리(조금 큰 판, 흙에 묻힘)
  const big = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x * 1.09, -z * 1.09 + (z > 0.1 ? 0 : 0))));
  const rim = new THREE.ExtrudeGeometry(big, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.005, bevelSegments: 2 });
  rim.rotateX(-Math.PI / 2);
  const rimM = new THREE.Mesh(rim, new THREE.MeshStandardMaterial({ color: '#1b1b1d', roughness: 0.85 }));
  rimM.position.y = 0.02;
  rimM.receiveShadow = true;
  g.add(rimM, plate);
  return g;
}

// 베이스 3개를 한 기하로(누빈 자국·끈 고리)
export function makeBases(spots) {
  const quilt = canvasTex(256, 256, (g, w, h) => {
    const r = rnd(9);
    g.fillStyle = '#f4f2ec';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(120,110,100,.35)';
    g.lineWidth = 2;
    for (const k of [0.33, 0.66]) {
      g.beginPath();
      g.moveTo(w * k, 6);
      g.lineTo(w * k, h - 6);
      g.stroke();
    }
    for (let i = 0; i < 700; i++) {
      g.fillStyle = `rgba(${150 + r() * 40},${100 + r() * 30},${60 + r() * 20},${0.04 + r() * 0.12})`;
      const s = 1 + r() * 4;
      g.fillRect(r() * w, r() * h, s, s);
    }
  });
  const geos = [];
  for (const [x, z] of spots) {
    const b = new RoundedBoxGeometry(0.38, 0.085, 0.38, 3, 0.022);
    // 윗면을 살짝 부풀림(누빈 쿠션)
    const p = b.attributes.position;
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) > 0.02) p.setY(i, p.getY(i) + 0.012 * Math.cos((p.getX(i) / 0.38) * Math.PI) * Math.cos((p.getZ(i) / 0.38) * Math.PI));
    }
    b.computeVertexNormals();
    b.rotateY(Math.PI / 4);
    b.translate(x, 0.05, z);
    geos.push(clean(b));
  }
  const m = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshStandardMaterial({ map: quilt, roughness: 0.7 }));
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function makeRubber() {
  const g = new RoundedBoxGeometry(0.61, 0.035, 0.15, 3, 0.01);
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: rubberTex(), roughness: 0.75 }));
  m.receiveShadow = true;
  m.castShadow = true;
  return m;
}

// 마운드: 윗면은 평평(투수가 서는 0.25m), 가장자리는 둥글게 흙으로 흘러내림. 디딤 자국은 어둡게.
export function makeMound(dirtTex) {
  const prof = [[0, 0.25], [1.3, 0.25], [1.55, 0.243], [1.85, 0.215], [2.15, 0.16], [2.45, 0.085], [2.65, 0.03], [2.8, 0.0], [2.9, -0.01]];
  const pts = [];
  for (let i = 0; i < prof.length - 1; i++) {
    const a = prof[i];
    const b = prof[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.12));
    for (let k = 0; k < n; k++) pts.push(new THREE.Vector2(a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n));
  }
  pts.push(new THREE.Vector2(...prof[prof.length - 1]));
  pts.reverse(); // 바깥에서 안쪽으로 가야 윗면이 위를 봅니다
  const geo = new THREE.LatheGeometry(pts, 64);
  // 흙 무늬는 바닥과 같은 평면 uv(미터 단위)
  const p = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i), p.getZ(i));
  // 디딤 자국·젖은 흙: 꼭짓점 색으로 어둡게
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    let k = 1;
    // 투수판 앞쪽(홈 방향 = 마운드 틀의 -z) 착지 자리
    const land = Math.exp(-((x - 0.05) ** 2) / 0.06 - ((z + 0.85) ** 2) / 0.12);
    const back = Math.exp(-(x * x) / 0.05 - ((z - 0.05) ** 2) / 0.04);
    k -= 0.22 * land + 0.18 * back;
    const r = Math.hypot(x, z);
    k -= 0.08 * Math.max(0, Math.min(1, (r - 2.3) / 0.5)); // 가장자리 잔디 쪽 그늘
    col[i * 3] = k;
    col[i * 3 + 1] = k * 0.98;
    col[i * 3 + 2] = k * 0.96;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const t = dirtTex.clone();
  t.repeat.set(1 / 3.2, 1 / 3.2);
  t.needsUpdate = true;
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: t, vertexColors: true, roughness: 0.95 }));
  m.receiveShadow = true;
  return m;
}

// ---------- 펜스 쿠션 ----------
// 짙은 초록 패드 판(세로 이음매·볼록한 음영·아래 흙 얼룩·위 노란 띠는 따로)
export function fenceTexture(base = '#17452e') {
  const t = canvasTex(512, 256, (g, w, h) => {
    const r = rnd(21);
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    // 판 하나 = 가로 128px
    for (let x = 0; x < w; x += 128) {
      const grd = g.createLinearGradient(x, 0, x + 128, 0);
      grd.addColorStop(0, 'rgba(0,0,0,.35)');
      grd.addColorStop(0.08, 'rgba(255,255,255,.05)');
      grd.addColorStop(0.5, 'rgba(255,255,255,.08)');
      grd.addColorStop(0.92, 'rgba(255,255,255,.03)');
      grd.addColorStop(1, 'rgba(0,0,0,.4)');
      g.fillStyle = grd;
      g.fillRect(x, 0, 128, h);
      // 이음매 바늘땀
      g.fillStyle = 'rgba(10,25,16,.9)';
      g.fillRect(x, 0, 3, h);
    }
    const v = g.createLinearGradient(0, 0, 0, h);
    v.addColorStop(0, 'rgba(255,255,255,.06)');
    v.addColorStop(0.1, 'rgba(0,0,0,0)');
    v.addColorStop(0.85, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(90,60,30,.45)');
    g.fillStyle = v;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1600; i++) {
      g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,.08)' : 'rgba(255,255,255,.035)';
      g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
    }
  });
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

// ---------- 조명탑 ----------
// 기둥(위로 가늘어지는 강관, 이음 띠), 받침대, 머리 아래 점검 통로와 난간, 모서리 둥근 등 판. 네 탑의 쇠 부분을 한 기하로 합칩니다.
// bases: [{x, z}], aim: 머리가 볼 점. 돌려주는 값: { steel, lamps, glowAt: [Vector3] }
export function makeLightTowers(bases, aim, lampMat, steelMat) {
  const steel = [];
  const lamps = [];
  const glowAt = [];
  const up = new THREE.Vector3(0, 1, 0);
  const withUv = (g) => {
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    return clean(g);
  };
  for (const b of bases) {
    const T = new THREE.Matrix4().makeTranslation(b.x, 0, b.z);
    const pole = new THREE.CylinderGeometry(0.55, 0.95, 47, 20, 1);
    pole.translate(0, 23.5, 0);
    steel.push(withUv(pole.applyMatrix4(T)));
    for (const y of [8, 16, 24, 32, 40]) {
      const ring = new THREE.TorusGeometry(0.95 - (y / 47) * 0.4 + 0.04, 0.07, 6, 24);
      ring.rotateX(Math.PI / 2);
      ring.translate(0, y, 0);
      steel.push(withUv(ring.applyMatrix4(T)));
    }
    const plinth = new RoundedBoxGeometry(2.6, 1.2, 2.6, 2, 0.15);
    plinth.translate(0, 0.6, 0);
    steel.push(withUv(plinth.applyMatrix4(T)));
    // 머리: 기둥 위에서 aim 쪽을 봄(앞면 +z)
    const hp = new THREE.Vector3(b.x, 50, b.z);
    const M = new THREE.Matrix4().lookAt(aim, hp, up); // +z 가 aim 쪽
    M.setPosition(hp);
    const frame = new RoundedBoxGeometry(10.6, 5.6, 0.9, 3, 0.18);
    const catwalk = new RoundedBoxGeometry(10.6, 0.15, 1.6, 2, 0.05);
    catwalk.translate(0, -3.0, 0.6);
    const neck = new THREE.CylinderGeometry(0.45, 0.55, 3.2, 12);
    neck.translate(0, -4.2, -0.2);
    const head = [frame, catwalk, neck];
    for (let i = 0; i <= 10; i++) {
      const post = new THREE.CylinderGeometry(0.035, 0.035, 1.0, 6);
      post.translate(-5.2 + i * 1.04, -2.45, 1.35);
      head.push(post);
    }
    const rail = new THREE.CylinderGeometry(0.04, 0.04, 10.6, 6);
    rail.rotateZ(Math.PI / 2);
    rail.translate(0, -1.95, 1.35);
    head.push(rail);
    for (const g of head) steel.push(withUv(g.applyMatrix4(M)));
    const face = new THREE.PlaneGeometry(9.9, 4.9);
    face.translate(0, 0, 0.46);
    lamps.push(clean(face.applyMatrix4(M)));
    glowAt.push(new THREE.Vector3(0, 0, 1.6).applyMatrix4(M));
  }
  const s = new THREE.Mesh(mergeGeometries(steel), steelMat);
  s.castShadow = false;
  const l = new THREE.Mesh(mergeGeometries(lamps), lampMat);
  return { steel: s, lamps: l, glowAt };
}

// ---------- 전광판 틀 ----------
// 둥근 모서리 틀, 화면 둘레 테, 위 머리판(글씨), 두 다리는 H 형강. 쇠 부분 한 기하 + 머리판 하나.
export function makeBoardFrame(z, steelMat) {
  const parts = [];
  const frame = new RoundedBoxGeometry(36.4, 17.4, 1.4, 3, 0.35);
  frame.translate(0, 30, z);
  parts.push(frame);
  for (const s of [-1, 1]) {
    // H 형강 다리: 날개 두 장 + 가운데 판
    for (const fx of [-0.6, 0.6]) {
      const f = new THREE.BoxGeometry(0.12, 22, 1.3);
      f.translate(s * 12 + fx, 11, z);
      parts.push(f);
    }
    const web = new THREE.BoxGeometry(1.2, 22, 0.1);
    web.translate(s * 12, 11, z);
    parts.push(web);
    const foot = new RoundedBoxGeometry(2.4, 0.8, 2.4, 2, 0.1);
    foot.translate(s * 12, 0.4, z);
    parts.push(foot);
  }
  // 가로 보
  const beam = new THREE.BoxGeometry(25.4, 0.8, 0.8);
  beam.translate(0, 12, z);
  parts.push(beam);
  // 머리판 받침
  const cap = new RoundedBoxGeometry(22, 3.2, 1.2, 3, 0.3);
  cap.translate(0, 40.4, z);
  parts.push(cap);
  const steel = new THREE.Mesh(mergeGeometries(parts.map((g) => clean(g))), steelMat);
  const sign = canvasTex(1024, 128, (g, w, h) => {
    g.fillStyle = '#0d1422';
    g.fillRect(0, 0, w, h);
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, '#ffe27a');
    grd.addColorStop(1, '#ffb52e');
    g.fillStyle = grd;
    g.font = '400 92px Anton, Impact, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('HOME RUN DERBY', w / 2, h / 2 + 4);
  });
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(21, 2.6), new THREE.MeshBasicMaterial({ map: sign, toneMapped: false, color: new THREE.Color(1.3, 1.3, 1.3) }));
  plate.position.set(0, 40.4, z - 0.62);
  plate.rotation.y = Math.PI;
  return { steel, plate };
}

// ---------- 파울 폴 ----------
// 노란 둥근 기둥(+ 받침 고리)과 경기장 쪽 그물 날개
export function makeFoulPoles(spots) {
  const pole = [];
  const net = [];
  for (const p of spots) {
    const c = new THREE.CylinderGeometry(0.16, 0.2, 26, 20);
    c.translate(p.x, 13, p.z);
    pole.push(clean(c));
    const cap = new THREE.SphereGeometry(0.17, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    cap.translate(p.x, 26, p.z);
    pole.push(clean(cap));
    const ring = new THREE.TorusGeometry(0.24, 0.05, 6, 20);
    ring.rotateX(Math.PI / 2);
    ring.translate(p.x, 3.05, p.z);
    pole.push(clean(ring));
    // 날개: 기둥에서 경기장 안쪽(홈 쪽 아님, 공정 지역 쪽)으로 0.6m, 3~20m 높이
    const dir = new THREE.Vector3(-Math.sign(p.x), 0, 0); // 가운데(x=0) 쪽
    const w = new THREE.PlaneGeometry(0.6, 17);
    w.rotateY(Math.PI / 2);
    w.translate(p.x + dir.x * 0.38, 11.5, p.z);
    net.push(clean(w));
    const edge = new THREE.CylinderGeometry(0.03, 0.03, 17, 6);
    edge.translate(p.x + dir.x * 0.68, 11.5, p.z);
    pole.push(clean(edge));
  }
  const poleMat = new THREE.MeshStandardMaterial({ color: '#ffd23a', roughness: 0.35, metalness: 0.1, emissive: '#6a5000' });
  const netTex = canvasTex(64, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,214,60,.95)';
    g.lineWidth = 3;
    g.strokeRect(0, 0, w, h);
  });
  netTex.wrapS = netTex.wrapT = THREE.RepeatWrapping;
  netTex.repeat.set(4, 110);
  const netMat = new THREE.MeshBasicMaterial({ map: netTex, transparent: true, side: THREE.DoubleSide, depthWrite: false, alphaTest: 0.05 });
  return { pole: new THREE.Mesh(mergeGeometries(pole), poleMat), net: new THREE.Mesh(mergeGeometries(net), netMat) };
}

// ---------- 공 ----------
// 실제 야구공 실밥(두 잎이 맞물린 곡선)을 구면에서 계산해 등장방형 텍스처에 빨간 V 땀으로 그립니다.
// three 구 uv: x = -cos(u·2π)·sin(θ), y = cos θ, z = sin(u·2π)·sin θ, v = 1 - θ/π
export function ballTexture() {
  const W = 1024;
  const H = 512;
  const seam = (t) => {
    // 테니스공 곡선을 구에 올린 것(잎을 좁게 b=0.42). 축을 돌려 실밥이 극에 몰리지 않게 합니다.
    const a = 0.58;
    const b = 0.42;
    const v = new THREE.Vector3(a * Math.cos(t) + b * Math.cos(3 * t), a * Math.sin(t) - b * Math.sin(3 * t), 2 * Math.sqrt(a * b) * Math.sin(2 * t));
    v.normalize();
    return v.applyAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
  };
  const uvOf = (p) => {
    const th = Math.acos(Math.max(-1, Math.min(1, p.y)));
    let u = Math.atan2(p.z, -p.x) / (Math.PI * 2);
    if (u < 0) u += 1;
    return [u * W, th / Math.PI * H];
  };
  return canvasTex(W, H, (g) => {
    const r = rnd(17);
    g.fillStyle = '#f6f3ea';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 1800; i++) {
      g.fillStyle = `rgba(${200 + r() * 40},${190 + r() * 40},${170 + r() * 40},.18)`;
      g.fillRect(r() * W, r() * H, 1 + r() * 3, 1 + r() * 2);
    }
    // 가죽 이음 홈(가는 회색 선)
    const N = 1400;
    g.strokeStyle = 'rgba(150,140,125,.8)';
    g.lineWidth = 2;
    let prev = null;
    for (let i = 0; i <= N; i++) {
      const q = uvOf(seam((i / N) * Math.PI * 2));
      if (prev && Math.abs(q[0] - prev[0]) < W / 2) {
        g.beginPath();
        g.moveTo(prev[0], prev[1]);
        g.lineTo(q[0], q[1]);
        g.stroke();
      }
      prev = q;
    }
    // 빨간 V 땀 108개
    g.strokeStyle = '#c51f2c';
    g.lineWidth = 2.6;
    g.lineCap = 'round';
    const S = 108;
    for (let i = 0; i < S; i++) {
      const t = (i / S) * Math.PI * 2;
      const p = seam(t);
      const p2 = seam(t + 0.01);
      const tan = p2.clone().sub(p).normalize();
      const side = new THREE.Vector3().crossVectors(p, tan).normalize();
      for (const s of [-1, 1]) {
        const a = p.clone().addScaledVector(side, s * 0.075).addScaledVector(tan, -0.02).normalize();
        const b = p.clone().addScaledVector(tan, 0.025).normalize();
        const A = uvOf(a);
        const B = uvOf(b);
        if (Math.abs(A[0] - B[0]) > W / 2) continue;
        g.beginPath();
        g.moveTo(A[0], A[1]);
        g.lineTo(B[0], B[1]);
        g.stroke();
      }
    }
  });
}

// ---------- 관중석 위 벽(스위트 층) ----------
// 관중석 맨 위 통로(가로 1.5m)와 그 뒤 벽(세로 7.5m)에 바르는 그림. 가로 한 장이 24m 입니다.
// 아래부터: 통로 바닥과 난간, 띠 전광판(LED), 금속 테, 불 켜진 스위트 유리창(창틀·블라인드·사람 그림자), 금속 테, 위 외벽 판과 작은 등.
// 돌려주는 값: { map, emissiveMap, v }  v 는 통로 끝(벽 시작)의 세로 좌표입니다.
export function fasciaTextures() {
  const W = 2048;
  const H = 768;
  const walk = 1.5;
  const wall = 7.5;
  const total = walk + wall;
  const pxm = H / total; // 1m 가 몇 px 인지
  const yOf = (m) => H - m * pxm; // 아래에서 m 높이 → 캔버스 y
  const draw = (emit) => (g) => {
    const r = rnd(emit ? 77 : 77);
    g.fillStyle = emit ? '#000' : '#1a2232';
    g.fillRect(0, 0, W, H);
    // 통로 바닥(콘크리트)과 난간 그림자
    if (!emit) {
      g.fillStyle = '#3a414d';
      g.fillRect(0, yOf(walk), W, walk * pxm);
      for (let i = 0; i < 2600; i++) {
        const v = 40 + r() * 50;
        g.fillStyle = `rgba(${v},${v + 4},${v + 10},.35)`;
        g.fillRect(r() * W, yOf(walk) + r() * walk * pxm, 2, 2);
      }
      g.fillStyle = '#ffd23a';
      g.fillRect(0, yOf(0.12), W, 0.06 * pxm); // 통로 끝 노란 줄
    }
    // 띠 전광판 1.2m
    const b0 = walk;
    const b1 = walk + 1.2;
    g.fillStyle = emit ? '#000' : '#05070c';
    g.fillRect(0, yOf(b1), W, (b1 - b0) * pxm);
    const ads = [['HOME RUN DERBY', '#ffd23a'], ['SWING YOUR PHONE', '#ffffff'], ['PHONE CONTROLLER GAMES', '#7fd4ff'], ['QR 찍고 바로 참가', '#ff8a8f']];
    const seg = W / ads.length;
    ads.forEach(([t, c], i) => {
      g.fillStyle = emit ? c : c;
      g.font = `800 ${Math.round(0.72 * pxm)}px Anton, Impact, "Pretendard Variable", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      // 한 칸 안에 들어가게 글씨 크기를 줄입니다.
      const fit = Math.min(1, (seg * 0.84) / g.measureText(t).width);
      g.font = `800 ${Math.round(0.72 * pxm * fit)}px Anton, Impact, "Pretendard Variable", sans-serif`;
      g.globalAlpha = emit ? 0.9 : 1;
      g.fillText(t, seg * i + seg / 2, yOf((b0 + b1) / 2) + 2);
      g.globalAlpha = 1;
      g.fillStyle = emit ? 'rgba(255,255,255,.25)' : 'rgba(255,255,255,.4)';
      g.fillRect(seg * i, yOf(b1) + 4, 3, (b1 - b0) * pxm - 8);
    });
    // LED 점 격자
    g.fillStyle = 'rgba(0,0,0,.45)';
    for (let x = 0; x < W; x += 3) g.fillRect(x, yOf(b1), 1, (b1 - b0) * pxm);
    for (let y = yOf(b1); y < yOf(b0); y += 3) g.fillRect(0, y, W, 1);
    // 금속 테
    const trim = (m0, m1) => {
      if (emit) return;
      const gr = g.createLinearGradient(0, yOf(m1), 0, yOf(m0));
      gr.addColorStop(0, '#8d97a8');
      gr.addColorStop(0.5, '#5a6372');
      gr.addColorStop(1, '#2d333d');
      g.fillStyle = gr;
      g.fillRect(0, yOf(m1), W, (m1 - m0) * pxm);
    };
    trim(b1, b1 + 0.3);
    // 스위트 창 3.4m: 1.6m 마다 창틀, 안은 따뜻한 불빛, 블라인드 몇 개, 사람 그림자
    const s0 = b1 + 0.3;
    const s1 = s0 + 3.4;
    const pane = 1.6 * (W / 24);
    for (let x = 0, k = 0; x < W; x += pane, k++) {
      const lit = r() < 0.82;
      const blind = r() < 0.25;
      const warm = 0.75 + r() * 0.25;
      const top = yOf(s1) + 6;
      const hgt = (s1 - s0) * pxm - 12;
      if (emit) {
        if (lit) {
          const gr = g.createLinearGradient(0, top, 0, top + hgt);
          gr.addColorStop(0, `rgba(255,${Math.round(200 * warm)},${Math.round(130 * warm)},.75)`);
          gr.addColorStop(0.7, `rgba(255,${Math.round(180 * warm)},${Math.round(110 * warm)},.45)`);
          gr.addColorStop(1, 'rgba(120,80,50,.2)');
          g.fillStyle = gr;
          g.fillRect(x + 5, top, pane - 10, hgt);
        }
      } else {
        // 유리 너머 실내: 천장 등, 뒷벽, 난간
        const gr = g.createLinearGradient(0, top, 0, top + hgt);
        gr.addColorStop(0, lit ? '#c99a6a' : '#1d2433');
        gr.addColorStop(0.6, lit ? '#8a6248' : '#151b27');
        gr.addColorStop(1, lit ? '#4a3428' : '#0f141d');
        g.fillStyle = gr;
        g.fillRect(x + 5, top, pane - 10, hgt);
      }
      if (lit) {
        // 사람 그림자(머리·어깨) 0~3명
        const n = Math.floor(r() * 4);
        for (let i = 0; i < n; i++) {
          const px = x + 14 + r() * (pane - 28);
          const py = top + hgt * (0.45 + r() * 0.15);
          g.fillStyle = emit ? 'rgba(0,0,0,.85)' : 'rgba(30,20,16,.85)';
          g.beginPath();
          g.arc(px, py, 6.5, 0, Math.PI * 2);
          g.fill();
          g.beginPath();
          g.ellipse(px, py + 22, 15, 16, 0, Math.PI, 0);
          g.fill();
          g.fillRect(px - 15, py + 22, 30, hgt * 0.4);
        }
      }
      if (blind) {
        g.fillStyle = emit ? 'rgba(0,0,0,.7)' : 'rgba(200,196,186,.95)';
        const bh = hgt * (0.3 + r() * 0.5);
        g.fillRect(x + 5, top, pane - 10, bh);
        if (!emit) {
          g.fillStyle = 'rgba(0,0,0,.12)';
          for (let y = top; y < top + bh; y += 5) g.fillRect(x + 5, y, pane - 10, 1);
        }
      }
      if (!emit) {
        // 유리 반사(비스듬한 밝은 띠)와 창틀
        g.fillStyle = 'rgba(200,220,255,.08)';
        g.beginPath();
        g.moveTo(x + pane * 0.2, top);
        g.lineTo(x + pane * 0.45, top);
        g.lineTo(x + pane * 0.15, top + hgt);
        g.lineTo(x - pane * 0.1, top + hgt);
        g.fill();
        g.fillStyle = '#20262f';
        g.fillRect(x, yOf(s1), 6, (s1 - s0) * pxm);
        g.fillRect(x, yOf(s1), pane, 6);
        g.fillRect(x, yOf(s0) - 6, pane, 6);
        g.fillStyle = 'rgba(160,170,185,.5)';
        g.fillRect(x + 6, yOf(s0) - hgt * 0.22, pane - 6, 2); // 안쪽 난간
      }
    }
    trim(s1, s1 + 0.3);
    // 위 외벽 판(나머지)과 판 이음매, 위 끝 작은 등
    const u0 = s1 + 0.3;
    if (!emit) {
      const gr = g.createLinearGradient(0, 0, 0, yOf(u0));
      gr.addColorStop(0, '#2a3448');
      gr.addColorStop(1, '#1c2536');
      g.fillStyle = gr;
      g.fillRect(0, 0, W, yOf(u0));
      g.fillStyle = 'rgba(0,0,0,.35)';
      for (let x = 0; x < W; x += pane / 2) g.fillRect(x, 0, 2, yOf(u0));
      g.fillRect(0, yOf(u0) * 0.5, W, 2);
      g.fillStyle = 'rgba(255,255,255,.05)';
      for (let x = 2; x < W; x += pane / 2) g.fillRect(x, 0, 1, yOf(u0));
    }
    for (let x = pane / 4; x < W; x += pane / 2) {
      g.fillStyle = emit ? 'rgba(255,240,210,.9)' : '#fff6e0';
      g.beginPath();
      g.ellipse(x, yOf(total - 0.35), 5, 3, 0, 0, Math.PI * 2);
      g.fill();
    }
  };
  const map = canvasTex(W, H, draw(false));
  const emissiveMap = canvasTex(W, H, draw(true));
  for (const t of [map, emissiveMap]) t.wrapS = THREE.RepeatWrapping;
  // 관중석 그릇의 가로 uv 는 안에서 보면 오른쪽에서 왼쪽으로 커지므로, 글씨가 뒤집히지 않게 음수로 줍니다.
  return { map, emissiveMap, v: walk / total, uPerM: -1 / 24 };
}
