// 서킷 시각 요소와 아이템: 도로·연석·벽, 출발 아치, 관중석, 나무와 산, 하늘, 아이템 상자·바나나·유도탄·번개.
// 카트와 운전자는 kartmodel.js 에 있습니다.
// 전부 코드로 만든 도형과 캔버스 텍스처입니다. 외부 에셋은 쓰지 않습니다.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { canvasTex, glowTex } from './textures.js';

export { glowTex };

// 하늘 구름·번개 모양은 씨앗 난수(매번 같은 하늘)
let seed = 917;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const rnd = (a, b) => a + rand() * (b - a);

// ---------------------------------------------------------------
// 아이템전 소품: 아이템 상자, 바나나 껍질, 유도탄, 번개
// ---------------------------------------------------------------
// 상자 면: 무지개 테두리 + 가운데 큰 물음표. 글꼴이 준비된 뒤(처음 상자를 만들 때) 그립니다.
const drawBox = (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, w, h);
  ['#ff5a5f', '#ffb347', '#ffe14a', '#5ee07a', '#3ab4ff', '#c77dff'].forEach((c, i, a) => gr.addColorStop(i / (a.length - 1), c));
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,.18)';
  g.fillRect(18, 18, w - 36, h - 36);
  g.clearRect(30, 30, w - 60, h - 60);
  g.fillStyle = 'rgba(255,255,255,.14)';
  g.fillRect(30, 30, w - 60, h - 60);
  g.font = '400 176px Anton, Impact, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 14;
  g.strokeStyle = 'rgba(40,20,80,.85)';
  g.strokeText('?', w / 2, h / 2 + 10);
  g.fillStyle = '#ffffff';
  g.fillText('?', w / 2, h / 2 + 10);
};
let boxMat = null;
// 바닥에 번지는 부드러운 그림자(아이템 공통)
const softShadowTex = canvasTex(64, 64, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  gr.addColorStop(0, 'rgba(0,0,0,.75)');
  gr.addColorStop(0.55, 'rgba(0,0,0,.35)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
});
const shadowMat = new THREE.MeshBasicMaterial({ map: softShadowTex, color: '#000', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
const shadowGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const softShadow = (size, opacity = 1) => {
  const m = new THREE.Mesh(shadowGeo, opacity === 1 ? shadowMat : Object.assign(shadowMat.clone(), { opacity }));
  m.scale.set(size, 1, size);
  m.renderOrder = -1;
  return m;
};

// 상자: 모서리가 둥근 유리 상자(무지개 테 + 물음표 면) 안에 빛나는 보석
const boxCoreMat = new THREE.MeshStandardMaterial({ color: '#fff1b0', emissive: '#ffcf4a', emissiveIntensity: 0.9, roughness: 0.15, metalness: 0.4, flatShading: true });
const boxGeo = new RoundedBoxGeometry(1.25, 1.25, 1.25, 4, 0.16);
const boxCoreGeo = new THREE.IcosahedronGeometry(0.3, 0);

export function makeItemBox() {
  const g = new THREE.Group();
  const spin = new THREE.Group();
  if (!boxMat) {
    const tex = canvasTex(256, 256, drawBox);
    boxMat = new THREE.MeshPhysicalMaterial({ map: tex, transparent: true, opacity: 0.84, roughness: 0.08, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.05, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.3, depthWrite: false, side: THREE.FrontSide }); // 앞면만: 뒷면 물음표가 비쳐 겹쳐 보이지 않게
  }
  const cube = new THREE.Mesh(boxGeo, boxMat);
  cube.renderOrder = 2;
  const core = new THREE.Mesh(boxCoreGeo, boxCoreMat);
  spin.add(cube, core);
  spin.position.y = 1.15;
  g.add(spin);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#fff2b0', transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.position.y = 1.15;
  glow.scale.set(3, 3, 1);
  g.add(glow);
  const shadow = softShadow(1.7);
  shadow.position.y = 0.03;
  g.add(shadow);
  g.userData = { spin, core, glow, shadow };
  return g;
}

// 바나나 껍질: 컵처럼 오목한 두꺼운 껍질 네 갈래가 바닥으로 늘어지고, 가운데 속대와 휜 꼭지.
// 겉(노랑, 갈색 반점·결) 한 메시, 속(크림색) 한 메시로 합칩니다.
const peelTex = canvasTex(256, 256, (g, w, h) => {
  const gr = g.createLinearGradient(0, h, 0, 0); // v 0 = 뿌리, 1 = 끝
  gr.addColorStop(0, '#c9c23a');
  gr.addColorStop(0.18, '#f6d33a');
  gr.addColorStop(0.8, '#ffd84a');
  gr.addColorStop(1, '#e7b43a');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(150,110,20,.35)';
  g.lineWidth = 2;
  for (let x = 12; x < w; x += 22) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + 6, h);
    g.stroke();
  }
  let sd = 5;
  const r = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 70; i++) {
    g.fillStyle = `rgba(90,55,15,${0.35 + r() * 0.4})`;
    g.beginPath();
    g.ellipse(r() * w, r() * h * 0.9, 1.5 + r() * 4, 1.5 + r() * 3, r() * 3, 0, Math.PI * 2);
    g.fill();
  }
  // 끝은 갈색으로 말라 있음
  g.fillStyle = 'rgba(110,70,20,.55)';
  g.fillRect(0, 0, w, h * 0.05);
});
// 껍질 갈래는 한 기하를 겉(노랑 무늬)과 속(크림색)으로 두 번 그립니다. 두 겹을 띄워 겹치면 줄무늬처럼 깜빡여서입니다.
// 갈래 면은 안쪽(속대 쪽)이 앞면이라 겉은 뒷면, 속은 앞면으로 그립니다. 속대·꼭지는 겉 재질로 양면.
const peelMat = new THREE.MeshStandardMaterial({ map: peelTex, roughness: 0.5, side: THREE.BackSide });
const stemMat = new THREE.MeshStandardMaterial({ map: peelTex, roughness: 0.5 });
const peelIn = new THREE.MeshStandardMaterial({ color: '#f1e6bd', roughness: 0.85, side: THREE.FrontSide });
let bananaGeo = null;
function buildBananaGeo() {
  const outer = [], inner = [], solid = [];
  // 한 갈래: 꼭대기(속대 끝)에서 시작해 밖으로 벌어지며 바닥까지 늘어지는 넓은 껍질. 폭 방향으로 오목. 틀: 갈래 방향 +Z
  const TOP = 0.56;
  const petal = (len, wid, droop) => {
    const g = new THREE.PlaneGeometry(1, 1, 6, 16);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) + 0.5; // 0..1 폭
      const t = p.getY(i) + 0.5; // 0 꼭대기 → 1 끝
      const halfW = wid * Math.sin(Math.min(1, 0.18 + t * 1.1) * Math.PI * 0.62) * (1 - Math.pow(t, 3) * 0.6);
      const x = (u - 0.5) * 2 * halfW;
      const radial = 0.07 + len * Math.sin(t * Math.PI * 0.5);
      let y = TOP * Math.pow(1 - t, droop) + 0.02;
      const cup = (u - 0.5) * (u - 0.5) * 4 * halfW * 0.45;
      y += cup * (0.3 + t);
      // 끝은 바닥에서 살짝 들림
      if (t > 0.85) y += (t - 0.85) * 0.25;
      p.setXYZ(i, x, Math.max(0.012, y), radial);
    }
    g.computeVertexNormals();
    return g;
  };
  for (let i = 0; i < 4; i++) {
    const rot = new THREE.Matrix4().makeRotationY((i * Math.PI) / 2 + 0.35 + (i % 2) * 0.18);
    const len = 0.5 + (i % 2) * 0.1;
    const droop = 1.7 + (i % 2) * 0.5;
    const pg = petal(len, 0.2, droop).applyMatrix4(rot);
    outer.push(pg);
    inner.push(pg.clone());
  }
  // 속대(꼭대기에서 위로 휜 꼭지) + 검은 끝. 꼭대기 아래는 껍질들이 모이는 통통한 마디
  const stemCurve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.38, 0), new THREE.Vector3(0, 0.6, 0.02), new THREE.Vector3(0.03, 0.76, 0.07), new THREE.Vector3(0.08, 0.84, 0.15)]);
  const stem = new THREE.TubeGeometry(stemCurve, 12, 0.07, 10, false);
  const sp = stem.attributes.position;
  const uv = stem.attributes.uv;
  for (let i = 0; i < sp.count; i++) uv.setXY(i, uv.getY(i) * 0.3, 0.02 + uv.getX(i) * 0.12); // 뿌리 쪽 초록·노랑
  solid.push(stem);
  const knot = new THREE.SphereGeometry(0.1, 14, 10).scale(1, 0.7, 1).translate(0, 0.5, 0);
  const kuv = knot.attributes.uv;
  for (let i = 0; i < kuv.count; i++) kuv.setXY(i, kuv.getX(i), 0.1 + kuv.getY(i) * 0.2);
  solid.push(knot);
  const tip = new THREE.CylinderGeometry(0.045, 0.06, 0.07, 10).rotateX(0.75).translate(0.09, 0.86, 0.17);
  const tuv = tip.attributes.uv;
  for (let i = 0; i < tuv.count; i++) tuv.setXY(i, 0.5, 0.01);
  solid.push(tip);
  const strip = (list) => mergeGeometries(list.map((g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); return g.index ? g.toNonIndexed() : g; }));
  return { outer: strip(outer), inner: strip(inner), solid: strip(solid) };
}
export function makeBanana() {
  if (!bananaGeo) bananaGeo = buildBananaGeo();
  const g = new THREE.Group();
  g.add(new THREE.Mesh(bananaGeo.outer, peelMat));
  g.add(new THREE.Mesh(bananaGeo.solid, stemMat));
  g.add(new THREE.Mesh(bananaGeo.inner, peelIn));
  const shadow = softShadow(1.55, 0.85);
  shadow.position.y = 0.02;
  g.add(shadow);
  g.scale.setScalar(1.25);
  return g;
}

