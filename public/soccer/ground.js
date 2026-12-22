// 경기장 둘레 재질: 잔디 법선·거칠기, 고무 트랙, 콘크리트, 하늘 환경맵. 그림만 맡습니다.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

const rng = (seed) => {
  let a = seed >>> 0;
  return () => ((a = (Math.imul(1664525, a) + 1013904223) >>> 0) / 4294967296);
};
function canvas(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  return c;
}
/** data 가 참이면 법선·거칠기처럼 색이 아닌 그림입니다. */
function tex(c, repeat, data) {
  const t = new THREE.CanvasTexture(c);
  if (!data) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 8;
  return t;
}
// 높이 그림(빨강 채널)에서 이어지는 법선 지도를 만듭니다.
function normalsOf(height, strength) {
  const n = height.width;
  const src = height.getContext('2d').getImageData(0, 0, n, n).data;
  const at = (x, y) => src[(((y + n) % n) * n + ((x + n) % n)) * 4] / 255;
  return canvas(n, n, (g) => {
    const img = g.createImageData(n, n);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
        const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
        const l = Math.hypot(dx, dy, 1);
        const k = (y * n + x) * 4;
        img.data[k] = 127.5 - (dx / l) * 127.5;
        img.data[k + 1] = 127.5 + (dy / l) * 127.5;
        img.data[k + 2] = 127.5 + 127.5 / l;
        img.data[k + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
  });
}
let blades;
/** 잔디 포기 결. size 는 무늬 한 장이 덮는 길이(m), w·h 는 면의 크기(m). */
export function grassNormal(w, h, size = 4) {
  if (!blades) {
    blades = normalsOf(canvas(256, 256, (g, n) => {
      const r = rng(11);
      g.fillStyle = '#404040';
      g.fillRect(0, 0, n, n);
      // 뭉치(큰 굴곡) 위에 잎사귀를 얹습니다. 가장자리를 넘는 획은 반대편에도 그립니다.
      const wrap = (x, y, draw) => { for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) draw(x + ox, y + oy); };
      for (let i = 0; i < 260; i++) {
        const x = r() * n, y = r() * n, rad = 6 + r() * 12, v = 90 + r() * 90;
        wrap(x, y, (px, py) => {
          const gr = g.createRadialGradient(px, py, 0, px, py, rad);
          gr.addColorStop(0, `rgba(${v},${v},${v},.7)`);
          gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
          g.fillStyle = gr;
          g.fillRect(px - rad, py - rad, rad * 2, rad * 2);
        });
      }
      g.lineWidth = 2;
      for (let i = 0; i < 2600; i++) {
        const x = r() * n, y = r() * n, a = -1.57 + (r() - 0.5) * 1.6, len = 4 + r() * 8, v = Math.floor(80 + r() * 175);
        g.strokeStyle = `rgba(${v},${v},${v},.8)`;
        wrap(x, y, (px, py) => { g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len); g.stroke(); });
      }
    }), 2.2);
  }
  return tex(blades, [w / size, h / size], true);
}
/** 깎은 방향에 따라 줄무늬마다 윤기가 다른 거칠기 지도. */
export function stripeRoughness(stripes) {
  return tex(canvas(512, 128, (g, w, h) => {
    const r = rng(29);
    for (let i = 0; i < stripes; i++) {
      g.fillStyle = i % 2 ? '#f2f2f2' : '#bcbcbc';
      g.fillRect((i * w) / stripes, 0, w / stripes + 1, h);
    }
    for (let i = 0; i < 2500; i++) {
      g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},.09)`;
      g.fillRect(r() * w, r() * h, 3 + r() * 6, 3 + r() * 6);
    }
  }), null, true);
}
/** 붉은 고무 트랙: 잔 알갱이와 흰 레인 선. w×h 는 바깥 크기, margin 은 잔디 둘레로 드러나는 폭(m). */
export function trackMaterial(w, h, margin, low) {
  const ppm = 12;
  const map = tex(canvas(Math.round(w * ppm), Math.round(h * ppm), (g, W, H) => {
    const r = rng(41);
    g.fillStyle = '#a84e3a';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 90000; i++) {
      g.fillStyle = r() < 0.5 ? 'rgba(70,20,14,.35)' : 'rgba(232,150,120,.3)';
      g.fillRect(r() * W, r() * H, 2, 2);
    }
    for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(60,24,18,${0.03 + r() * 0.05})`;
      g.beginPath();
      g.ellipse(r() * W, r() * H, 10 + r() * 50, 6 + r() * 20, r() * 3, 0, 7);
      g.fill();
    }
    g.strokeStyle = 'rgba(244,238,228,.9)';
    g.lineWidth = 0.09 * ppm;
    for (let m = 0.5; m < margin - 0.4; m += 1.22) {
      g.beginPath();
      g.roundRect(m * ppm, m * ppm, W - 2 * m * ppm, H - 2 * m * ppm, (margin - m + 2) * ppm);
      g.stroke();
    }
  }));
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.9 });
  if (!low) {
    mat.normalMap = finish('clean_asphalt-nor_gl', [w / 2.5, h / 2.5], true);
    mat.roughnessMap = finish('clean_asphalt-Rough', [w / 2.5, h / 2.5], true);
    mat.roughness = 1;
  }
  return mat;
}
const loader = new THREE.TextureLoader();
function finish(name, repeat, data) {
  const t = loader.load(`/burger/finish/${name}.webp`);
  if (!data) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 8;
  return t;
}
/** 둘레 잔디(사진 무늬 + 법선). */
export function lawnMaterial(size, low) {
  const map = loader.load('/golf/nature/leafy_grass.webp');
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(size / 7, size / 7);
  map.anisotropy = 8;
  // 사진은 누런 풀이 섞여 있어 초록 쪽으로 눌러 경기장과 색을 맞춥니다.
  const mat = new THREE.MeshStandardMaterial({ map, color: '#86c07a', roughness: 0.95 });
  if (!low) mat.normalMap = grassNormal(size, size, 3);
  return mat;
}
/** 콘크리트. 무늬는 boxUV 로 맞춘 2m 눈금에 깔립니다. */
export function concreteMaterial(color, low) {
  const mat = new THREE.MeshStandardMaterial({ color, map: finish('concrete_tiles_02-Diffuse'), roughness: 0.88 });
  if (!low) mat.normalMap = finish('concrete_tiles_02-nor_gl', null, true);
  return mat;
}
/** 상자 면마다 실제 길이에 맞게 UV 를 늘립니다(긴 벽에서 무늬가 늘어지지 않게). */
export function boxUV(w, h, d, size = 2) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  const faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let i = 0; i < uv.count; i++) {
    const [u, v] = faces[Math.floor(i / 4)];
    uv.setXY(i, (uv.getX(i) * u) / size, (uv.getY(i) * v) / size);
  }
  return geo;
}
/** 맑은 하늘과 초록 지면을 비추는 환경맵. 금속·유리·선수 옷에 은은한 반사를 줍니다. */
export function skyEnvironment(renderer, sunDirection) {
  const sky = new Sky();
  sky.scale.setScalar(900);
  const u = sky.material.uniforms;
  u.turbidity.value = 4;
  u.rayleigh.value = 1.4;
  u.mieCoefficient.value = 0.004;
  u.mieDirectionalG.value = 0.8;
  u.sunPosition.value.copy(sunDirection).normalize();
  const ground = new THREE.Mesh(new THREE.CircleGeometry(800, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#46663a' }));
  ground.position.y = -4;
  const env = new THREE.Scene();
  env.add(sky, ground);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(env, 0.02, 0.1, 1000).texture;
  pmrem.dispose();
  for (const m of [sky, ground]) { m.geometry.dispose(); m.material.dispose(); }
  return texture;
}