// 유도탄: 회전체 몸통(둥근 흰 머리, 빨간 몸, 노랑·검정 띠, 좁아지는 꼬리, 금속 분사구) + 날개 넷 + 뒤쪽 불꽃. 앞 +X.
const misTex = canvasTex(64, 512, (g, w, h) => {
  // v 0 = 꼬리(분사구) → 1 = 머리 끝. 캔버스 아래가 v 0.
  const band = (v0, v1, c) => { g.fillStyle = c; g.fillRect(0, (1 - v1) * h, w, (v1 - v0) * h); };
  band(0, 0.08, '#3a3d44');
  band(0.08, 0.66, '#e8343a');
  band(0.66, 1, '#f4f4f0');
  // 노랑·검정 사선 띠
  for (let y = (1 - 0.66) * h; y < (1 - 0.6) * h; y += 1) {
    for (let x = 0; x < w; x++) {
      if (((x + y) >> 3) % 2) { g.fillStyle = '#16181d'; g.fillRect(x, y, 1, 1); } else { g.fillStyle = '#ffd23a'; g.fillRect(x, y, 1, 1); }
    }
  }
  band(0.3, 0.32, '#f4f4f0');
  // 패널 이음선·리벳
  g.fillStyle = 'rgba(0,0,0,.35)';
  for (const v of [0.2, 0.44]) g.fillRect(0, (1 - v) * h, w, 2);
  for (let x = 4; x < w; x += 8) for (const v of [0.205, 0.445]) g.fillRect(x, (1 - v) * h - 5, 2, 2);
}, { linear: false });
const misMat = new THREE.MeshPhysicalMaterial({ map: misTex, roughness: 0.32, metalness: 0.15, clearcoat: 0.8, clearcoatRoughness: 0.15 });
const misFin = new THREE.MeshStandardMaterial({ color: '#c9ced8', roughness: 0.3, metalness: 0.85 });
let misGeo = null;
function buildMissileGeo() {
  // 단면(반지름, 축 위치): 꼬리 분사구 → 몸 → 둥근 머리
  const pts = [];
  pts.push(new THREE.Vector2(0.001, -0.78), new THREE.Vector2(0.12, -0.78), new THREE.Vector2(0.14, -0.74), new THREE.Vector2(0.16, -0.66));
  pts.push(new THREE.Vector2(0.2, -0.56), new THREE.Vector2(0.22, -0.45), new THREE.Vector2(0.22, 0.3));
  for (let k = 1; k <= 10; k++) {
    const a = (k / 10) * (Math.PI / 2);
    pts.push(new THREE.Vector2(0.22 * Math.cos(a), 0.3 + 0.62 * Math.sin(a)));
  }
  pts[pts.length - 1].x = 0.001;
  const body = new THREE.LatheGeometry(pts, 28);
  // v 를 축 위치로 다시 매김(꼬리 0 → 머리 1)
  const p = body.attributes.position, uv = body.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setY(i, (p.getY(i) + 0.78) / 1.7);
  body.rotateZ(-Math.PI / 2); // 축 Y → +X
  // 날개: 뒤로 젖힌 사다리꼴을 두께 있게 뽑기
  const sh = new THREE.Shape();
  sh.moveTo(0, 0);
  sh.lineTo(0.34, 0);
  sh.lineTo(0.18, 0.26);
  sh.lineTo(0.02, 0.26);
  sh.lineTo(0, 0);
  const fins = [];
  for (let i = 0; i < 4; i++) {
    const f = new THREE.ExtrudeGeometry(sh, { depth: 0.024, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.006, bevelSegments: 2 });
    f.translate(-0.7, 0.18, -0.012);
    f.rotateX((i * Math.PI) / 2 + Math.PI / 4);
    fins.push(f);
  }
  const ring = new THREE.TorusGeometry(0.15, 0.022, 8, 24).rotateY(Math.PI / 2).translate(-0.75, 0, 0);
  for (const g of [...fins, ring]) for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  return { body, fins: mergeGeometries([...fins.map((g) => (g.index ? g.toNonIndexed() : g)), ring.toNonIndexed()]) };
}
export function makeMissile() {
  if (!misGeo) misGeo = buildMissileGeo();
  const g = new THREE.Group();
  g.add(new THREE.Mesh(misGeo.body, misMat));
  g.add(new THREE.Mesh(misGeo.fins, misFin));
  const fire = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#ffb347', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.95 }));
  fire.position.x = -0.95;
  fire.scale.set(1.1, 1.1, 1);
  g.add(fire);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#ff6a5a', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.35 }));
  halo.position.x = -0.6;
  halo.scale.set(2.2, 2.2, 1);
  g.add(halo);
  g.userData = { fire };
  return g;
}

// 번개 줄기: 하늘에서 카트로 떨어지는 지그재그 띠(빛나는 판 두 장을 엇갈려 세움)
const boltTex = canvasTex(64, 512, (g, w, h) => {
  const pts = [[w / 2, 0]];
  for (let y = 40; y < h; y += 40 + rand() * 30) pts.push([w / 2 + (rand() - 0.5) * w * 0.7, y]);
  pts.push([w / 2, h]);
  for (const [lw, col] of [[22, 'rgba(160,140,255,.35)'], [10, 'rgba(220,220,255,.85)'], [4, '#ffffff']]) {
    g.strokeStyle = col;
    g.lineWidth = lw;
    g.lineJoin = 'round';
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  }
});
export function makeBolt() {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ map: boltTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, opacity: 0 });
  for (const r of [0, Math.PI / 2]) {
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 26), mat);
    pl.position.y = 13;
    pl.rotation.y = r;
    g.add(pl);
  }
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#cfc4ff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
  flash.position.y = 0.8;
  flash.scale.set(7, 7, 1);
  g.add(flash);
  g.userData = { mat, flash };
  g.visible = false;
  return g;
}

// 하늘: 노을 그라데이션 돔 + 해
export function makeSky() {
  const g = new THREE.Group();
  const tex = canvasTex(8, 256, (c, w, h) => {
    const gr = c.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#2a3f86');
    gr.addColorStop(0.38, '#7a68b8');
    gr.addColorStop(0.58, '#f09a7a');
    gr.addColorStop(0.68, '#ffc58a');
    gr.addColorStop(0.7, '#ffd9a6');
    gr.addColorStop(1, '#ffd9a6');
    c.fillStyle = gr;
    c.fillRect(0, 0, w, h);
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1800, 24, 16), new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, depthWrite: false }));
  dome.renderOrder = -10;
  g.add(dome);
  const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: '#fff0c0', fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  sun.scale.set(420, 420, 1);
  sun.position.set(-1100, 260, -900);
  g.add(sun);
  // 구름
  const cloudTex = canvasTex(128, 64, (c, w, h) => {
    for (let i = 0; i < 26; i++) {
      const gr = c.createRadialGradient(rnd(20, 108), rnd(20, 44), 0, 64, 32, rnd(14, 28));
      gr.addColorStop(0, 'rgba(255,236,220,.5)');
      gr.addColorStop(1, 'rgba(255,236,220,0)');
      c.fillStyle = gr;
      c.fillRect(0, 0, w, h);
    }
  });
  for (let i = 0; i < 18; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, fog: false, transparent: true, depthWrite: false, opacity: rnd(0.5, 0.9) }));
    const a = rnd(0, Math.PI * 2);
    s.scale.set(rnd(260, 520), rnd(90, 170), 1);
    s.position.set(Math.cos(a) * 1300, rnd(160, 420), Math.sin(a) * 1300);
    g.add(s);
  }
  return g;
}

// ---------------------------------------------------------------
// 먼지·불꽃 파티클 풀
// ---------------------------------------------------------------
export function makePuffs(scene, count = 160) {
  const items = [];
  const mat = (c) => new THREE.SpriteMaterial({ map: glowTex, color: c, transparent: true, depthWrite: false, opacity: 0 });
  for (let i = 0; i < count; i++) {
    const s = new THREE.Sprite(mat('#d9c59a'));
    s.visible = false;
    scene.add(s);
    items.push({ s, life: 0, max: 1, vx: 0, vy: 0, vz: 0, size: 1, grow: 1, a: 0.6 });
  }
  let cur = 0;
  return {
    spawn(x, y, z, vx, vy, vz, color, size, life, a = 0.6, grow = 2.2) {
      const p = items[cur++ % items.length];
      p.s.visible = true;
      p.s.position.set(x, y, z);
      p.s.material.color.set(color);
      p.vx = vx; p.vy = vy; p.vz = vz;
      p.size = size; p.life = life; p.max = life; p.a = a; p.grow = grow;
    },
    update(dt) {
      for (const p of items) {
        if (p.life <= 0) continue;
        p.life -= dt;
        if (p.life <= 0) { p.s.visible = false; continue; }
        const k = p.life / p.max;
        p.s.position.x += p.vx * dt;
        p.s.position.y += p.vy * dt;
        p.s.position.z += p.vz * dt;
        const sz = p.size * (1 + (1 - k) * p.grow);
        p.s.scale.set(sz, sz, 1);
        p.s.material.opacity = p.a * k;
      }
    }
  };
}
