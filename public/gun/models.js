// 좀비 건 아케이드 모델: 세 구역(폐허 거리 · 버려진 쇼핑몰 · 지하 주차장)과 길 위 구급 상자. 좀비는 zombie.js.
// 외부 파일 없이 기하와 캔버스 그림으로 만듭니다. 길(레일)은 -Z 방향으로 곧게 뻗어 있습니다.
// 움직이지 않는 것은 재질별로 하나로 합쳐(40m 구간마다 한 덩어리) 그리기 호출을 줄입니다.
// 색 차이·때·녹은 꼭짓점 색으로, 판 무늬·글자는 캔버스 질감으로 넣습니다.
import * as THREE from 'three';
import { Structure, surface } from '/common/sport-venues.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { t as tr } from '/common/i18n.js';
import './i18n.js';
import { makeZombie, KINDS, warmZombies, setZombieIdle, zombieLodStats } from './zombie.js';
import { Batch, seeded, vnoise, rbox, taperTube, shellGeo, ellipsoid, mat4, canvasTex, prep, paint, merge } from './geo.js';

export { makeZombie, KINDS, warmZombies, setZombieIdle, zombieLodStats };

// 거리 배치는 씨앗 난수로(매번 같은 거리)
let R = seeded(20261207);
const rnd = (a, b) => a + R() * (b - a);
const pick = (arr) => arr[Math.floor(R() * arr.length)];

// ================================================================
// 캔버스 그림(질감)
// ================================================================
function speckle(g, w, h, n, base, amp, size = 2) {
  for (let i = 0; i < n; i++) {
    const v = Math.floor(base + (R() - 0.5) * amp);
    g.fillStyle = `rgb(${v},${v},${v + 2})`;
    g.fillRect(R() * w, R() * h, size * R() + 1, size * R() + 1);
  }
}
function cracks(g, w, h, n, color = 'rgba(0,0,0,0.35)') {
  g.strokeStyle = color;
  g.lineWidth = 1.2;
  for (let i = 0; i < n; i++) {
    let x = R() * w;
    let y = R() * h;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 7; k++) {
      x += (R() - 0.5) * 50;
      y += (R() - 0.3) * 40;
      g.lineTo(x, y);
    }
    g.stroke();
  }
}
let TX = null;
function textures() {
  if (TX) return TX;
  TX = {};
  TX.asphalt = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#2b2d33';
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 12000, 52, 44);
    speckle(g, w, h, 1500, 90, 40, 1);
    cracks(g, w, h, 7);
    // 덧씌운 땜질 자국
    for (let i = 0; i < 4; i++) {
      g.fillStyle = 'rgba(10,10,14,0.35)';
      g.fillRect(R() * w, R() * h, rnd(50, 150), rnd(30, 80));
    }
  });
  TX.concrete = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#6c6e70';
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 9000, 112, 40);
    cracks(g, w, h, 5, 'rgba(0,0,0,0.28)');
    for (let i = 0; i < 6; i++) {
      const x = R() * w;
      const gr = g.createLinearGradient(x, 0, x, h);
      gr.addColorStop(0, 'rgba(30,28,24,0.0)');
      gr.addColorStop(0.5, 'rgba(30,28,24,0.18)');
      gr.addColorStop(1, 'rgba(30,28,24,0.0)');
      g.fillStyle = gr;
      g.fillRect(x, 0, rnd(6, 30), h);
    }
  });
  // 보도 블록(50cm 판, 줄눈)
  TX.paving = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#77787a';
    g.fillRect(0, 0, w, h);
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        const v = 112 + Math.floor(rnd(-14, 14));
        g.fillStyle = `rgb(${v},${v},${v - 2})`;
        g.fillRect(c * 128 + 3, r * 128 + 3, 122, 122);
      }
    }
    speckle(g, w, h, 6000, 115, 46);
    cracks(g, w, h, 3, 'rgba(0,0,0,0.3)');
    g.fillStyle = 'rgba(0,0,0,0.5)';
    for (let i = 0; i <= 4; i++) {
      g.fillRect(i * 128 - 2, 0, 4, h);
      g.fillRect(0, i * 128 - 2, w, 4);
    }
  });
  // 건물 겉면: 8m x 8m 한 칸에 창 4x4(창틀·창턱·블라인드)
  const facadeDraw = (lit) => (g, w, h) => {
    if (!lit) {
      g.fillStyle = '#8a8a8e';
      g.fillRect(0, 0, w, h);
      // 벽돌 줄
      for (let y = 0; y < h; y += 8) {
        g.fillStyle = 'rgba(0,0,0,0.16)';
        g.fillRect(0, y, w, 1);
        for (let x = (y / 8) % 2 ? 0 : 8; x < w; x += 16) g.fillRect(x, y, 1, 8);
      }
      speckle(g, w, h, 5000, 128, 50);
      cracks(g, w, h, 3);
    } else {
      g.fillStyle = '#000';
      g.fillRect(0, 0, w, h);
    }
    const cw = w / 4;
    const ch = h / 4;
    const seed = [];
    for (let r = 0; r < 16; r++) seed.push(R());
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        const x = c * cw + cw * 0.18;
        const y = r * ch + ch * 0.2;
        const ww = cw * 0.64;
        const hh = ch * 0.58;
        const on = seed[r * 4 + c] < 0.13;
        if (!lit) {
          // 창틀(밝은 테) + 유리(어둠) + 블라인드 일부 + 아래 창턱 그림자
          g.fillStyle = '#c9c4b8';
          g.fillRect(x - 4, y - 4, ww + 8, hh + 8);
          g.fillStyle = '#10131a';
          g.fillRect(x, y, ww, hh);
          g.fillStyle = 'rgba(150,170,200,0.16)';
          g.fillRect(x, y, ww, hh * 0.14);
          if (seed[r * 4 + c] > 0.6) {
            g.fillStyle = 'rgba(180,170,150,0.35)';
            for (let b = 0; b < hh * 0.4; b += 4) g.fillRect(x, y + b, ww, 2);
          }
          if (seed[r * 4 + c] > 0.85) {
            // 깨진 창
            g.strokeStyle = 'rgba(200,210,230,0.5)';
            g.lineWidth = 1;
            g.beginPath();
            g.moveTo(x + ww * 0.3, y);
            g.lineTo(x + ww * 0.5, y + hh * 0.5);
            g.lineTo(x + ww, y + hh * 0.6);
            g.moveTo(x + ww * 0.5, y + hh * 0.5);
            g.lineTo(x + ww * 0.2, y + hh);
            g.stroke();
          }
          g.fillStyle = '#2a2a2e';
          g.fillRect(x + ww * 0.5 - 1.5, y, 3, hh);
          g.fillStyle = '#d8d2c4';
          g.fillRect(x - 8, y + hh + 4, ww + 16, 6);
          g.fillStyle = 'rgba(0,0,0,0.35)';
          g.fillRect(x - 8, y + hh + 10, ww + 16, 8);
          // 창 아래 흘러내린 때
          const gr = g.createLinearGradient(0, y + hh + 10, 0, y + hh + 60);
          gr.addColorStop(0, 'rgba(20,16,12,0.35)');
          gr.addColorStop(1, 'rgba(20,16,12,0)');
          g.fillStyle = gr;
          g.fillRect(x, y + hh + 10, ww, 50);
        } else if (on) {
          g.fillStyle = R() < 0.3 ? '#ff9a4d' : '#ffd88a';
          g.fillRect(x, y, ww, hh);
          g.fillStyle = 'rgba(0,0,0,0.55)';
          g.fillRect(x + ww * 0.5 - 1.5, y, 3, hh);
          for (let b = 0; b < hh * 0.3; b += 4) g.fillRect(x, y + b, ww, 2);
        }
      }
    }
  };
  TX.facade = canvasTex(512, 512, facadeDraw(false));
  R = seeded(77); // 불 켜진 창은 같은 씨앗으로 다시 골라 겉면 창과 겹치게
  TX.facadeLit = canvasTex(512, 512, facadeDraw(true));
  R = seeded(20261208);
  TX.tile = canvasTex(512, 512, (g, w, h) => {
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        const v = (r + c) % 2 ? 160 : 124;
        g.fillStyle = `rgb(${v},${v - 4},${v - 12})`;
        g.fillRect((c * w) / 4, (r * h) / 4, w / 4, h / 4);
      }
    }
    speckle(g, w, h, 6000, 130, 50);
    g.strokeStyle = 'rgba(30,28,24,0.55)';
    g.lineWidth = 3;
    for (let i = 0; i <= 4; i++) {
      g.beginPath(); g.moveTo((i * w) / 4, 0); g.lineTo((i * w) / 4, h); g.stroke();
      g.beginPath(); g.moveTo(0, (i * h) / 4); g.lineTo(w, (i * h) / 4); g.stroke();
    }
    cracks(g, w, h, 4);
    g.fillStyle = 'rgba(40,20,16,0.22)';
    for (let i = 0; i < 5; i++) g.fillRect(R() * w, R() * h, rnd(30, 120), rnd(20, 90));
  });
  TX.shutter = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#5a5f64';
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 8) {
      g.fillStyle = 'rgba(255,255,255,0.16)';
      g.fillRect(0, y, w, 2);
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(0, y + 5, w, 3);
    }
    speckle(g, w, h, 1500, 100, 40);
    // 녹 흘러내림과 낙서
    for (let i = 0; i < 6; i++) {
      const x = R() * w;
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, 'rgba(120,50,20,0.0)');
      gr.addColorStop(1, 'rgba(120,50,20,0.45)');
      g.fillStyle = gr;
      g.fillRect(x, 0, rnd(4, 14), h);
    }
    g.strokeStyle = 'rgba(200,40,60,0.6)';
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(40, 150);
    g.bezierCurveTo(80, 90, 120, 200, 170, 120);
    g.stroke();
  });
  TX.stripe = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#e9b82e';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#1b1b1b';
    for (let i = -2; i < 6; i++) {
      g.beginPath();
      g.moveTo(i * 32, 0); g.lineTo(i * 32 + 16, 0); g.lineTo(i * 32 + 16 + h, h); g.lineTo(i * 32 + h, h);
      g.fill();
    }
    speckle(g, w, h, 500, 120, 120, 1);
  });
  // 줄무늬 천(차양) — 흰·연회색 줄. 색은 꼭짓점 색으로 곱합니다.
  TX.fabric = canvasTex(256, 64, (g, w, h) => {
    for (let x = 0; x < w; x += 32) {
      g.fillStyle = (x / 32) % 2 ? '#f2efe8' : '#b9b4aa';
      g.fillRect(x, 0, 32, h);
    }
    for (let i = 0; i < 2000; i++) {
      g.fillStyle = `rgba(0,0,0,${R() * 0.08})`;
      g.fillRect(R() * w, R() * h, 1, 1);
    }
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, 'rgba(30,25,20,0)');
    gr.addColorStop(1, 'rgba(30,25,20,0.35)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  });
  // 마대(모래주머니) 올
  TX.burlap = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#a89878';
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 3) {
      g.fillStyle = 'rgba(60,50,30,0.25)';
      g.fillRect(0, y, w, 1);
    }
    for (let x = 0; x < w; x += 3) {
      g.fillStyle = 'rgba(255,240,200,0.12)';
      g.fillRect(x, 0, 1, h);
    }
    speckle(g, w, h, 600, 120, 60, 1);
    g.fillStyle = 'rgba(50,40,25,0.35)';
    g.fillRect(0, h * 0.48, w, 3);
  });
  // 녹슨 드럼통
  TX.rust = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#5a3a2a';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) {
      g.fillStyle = `rgba(${140 + R() * 60},${60 + R() * 30},${20 + R() * 20},${0.2 + R() * 0.3})`;
      g.beginPath();
      g.arc(R() * w, R() * h, 3 + R() * 20, 0, 7);
      g.fill();
    }
    for (let i = 0; i < 18; i++) {
      const x = R() * w;
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, 'rgba(30,18,10,0.6)');
      gr.addColorStop(1, 'rgba(30,18,10,0)');
      g.fillStyle = gr;
      g.fillRect(x, 0, rnd(2, 8), h * rnd(0.3, 1));
    }
    // 남은 칠(파란 드럼)
    g.fillStyle = 'rgba(40,70,110,0.55)';
    g.fillRect(0, h * 0.35, w, h * 0.3);
    speckle(g, w, h, 2500, 80, 70, 1);
  });
  // 나뭇결(벤치)
  TX.wood = canvasTex(256, 64, (g, w, h) => {
    g.fillStyle = '#7a5a3a';
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 2) {
      g.strokeStyle = `rgba(40,25,10,${0.1 + R() * 0.25})`;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(0, y);
      for (let x = 0; x <= w; x += 16) g.lineTo(x, y + Math.sin(x * 0.05 + y) * 1.5);
      g.stroke();
    }
    for (let i = 0; i < 3; i++) {
      g.fillStyle = 'rgba(40,25,10,0.45)';
      g.beginPath();
      g.ellipse(R() * w, R() * h, 6, 2.5, 0, 0, 7);
      g.fill();
    }
  });
  return TX;
}
// 간판 묶음 질감: 글자를 빛나게 그린 판 여러 장을 한 장에(칸마다 UV 로 고름)
function signAtlas(list) {
  const cols = 4;
  const rows = Math.ceil(list.length / cols);
  const cw = 512;
  const chh = 160;
  const t = canvasTex(cw * cols, chh * rows, (g) => {
    list.forEach(({ ko, color }, i) => {
      const ox = (i % cols) * cw;
      const oy = Math.floor(i / cols) * chh;
      const text = tr(ko); // 간판 글자는 만들 때의 언어로 굽습니다(언어를 바꾸면 페이지를 새로 고칩니다)
      g.save();
      g.beginPath();
      g.rect(ox, oy, cw, chh);
      g.clip();
      g.fillStyle = '#07080c';
      g.fillRect(ox, oy, cw, chh);
      // 판 테두리와 나사
      g.strokeStyle = '#2a2d33';
      g.lineWidth = 8;
      g.strokeRect(ox + 4, oy + 4, cw - 8, chh - 8);
      g.fillStyle = '#5a5e66';
      for (const [px, py] of [[16, 16], [cw - 16, 16], [16, chh - 16], [cw - 16, chh - 16]]) {
        g.beginPath();
        g.arc(ox + px, oy + py, 4, 0, 7);
        g.fill();
      }
      let px = 92;
      g.font = `800 ${px}px "Pretendard Variable", Pretendard, sans-serif`;
      const tw = g.measureText(text).width;
      if (tw > cw - 64) px = Math.max(36, Math.floor((px * (cw - 64)) / tw));
      g.font = `800 ${px}px "Pretendard Variable", Pretendard, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.shadowColor = color;
      g.shadowBlur = 26;
      g.fillStyle = color;
      g.fillText(text, ox + cw / 2, oy + chh / 2 + 4);
      g.shadowBlur = 8;
      g.fillStyle = '#fff';
      g.globalAlpha = 0.8;
      g.fillText(text, ox + cw / 2, oy + chh / 2 + 4);
      g.restore();
    });
  }, true, false);
  return { tex: t, uv: (i) => ({ u0: (i % cols) / cols, u1: ((i % cols) + 1) / cols, v1: 1 - Math.floor(i / cols) / rows, v0: 1 - (Math.floor(i / cols) + 1) / rows }) };
}
export const blobTexture = () => canvasTex(128, 128, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
  gr.addColorStop(0, 'rgba(0,0,0,0.62)');
  gr.addColorStop(0.5, 'rgba(0,0,0,0.32)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
}, false, false);
export const splatTexture = () => canvasTex(128, 128, (g, w, h) => {
  g.fillStyle = '#fff';
  const gr = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w * 0.32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#fff';
  for (let i = 0; i < 16; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 18 + Math.random() * 36;
    g.beginPath();
    g.arc(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r, 2 + Math.random() * 6, 0, Math.PI * 2);
    g.fill();
    // 튄 꼬리
    g.lineWidth = 1.5 + Math.random() * 2.5;
    g.strokeStyle = '#fff';
    g.beginPath();
    g.moveTo(w / 2 + Math.cos(a) * 14, h / 2 + Math.sin(a) * 14);
    g.lineTo(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r);
    g.stroke();
  }
}, false, false);

// ================================================================
// 구급 상자: 길 위에 떠 있고 쏘면 체력 회복(크기 0.52 x 0.38 x 0.3 그대로)
// ================================================================
let MK = null;
export function makeMedkit() {
  if (!MK) {
    const shell = paint(prep(rbox(0.52, 0.38, 0.3, 0.05, 4)), (p, n, c) => {
      const v = vnoise(p.x * 20, p.y * 20, p.z * 20);
      c.setRGB(0.92 - 0.06 * v, 0.94 - 0.06 * v, 0.95 - 0.05 * v);
    });
    // 뚜껑 이음매(검은 줄)·경첩·걸쇠·손잡이
    const seam = paint(prep(rbox(0.535, 0.012, 0.315, 0.005, 1), null, mat4(0, 0.06, 0)), '#2a2d30');
    const metal = merge([
      ...[-0.17, 0.17].map((x) => prep(rbox(0.06, 0.07, 0.02, 0.006, 1), null, mat4(x, 0.06, 0.157))),
      ...[-0.17, 0.17].map((x) => prep(new THREE.CylinderGeometry(0.012, 0.012, 0.07, 10), null, mat4(x, 0.06, -0.155, 0, 0, Math.PI / 2)))
    ]);
    const handle = taperTube([[-0.11, 0.19, 0], [-0.09, 0.25, 0], [0.09, 0.25, 0], [0.11, 0.19, 0]], 0.016, 0.016, 16, 8);
    const cross = merge([prep(rbox(0.24, 0.075, 0.016, 0.006, 1)), prep(rbox(0.075, 0.24, 0.016, 0.006, 1))]);
    cross.translate(0, -0.02, 0.153);
    MK = {
      shell,
      seam,
      metal: paint(metal, '#b8bcc2'),
      handle: paint(prep(handle), '#1e2124'),
      cross: paint(cross, '#ffffff'),
      shellMat: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.25, emissive: '#1c4a2a', emissiveIntensity: 0.35 }),
      darkMat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }),
      metalMat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.9 }),
      crossMat: new THREE.MeshBasicMaterial({ color: '#2fe07a' }),
      haloGeo: new THREE.RingGeometry(0.42, 0.5, 40)
    };
  }
  const g = new THREE.Group();
  g.add(new THREE.Mesh(MK.shell, MK.shellMat), new THREE.Mesh(MK.seam, MK.darkMat), new THREE.Mesh(MK.metal, MK.metalMat), new THREE.Mesh(MK.handle, MK.darkMat), new THREE.Mesh(MK.cross, MK.crossMat));
  const halo = new THREE.Mesh(MK.haloGeo, new THREE.MeshBasicMaterial({ color: '#7dffb0', transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }));
  halo.position.z = 0.01;
  g.add(halo);
  g.userData.halo = halo;
  return g;
}

// ================================================================
// 세계: 거리 → 쇼핑몰 → 주차장 (z 는 앞으로 갈수록 작아집니다)
// ================================================================
export const STAGE_Z = [10, -88, -156, -222]; // 구역 경계
export const HALF_W = [5.4, 4.6, 4.4]; // 구역별 좀비가 설 수 있는 좌우 폭(기둥·차를 피함)

// 상자 면마다 UV 를 실제 크기/tile 로(질감이 늘어나지 않게)
function uvBoxGeo(w, h, d, tile, ox = 0) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, (uv.getX(k) * dims[f][0]) / tile + ox, (uv.getY(k) * dims[f][1]) / tile);
    }
  }
  return geo;
}
function uvScale(geo, su, sv, ou = 0, ov = 0) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su + ou, uv.getY(i) * sv + ov);
  return geo;
}
// 바닥 판(세분해서 꼭짓점 색 얼룩이 보이게)
function floorGeo(w, len, tu, tv, segW, segL) {
  const g = new THREE.PlaneGeometry(w, len, segW, segL);
  g.rotateX(-Math.PI / 2);
  return uvScale(g, tu, tv);
}

// 꼭짓점 색 함수들(월드 좌표 기준)
const tintNoise = (base, amt, freq = 0.6, low = 0) => {
  const c0 = new THREE.Color(base);
  return (p, n, c) => {
    const v = vnoise(p.x * freq, p.y * freq, p.z * freq);
    const w = vnoise(p.x * freq * 5 + 7, p.y * freq * 5, p.z * freq * 5);
    const grime = low ? Math.max(0, 1 - p.y / low) * 0.35 : 0;
    const k = 1 - amt * (v * 0.7 + w * 0.3) - grime;
    c.setRGB(c0.r * k, c0.g * k, c0.b * k);
  };
};

// 종이: 바랜 바탕 + 인쇄 줄(신문 칸) + 물 얼룩
const paperCol = (base) => {
  const c0 = new THREE.Color(base);
  return (p, n, c) => {
    const v = vnoise(p.x * 14, 0, p.z * 14);
    const lines = Math.abs(Math.sin((p.x * 0.8 + p.z * 0.6) * 160)) > 0.86 ? 0.82 : 1;
    c.copy(c0).multiplyScalar((0.78 + 0.22 * v) * lines);
  };
};

// 반짝이는 잔해 등 무작위 회전
const rq = () => [rnd(-0.2, 0.2), rnd(0, Math.PI * 2), rnd(-0.2, 0.2)];

// ---------- 자동차 한 대 부품(자동차 좌표: 앞 +Z, 바닥 y=0, 가운데 x=0) ----------
let CAR = null;
function carParts() {
  if (CAR) return CAR;
  const parts = [];
  // 차체 옆 윤곽(바퀴 자리 둥글게 파임)을 폭만큼 밀어내고 모서리를 둥글게
  const s = new THREE.Shape();
  s.moveTo(-2.15, 0.3);
  s.lineTo(-2.18, 0.62);
  s.quadraticCurveTo(-2.17, 0.88, -1.92, 0.91);
  s.lineTo(-1.2, 0.95);
  s.lineTo(1.0, 0.95);
  s.quadraticCurveTo(1.85, 0.93, 2.1, 0.8);
  s.quadraticCurveTo(2.2, 0.62, 2.18, 0.34);
  s.lineTo(1.84, 0.27);
  s.absarc(1.4, 0.34, 0.44, -0.16, Math.PI + 0.16, false);
  s.lineTo(-0.96, 0.26);
  s.absarc(-1.4, 0.34, 0.44, -0.16, Math.PI + 0.16, false);
  s.lineTo(-2.15, 0.3);
  const bw = 1.78;
  const bev = 0.07;
  const body = new THREE.ExtrudeGeometry(s, { depth: bw - bev * 2, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 3, curveSegments: 14 });
  body.translate(0, 0, -(bw - bev * 2) / 2);
  body.rotateY(-Math.PI / 2);
  parts.push({ key: 'paint', geo: body });
  // 유리 집(창)
  const gs = new THREE.Shape();
  gs.moveTo(-1.2, 0.92);
  gs.lineTo(-0.8, 1.37);
  gs.quadraticCurveTo(-0.2, 1.43, 0.42, 1.39);
  gs.lineTo(1.02, 0.92);
  const gw = 1.5;
  const glass = new THREE.ExtrudeGeometry(gs, { depth: gw - 0.1, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2, curveSegments: 8 });
  glass.translate(0, 0, -(gw - 0.1) / 2);
  glass.rotateY(-Math.PI / 2);
  parts.push({ key: 'glass', geo: glass });
  // 지붕판
  const rs = new THREE.Shape();
  rs.moveTo(-0.82, 1.36);
  rs.quadraticCurveTo(-0.2, 1.42, 0.45, 1.38);
  rs.lineTo(0.45, 1.42);
  rs.quadraticCurveTo(-0.2, 1.47, -0.82, 1.41);
  const roof = new THREE.ExtrudeGeometry(rs, { depth: 1.5, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2, curveSegments: 8 });
  roof.translate(0, 0, -0.75);
  roof.rotateY(-Math.PI / 2);
  parts.push({ key: 'paint', geo: roof });
  // 기둥(A·B·C), 양쪽
  const pillar = (z0, y0, z1, y1, x) => {
    const len = Math.hypot(z1 - z0, y1 - y0);
    const g = rbox(0.07, len + 0.04, 0.08, 0.025, 2);
    const a = Math.atan2(z1 - z0, y1 - y0);
    g.rotateX(a);
    g.translate(x, (y0 + y1) / 2, (z0 + z1) / 2);
    return g;
  };
  for (const x of [-0.77, 0.77]) {
    parts.push({ key: 'paint', geo: pillar(1.02, 0.94, 0.44, 1.39, x) });
    parts.push({ key: 'paint', geo: pillar(-0.12, 0.94, -0.12, 1.41, x) });
    parts.push({ key: 'paint', geo: pillar(-1.18, 0.94, -0.8, 1.37, x) });
  }
  // 바퀴 집 안쪽(구멍으로 반대편이 보이지 않게)
  for (const z of [-1.4, 1.4]) parts.push({ key: 'rubber', geo: rbox(1.62, 0.5, 0.95, 0.06, 2).translate(0, 0.52, z) });
  // 바퀴: 타이어(둥근 단면 회전체) + 휠(접시 + 살 5개 + 볼트)
  const tireP = [];
  for (let i = 0; i <= 12; i++) {
    const a = -Math.PI / 2 + (i / 12) * Math.PI;
    tireP.push(new THREE.Vector2(0.24 + 0.1 * Math.cos(a), 0.1 * Math.sin(a)));
  }
  tireP.unshift(new THREE.Vector2(0.2, -0.1));
  tireP.push(new THREE.Vector2(0.2, 0.1));
  const tire = new THREE.LatheGeometry(tireP, 28);
  tire.rotateZ(Math.PI / 2);
  const rimP = [new THREE.Vector2(0.0, 0.07), new THREE.Vector2(0.06, 0.075), new THREE.Vector2(0.17, 0.06), new THREE.Vector2(0.205, 0.075), new THREE.Vector2(0.215, 0.05), new THREE.Vector2(0.2, -0.05)];
  const rim = new THREE.LatheGeometry(rimP, 24);
  rim.rotateZ(-Math.PI / 2);
  const spokes = [];
  for (let i = 0; i < 5; i++) {
    const g = rbox(0.03, 0.15, 0.045, 0.012, 1);
    g.translate(0, 0.1, 0);
    g.rotateX((i / 5) * Math.PI * 2);
    g.translate(0.075, 0, 0);
    spokes.push(g);
  }
  const hub = new THREE.CylinderGeometry(0.045, 0.05, 0.03, 12).rotateZ(Math.PI / 2).translate(0.08, 0, 0);
  const wheelRim = merge([rim, ...spokes, hub]);
  for (const sx of [-1, 1]) {
    for (const z of [-1.4, 1.4]) {
      const t = tire.clone().translate(sx * 0.8, 0.34, z);
      parts.push({ key: 'rubber', geo: t });
      const r = wheelRim.clone();
      if (sx < 0) r.scale(-1, 1, 1);
      r.translate(sx * 0.8, 0.34, z);
      parts.push({ key: 'chrome', geo: r, dirt: true });
    }
  }
  // 범퍼·그릴·번호판·등·거울·손잡이·문틈
  for (const z of [-2.17, 2.17]) parts.push({ key: 'plastic', geo: rbox(1.86, 0.2, 0.2, 0.07, 3).translate(0, 0.42, z) });
  parts.push({ key: 'plastic', geo: rbox(0.76, 0.17, 0.06, 0.03, 2).translate(0, 0.66, 2.16) });
  for (let i = 0; i < 4; i++) parts.push({ key: 'chrome', geo: rbox(0.7, 0.012, 0.02, 0.005, 1).translate(0, 0.6 + i * 0.04, 2.19) });
  for (const z of [-2.27, 2.27]) {
    parts.push({ key: 'plate', geo: rbox(0.52, 0.13, 0.02, 0.008, 1).translate(0, 0.42, z) });
    // 번호판 글자(캔버스 질감 판). 차마다 다른 줄을 고르도록 v 는 0~1/4 칸 하나
    const lab = uvScale(new THREE.PlaneGeometry(0.5, 0.115), 1, 0.25);
    if (z < 0) lab.rotateY(Math.PI);
    parts.push({ key: 'plateText', geo: lab.translate(0, 0.42, z + Math.sign(z) * 0.0112) });
  }
  for (const sx of [-1, 1]) {
    parts.push({ key: 'lampF', geo: rbox(0.38, 0.13, 0.06, 0.03, 2).translate(sx * 0.6, 0.72, 2.14) });
    parts.push({ key: 'lampR', geo: rbox(0.32, 0.12, 0.05, 0.025, 2).translate(sx * 0.64, 0.76, -2.16) });
    parts.push({ key: 'paint', geo: rbox(0.07, 0.1, 0.17, 0.03, 2).translate(sx * 0.95, 1.0, 0.86) });
    parts.push({ key: 'glass', geo: rbox(0.012, 0.075, 0.13, 0.004, 1).translate(sx * 0.99, 1.0, 0.86) });
    for (const z of [0.25, -0.75]) parts.push({ key: 'chrome', geo: rbox(0.03, 0.03, 0.15, 0.012, 1).translate(sx * 0.9, 0.86, z) });
    for (const z of [0.98, -0.12, -1.02]) parts.push({ key: 'seam', geo: new THREE.BoxGeometry(0.01, z > 0.5 ? 0.62 : 0.6, 0.012).translate(sx * 0.893, 0.62, z) });
    parts.push({ key: 'seam', geo: new THREE.BoxGeometry(0.01, 0.012, 2.0).translate(sx * 0.893, 0.32, -0.02) });
  }
  CAR = parts;
  return CAR;
}

// ---------- 소품 원형(한 번 만들고 Batch 에 변환만 바꿔 넣음) ----------
let PROTO = null;
function protos() {
  if (PROTO) return PROTO;
  const P = {};
  // 모래주머니: 구를 눌러 끝이 각진 베개 모양으로
  const sb = new THREE.SphereGeometry(1, 16, 10);
  const pos = sb.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const sx = Math.sign(x) * Math.pow(Math.abs(x), 0.45);
    const sz = Math.sign(z) * Math.pow(Math.abs(z), 0.7);
    pos.setXYZ(i, sx * 0.3, y * 0.11 * (1 - 0.25 * x * x), sz * 0.17);
  }
  sb.computeVertexNormals();
  P.sandbag = sb;
  // 드럼통: 회전체(바닥·옆·테 2줄·윗테·안쪽 숯 바닥)
  const dp = [[0, 0], [0.29, 0], [0.3, 0.02], [0.3, 0.28], [0.312, 0.29], [0.312, 0.31], [0.3, 0.32], [0.3, 0.58], [0.312, 0.59], [0.312, 0.61], [0.3, 0.62], [0.3, 0.88], [0.31, 0.89], [0.305, 0.905], [0.285, 0.9], [0.285, 0.74], [0, 0.74]].map(([a, b]) => new THREE.Vector2(a, b));
  P.drum = new THREE.LatheGeometry(dp, 28);
  // 가로등 기둥(밑동 넓게, 위로 가늘게)
  const lp = [[0, 0], [0.16, 0], [0.16, 0.08], [0.12, 0.12], [0.11, 0.45], [0.085, 0.5], [0.075, 3.0], [0.065, 5.95], [0.05, 6.02], [0, 6.04]].map(([a, b]) => new THREE.Vector2(a, b));
  P.pole = new THREE.LatheGeometry(lp, 14);
  // 가로등 머리(납작한 타원체 반쪽)
  P.lampHead = shellGeo(ellipsoid(0.34, 0.12, 0.17), -Math.PI, Math.PI, 0.0, 1.45, 20, 6, 0.02);
  // 소화전
  const hp = [[0, 0], [0.13, 0], [0.13, 0.06], [0.1, 0.08], [0.1, 0.55], [0.12, 0.57], [0.12, 0.6], [0.1, 0.62], [0.09, 0.7], [0.05, 0.75], [0.03, 0.8], [0, 0.8]].map(([a, b]) => new THREE.Vector2(a, b));
  P.hydrant = merge([new THREE.LatheGeometry(hp, 16), new THREE.CylinderGeometry(0.045, 0.05, 0.3, 12).rotateZ(Math.PI / 2).translate(0, 0.45, 0), new THREE.CylinderGeometry(0.06, 0.06, 0.08, 12).rotateX(Math.PI / 2).translate(0, 0.42, 0.1)]);
  // 고깔
  const cp = [[0, 0], [0.2, 0], [0.2, 0.03], [0.14, 0.04], [0.03, 0.7], [0, 0.71]].map(([a, b]) => new THREE.Vector2(a, b));
  P.cone = new THREE.LatheGeometry(cp, 16);
  const cb = rbox(0.42, 0.04, 0.42, 0.015, 1).translate(0, 0.02, 0);
  P.coneBase = cb;
  // 쓰레기 봉투: 바닥에 퍼져 주저앉은 몸통, 위로 갈수록 모여 주름진 목, 묶은 매듭 두 귀
  const bag = new THREE.SphereGeometry(1, 36, 24);
  const bp = bag.attributes.position;
  for (let i = 0; i < bp.count; i++) {
    const x = bp.getX(i);
    const y = bp.getY(i);
    const z = bp.getZ(i);
    const ang = Math.atan2(z, x);
    const up = (y + 1) / 2; // 0 바닥 ~ 1 꼭대기
    // 옆모습: 아래가 넓고(내용물이 처짐) 위로 모임
    let r = 1.08 - 0.25 * up * up + (up < 0.25 ? 0.12 * (0.25 - up) / 0.25 : 0);
    if (up > 0.82) r *= 1 - (up - 0.82) * 3.6;
    // 비닐 주름: 위쪽은 모여서 세로 주름, 몸통은 불룩한 덩어리(내용물)
    const fold = Math.sin(ang * 9 + vnoise(x * 2, y * 2, z * 2) * 3) * 0.07 * Math.max(0, up - 0.45) * 2;
    // 몸통 전체의 잔주름(비닐이 내용물에 눌려 생긴 비스듬한 골)
    const crease = Math.pow(Math.abs(Math.sin(ang * 5 + up * 7 + vnoise(x * 3, y * 3, z * 3) * 4)), 6) * -0.035;
    const lump = 0.26 * (vnoise(x * 2.1 + 5, y * 2.1, z * 2.1) - 0.5) + 0.07 * (vnoise(x * 6 + 1, y * 6, z * 6) - 0.5);
    const n = r * (1 + lump + fold + crease);
    const yy = up < 0.12 ? up * 0.6 : up - 0.048; // 바닥은 납작하게
    bp.setXYZ(i, x * 0.32 * n, yy * 0.44 * (1 + 0.5 * lump), z * 0.29 * n);
  }
  bag.computeVertexNormals();
  P.bag = merge([bag, taperTube([[0, 0.38, 0], [0, 0.45, 0], [0.012, 0.5, 0.01]], 0.05, 0.02, 6, 8), new THREE.SphereGeometry(1, 10, 6).scale(0.07, 0.024, 0.035).rotateZ(0.6).translate(0.05, 0.51, 0), new THREE.SphereGeometry(1, 10, 6).scale(0.065, 0.024, 0.035).rotateZ(-0.7).translate(-0.045, 0.515, 0.01)]);
  // 돌 조각(찌그러진 다면체)
  const rock = new THREE.IcosahedronGeometry(1, 1);
  const rp = rock.attributes.position;
  for (let i = 0; i < rp.count; i++) {
    const n = 0.75 + 0.5 * vnoise(rp.getX(i) * 2 + 1, rp.getY(i) * 2, rp.getZ(i) * 2);
    rp.setXYZ(i, rp.getX(i) * n, rp.getY(i) * n * 0.6, rp.getZ(i) * n);
  }
  rock.computeVertexNormals();
  P.rock = rock;
  P.can = new THREE.CylinderGeometry(0.033, 0.033, 0.12, 10);
  // 바닥에 떨어진 종이: 접힌 자국을 따라 살짝 구겨진 판(가장자리가 조금 들림)
  const paper = new THREE.PlaneGeometry(0.3, 0.22, 6, 4).rotateX(-Math.PI / 2);
  const pp = paper.attributes.position;
  for (let i = 0; i < pp.count; i++) {
    const x = pp.getX(i);
    const z = pp.getZ(i);
    const edge = Math.max(Math.abs(x) / 0.15, Math.abs(z) / 0.11);
    pp.setY(i, 0.012 * Math.abs(Math.sin(x * 21)) + 0.01 * edge * edge * vnoise(x * 9 + 3, 0, z * 9) + (Math.abs(x) < 0.02 ? 0.006 : 0));
  }
  paper.computeVertexNormals();
  P.paper = paper;
  // 벤치 다리(주물 옆틀): 굽은 관
  P.benchLeg = merge([
    taperTube([[0, 0, 0.2], [0, 0.22, 0.16], [0, 0.42, 0.18], [0, 0.46, 0.0]], 0.025, 0.022, 10, 6),
    taperTube([[0, 0, -0.2], [0, 0.25, -0.17], [0, 0.45, -0.19], [0, 0.9, -0.28]], 0.025, 0.02, 12, 6),
    rbox(0.05, 0.04, 0.44, 0.015, 1).translate(0, 0.43, -0.01)
  ]);
  // 분수: 회전체 수반 + 가운데 2단 기둥
  const fb = [[0, 0], [2.2, 0], [2.25, 0.05], [2.25, 0.46], [2.3, 0.5], [2.28, 0.56], [2.1, 0.56], [2.05, 0.5], [2.05, 0.25], [0, 0.25]].map(([a, b]) => new THREE.Vector2(a, b));
  P.fountainBasin = new THREE.LatheGeometry(fb, 40);
  const fc = [[0, 0.2], [0.42, 0.2], [0.42, 0.3], [0.26, 0.36], [0.2, 1.0], [0.24, 1.05], [0.7, 1.12], [0.72, 1.18], [0.6, 1.2], [0.18, 1.22], [0.14, 1.75], [0.2, 1.8], [0.32, 1.86], [0.3, 1.9], [0.08, 1.95], [0.0, 2.05]].map(([a, b]) => new THREE.Vector2(a, b));
  P.fountainCol = new THREE.LatheGeometry(fc, 28);
  // 화분 식물: 납작한 잎 덩어리 여럿
  const leaves = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + rnd(-0.2, 0.2);
    const up = rnd(0.2, 1.0);
    const g = new THREE.SphereGeometry(1, 6, 4);
    g.scale(0.07, 0.02, 0.26);
    g.translate(0, 0, 0.24);
    g.rotateX(-up);
    g.rotateY(a);
    g.translate(0, 0.72 + rnd(0, 0.15), 0);
    leaves.push(g);
  }
  P.plant = merge(leaves);
  // 쓰러진 쇼핑 카트 대신 접이식 '미끄럼 주의' 판
  // 두 판(둥근 모서리) + 꼭대기 경첩 막대 + 손잡이 구멍 테 + 고무 발. 앞뒤 그림은 wetLabel 로 따로
  const wsFoot = [];
  for (const sz of [-1, 1]) for (const sx of [-1, 1]) wsFoot.push(rbox(0.05, 0.02, 0.04, 0.008, 1).translate(sx * 0.12, 0.01, sz * 0.165));
  P.wetSign = merge([
    rbox(0.3, 0.62, 0.018, 0.012, 2).translate(0, 0.31, 0.09).rotateX(-0.28),
    rbox(0.3, 0.62, 0.018, 0.012, 2).translate(0, 0.31, -0.09).rotateX(0.28),
    new THREE.CylinderGeometry(0.012, 0.012, 0.3, 10).rotateZ(Math.PI / 2).translate(0, 0.62, 0.0),
    new THREE.TorusGeometry(0.04, 0.008, 6, 16).scale(1.4, 0.7, 1).translate(0, 0.66, 0)
  ]);
  P.wetFeet = merge(wsFoot);
  // 앞뒤 판 그림(판 겉면에서 1mm 띄움)
  P.wetLabel = merge([
    new THREE.PlaneGeometry(0.27, 0.42).translate(0, 0.33, 0.1 + 0.0002).rotateX(-0.28),
    new THREE.PlaneGeometry(0.27, 0.42).rotateY(Math.PI).translate(0, 0.33, -0.1 - 0.0002).rotateX(0.28)
  ]);
  PROTO = P;
  return P;
}

// 번호판 네 장(위에서 아래로 한 줄씩): 흰 바탕에 짙은 글자, 테두리 띠와 볼트 두 개
function plateAtlas() {
  const r = seeded(4401); // 거리 배치 난수(R)를 건드리지 않게 따로
  const nums = ['12가 3456', '38너 7120', '57두 0419', '91로 2863'];
  return canvasTex(512, 472, (g, w, h) => {
    const rh = h / 4;
    nums.forEach((txt, row) => {
      // 캔버스 위쪽 줄이 v 의 큰 쪽이라 거꾸로 놓습니다(v 칸 0 = 맨 아래 줄)
      const oy = (3 - row) * rh;
      g.fillStyle = '#f4f2ea';
      g.fillRect(0, oy, w, rh);
      g.strokeStyle = '#1b1f26';
      g.lineWidth = 6;
      g.strokeRect(6, oy + 6, w - 12, rh - 12);
      g.fillStyle = '#8a8e96';
      for (const bx of [40, w - 40]) {
        g.beginPath();
        g.arc(bx, oy + rh / 2, 7, 0, 7);
        g.fill();
      }
      g.fillStyle = '#151a22';
      g.font = 'bold 74px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(txt, w / 2, oy + rh / 2 + 4);
      // 긁힘·때
      for (let k = 0; k < 160; k++) {
        g.fillStyle = `rgba(60,50,40,${0.05 + 0.12 * r()})`;
        g.fillRect(r() * w, oy + r() * rh, 2 + r() * 10, 1 + r() * 2);
      }
    });
  }, true, false);
}
// 주차장 기둥 구역 번호(B2 A1 ~ D7): 파란 바탕에 흰 글자, 가로 4칸(기둥 줄) × 세로 7칸(앞에서부터)
function pillarAtlas() {
  return canvasTex(1024, 1792, (g, w, h) => {
    const cw = w / 4;
    const chh = h / 7;
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 4; c++) {
        const ox = c * cw;
        const oy = r * chh;
        g.fillStyle = '#2a5a9a';
        g.fillRect(ox, oy, cw, chh);
        g.fillStyle = '#f2f4f6';
        g.fillRect(ox, oy + chh * 0.08, cw, chh * 0.05);
        g.fillRect(ox, oy + chh * 0.87, cw, chh * 0.05);
        g.font = 'bold 64px sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('B2', ox + cw * 0.27, oy + chh * 0.5);
        g.font = 'bold 120px sans-serif';
        g.fillText('ABCD'[c] + (r + 1), ox + cw * 0.66, oy + chh * 0.52);
      }
    }
  }, true, false);
}
// 불꽃 한 장: 검은 바탕(더하기 섞기라 검정은 안 보임)에 혀 모양 불길 여러 겹. 가운데는 노랑, 가장자리는 주황·빨강
function flameTexture() {
  return canvasTex(128, 256, (g, w, h) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'lighter';
    const tongue = (cx, base, top, half, col, a) => {
      g.fillStyle = col;
      g.globalAlpha = a;
      g.beginPath();
      g.moveTo(cx - half, base);
      g.bezierCurveTo(cx - half * 1.1, base - (base - top) * 0.45, cx - half * 0.2, top + (base - top) * 0.25, cx + half * 0.15, top);
      g.bezierCurveTo(cx + half * 0.5, top + (base - top) * 0.35, cx + half * 1.15, base - (base - top) * 0.4, cx + half, base);
      g.quadraticCurveTo(cx, base + half * 0.5, cx - half, base);
      g.fill();
    };
    g.filter = 'blur(5px)';
    tongue(64, 250, 30, 44, '#c0300a', 0.9);
    tongue(44, 246, 70, 22, '#d24a10', 0.7);
    tongue(86, 248, 60, 24, '#d24a10', 0.7);
    g.filter = 'blur(4px)';
    tongue(64, 248, 70, 32, '#ff7a1a', 0.85);
    tongue(56, 244, 120, 18, '#ffa030', 0.7);
    g.filter = 'blur(3px)';
    tongue(64, 246, 130, 20, '#ffc24a', 0.8);
    tongue(64, 244, 175, 12, '#ffe08a', 0.75);
    g.filter = 'none';
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    // 아래 끝은 숯 속으로 사라지게
    const fade = g.createLinearGradient(0, h - 26, 0, h);
    fade.addColorStop(0, 'rgba(0,0,0,0)');
    fade.addColorStop(1, 'rgba(0,0,0,1)');
    g.fillStyle = fade;
    g.fillRect(0, h - 26, w, 26);
  }, true, false);
}
// '미끄럼 주의' 판 그림: 노란 판, 검은 테두리 세모 안에 미끄러지는 사람, 아래 띠(글자는 그림 기호만이라 언어와 무관)
function wetSignTexture() {
  const r = seeded(4402);
  return canvasTex(256, 384, (g, w, h) => {
    g.fillStyle = '#f2c81e';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#141414';
    g.lineWidth = 10;
    g.strokeRect(12, 12, w - 24, h - 24);
    // 세모
    g.beginPath();
    g.moveTo(w / 2, 46);
    g.lineTo(w - 34, 250);
    g.lineTo(34, 250);
    g.closePath();
    g.lineJoin = 'round';
    g.lineWidth = 14;
    g.stroke();
    // 미끄러지는 사람(머리·몸·팔다리 선)
    g.lineCap = 'round';
    g.lineWidth = 11;
    g.fillStyle = '#141414';
    g.beginPath();
    g.arc(146, 118, 13, 0, 7);
    g.fill();
    g.beginPath();
    g.moveTo(138, 136);
    g.lineTo(118, 186);
    g.moveTo(118, 186);
    g.lineTo(150, 214);
    g.moveTo(118, 186);
    g.lineTo(88, 206);
    g.moveTo(132, 150);
    g.lineTo(166, 140);
    g.moveTo(132, 150);
    g.lineTo(104, 160);
    g.stroke();
    // 바닥 물결
    g.lineWidth = 6;
    g.beginPath();
    for (let x = 60; x <= 196; x += 4) g.lineTo(x, 230 + Math.sin(x * 0.16) * 4);
    g.stroke();
    // 아래 굵은 띠와 느낌표 둘
    g.fillRect(34, 282, w - 68, 58);
    g.fillStyle = '#f2c81e';
    g.font = 'bold 52px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('! ! !', w / 2, 313);
    // 때·긁힘
    for (let k = 0; k < 500; k++) {
      g.fillStyle = `rgba(70,55,30,${0.04 + 0.1 * r()})`;
      g.fillRect(r() * w, r() * h, 1 + r() * 6, 1 + r() * 2);
    }
  }, true, false);
}

// Share the grain texture used by the pavement with the normal and
// roughness passes. Wet patches can catch individual lamps as we move.
function wornFloor(material, finish) {
  surface(material,finish);
  const patch = material.onBeforeCompile;
  material.onBeforeCompile = function(program,renderer) {
    patch.call(this,program,renderer);
    program.fragmentShader = program.fragmentShader
      .replace('#include <color_fragment>',`
        float damp=0.;
        vec2 grit=vec2(0.);
        #include <color_fragment>`)
      .replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        roughnessFactor=mix(roughnessFactor,.135,damp);`)
      .replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        normal=normalize(normal+mat3(viewMatrix)*vec3(grit.x,0.,grit.y));`);
  };
}

// 물웅덩이: 잔물결 노멀맵(정수 주파수라 이음매 없음) + 가장자리가 부드럽게 마르는 알파
let puddleMaps = null;
function puddleTextures() {
  if (puddleMaps) return puddleMaps;
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const img = g.createImageData(S, S);
  const waves = [[3, 1, 0.3, 1], [-2, 4, 1.7, 0.7], [5, -3, 4.1, 0.45], [7, 6, 2.2, 0.25], [-9, 2, 5.3, 0.18]];
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let dx = 0, dy = 0;
      for (const [fx, fy, ph, a] of waves) {
        const k = Math.cos((fx * x + fy * y) / S * Math.PI * 2 + ph) * a / Math.hypot(fx, fy);
        dx += k * fx * 0.14;
        dy += k * fy * 0.14;
      }
      const l = Math.hypot(dx, dy, 1);
      const i = (y * S + x) * 4;
      img.data[i] = (-dx / l * 0.5 + 0.5) * 255;
      img.data[i + 1] = (dy / l * 0.5 + 0.5) * 255;
      img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const normalMap = new THREE.CanvasTexture(c);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(2, 2);
  normalMap.anisotropy = 8;
  const a = document.createElement('canvas');
  a.width = a.height = S;
  const ag = a.getContext('2d');
  ag.fillStyle = '#000';
  ag.fillRect(0, 0, S, S);
  const grad = ag.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grad.addColorStop(0, '#fff');
  grad.addColorStop(0.62, '#eee');
  grad.addColorStop(0.82, '#888');
  grad.addColorStop(0.98, '#000');
  ag.fillStyle = grad;
  ag.fillRect(0, 0, S, S);
  puddleMaps = { normalMap, alphaMap: new THREE.CanvasTexture(a) };
  return puddleMaps;
}

export function makeWorld() {
  R = seeded(20261207);
  const T = textures();
  const P = protos();
  const g = new THREE.Group();
  const lights = []; // { x, y, z, color, intensity, flicker }
  const B = new Batch();
  const fireCones = [];

  // ---------- 재질(구간마다 하나씩 그림) ----------
  const VC = { vertexColors: true };
  const M = {
    asphalt: new THREE.MeshStandardMaterial({ ...VC, map: T.asphalt, roughness: 0.9, metalness: 0 }),
    puddle: new THREE.MeshPhysicalMaterial({ ...VC, roughness: 0.07, metalness: 0.42, envMapIntensity: 1.7, ...puddleTextures(), normalScale: new THREE.Vector2(0.9, 0.9), transparent: true, opacity: 0.62, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }),
    bag: new THREE.MeshStandardMaterial({ ...VC, roughness: 0.48, metalness: 0.0 }),
    paving: new THREE.MeshStandardMaterial({ ...VC, map: T.paving, roughness: 0.85 }),
    concrete: new THREE.MeshStandardMaterial({ ...VC, map: T.concrete, roughness: 0.88 }),
    facade: new THREE.MeshStandardMaterial({ ...VC, map: T.facade, roughness: 0.85, emissiveMap: T.facadeLit, emissive: '#ffffff', emissiveIntensity: 0.9 }),
    tile: new THREE.MeshStandardMaterial({ ...VC, map: T.tile, roughness: 0.3, metalness: 0.0 }),
    shutter: new THREE.MeshStandardMaterial({ ...VC, map: T.shutter, metalness: 0.55, roughness: 0.5 }),
    stripe: new THREE.MeshStandardMaterial({ ...VC, map: T.stripe, roughness: 0.6 }),
    fabric: new THREE.MeshStandardMaterial({ ...VC, map: T.fabric, roughness: 0.9, side: THREE.DoubleSide }),
    burlap: new THREE.MeshStandardMaterial({ ...VC, map: T.burlap, roughness: 0.95 }),
    rust: new THREE.MeshStandardMaterial({ ...VC, map: T.rust, roughness: 0.75, metalness: 0.45 }),
    wood: new THREE.MeshStandardMaterial({ ...VC, map: T.wood, roughness: 0.7 }),
    metal: new THREE.MeshStandardMaterial({ ...VC, roughness: 0.45, metalness: 0.85 }),
    paint: new THREE.MeshPhysicalMaterial({ ...VC, roughness: 0.42, metalness: 0.35, clearcoat: 0.7, clearcoatRoughness: 0.22 }),
    glass: new THREE.MeshPhysicalMaterial({ ...VC, roughness: 0.08, metalness: 0.4, clearcoat: 1, clearcoatRoughness: 0.05 }),
    rubber: new THREE.MeshStandardMaterial({ ...VC, roughness: 0.85 }),
    plastic: new THREE.MeshStandardMaterial({ ...VC, roughness: 0.55 }),
    gloss: new THREE.MeshPhysicalMaterial({ ...VC, roughness: 0.3, clearcoat: 0.5, clearcoatRoughness: 0.3 }),
    chrome: new THREE.MeshStandardMaterial({ ...VC, roughness: 0.25, metalness: 1 }),
    plate: new THREE.MeshStandardMaterial({ ...VC, roughness: 0.4 }),
    wetLabel: new THREE.MeshPhysicalMaterial({ ...VC, map: wetSignTexture(), roughness: 0.32, clearcoat: 0.5, clearcoatRoughness: 0.3, polygonOffset: true, polygonOffsetFactor: -1 }),
    pillarLabel: new THREE.MeshStandardMaterial({ ...VC, map: pillarAtlas(), roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -1 }),
    plateText: new THREE.MeshStandardMaterial({ ...VC, map: plateAtlas(), roughness: 0.38, metalness: 0.2, polygonOffset: true, polygonOffsetFactor: -1 }),
    seam: new THREE.MeshBasicMaterial({ color: '#06070a' }),
    lampF: new THREE.MeshPhysicalMaterial({ ...VC, roughness: 0.1, clearcoat: 1, emissive: '#3a3328', emissiveIntensity: 0.6 }),
    lampR: new THREE.MeshPhysicalMaterial({ ...VC, roughness: 0.15, clearcoat: 1, emissive: '#4a0606', emissiveIntensity: 0.8 }),
    emit: new THREE.MeshBasicMaterial({ ...VC }),
    water: new THREE.MeshPhysicalMaterial({ color: '#0d2420', roughness: 0.05, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.02 }),
    leaf: new THREE.MeshStandardMaterial({ ...VC, roughness: 0.7, side: THREE.DoubleSide }),
    blob: new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })
  };
  // 물기가 밴 차도와 쇼핑몰 바닥의 입자, 보행로와 벽 아래쪽 먼지.
  M.asphalt.roughness = .63;
  wornFloor(M.asphalt, `
    float aggregate = dot(grain,vec3(.58,.45,.28)) + dot(weather,vec3(.15,.13,.19));
    float gutter = smoothstep(3.7,4.99,abs(p.x));
    damp = smoothstep(-.26,.3,grain.g*.36+grain.b*.46+weather.g*.73+weather.b*.5+.27*gutter);
    grit = (grain.rg+.27*weather.rg)*mix(.2,.056,damp);
    diffuseColor.rgb *= max(.12,1. + aggregate - damp*.43 - .23*gutter);
    diffuseColor.rgb += vec3(.003,.009,.012)*damp;
    // The broken centre lines follow the road grain, chipped along both sides.
    vec2 line = abs(vec2(p.x, mod(p.y-8.+1.95,3.9)-1.95));
    float edge=max(line.x-.08,line.y-.9)+grain.r*.019+grain.g*.024;
    float stripe=1.-smoothstep(-.009,.003,edge);
    float paint=smoothstep(-.38,.08,grain.r*.48+grain.g*.34+grain.b*.22+weather.r*.34);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.42,.265,.061)*(1.+aggregate*.88),stripe*paint);
    float grazing=1.-abs(normalize(cameraPosition-vVenueWorld).y);
    totalEmissiveRadiance+=vec3(.028,.058,.067)*damp*grazing*grazing;
  `);
  wornFloor(M.tile, `
    float wear = dot(grain,vec3(.21,.12,.09)) + dot(weather,vec3(.23,.18,.16));
    float edge = smoothstep(2.,8.,abs(p.x));
    diffuseColor.rgb *= 1. + wear - .33*edge;
    damp=.73*smoothstep(-.32,.19,wear+.22*weather.g);
    grit=grain.rg*.042;
  `);
  wornFloor(M.concrete, `
    float mottling = dot(grain,vec3(.42,.24,.18)) + dot(weather,vec3(.18,.18,.20));
    float floorMask=1.-smoothstep(.04,.42,abs(vVenueWorld.y));
    damp=floorMask*smoothstep(-.12,.28,grain.g*.26+weather.g*.69+.22*grain.b);
    diffuseColor.rgb *= max(.28,1.+mottling-.25*damp);
    grit=grain.rg*floorMask*.095;
  `);
  surface(M.shutter, `
    float foot=1.-smoothstep(.3,2.1,vVenueWorld.y+.58*weather.b);
    diffuseColor.rgb*=1.+dot(grain,vec3(.25,.24,.17))-.37*foot;
    diffuseColor.rgb+=vec3(.025,.011,.004)*foot*smoothstep(.18,.45,weather.g+grain.b*.44);
  `);
  M.blob.color.set('#ffffff');
  // 바닥 접촉 그림자(땅에 붙은 둥근 그늘)
  const blobQ = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const shadow = (x, z, w, d, ry = 0, y = 0.022) => B.add('blob', blobQ, mat4(x, y, z, 0, ry, 0, w, 1, d), '#ffffff');

  // ---------- 자동차 ----------
  const carCols = ['#7a2a2a', '#2c4a63', '#8a8a8e', '#3b4a38', '#6d5a2c', '#d8d6d0', '#1e2228'];
  const car = (x, z, ry, color, i) => {
    const paintC = new THREE.Color(color);
    const dirt = (p, n, c) => {
      // 아래쪽 흙, 녹 반점, 지붕 먼지
      const v = vnoise(p.x * 2.5, p.y * 2.5, p.z * 2.5);
      const w = vnoise(p.x * 9 + 11, p.y * 9, p.z * 9);
      const low = Math.max(0, 1 - (p.y - 0.25) / 0.45);
      const dust = n.y > 0.6 ? 0.25 : 0;
      c.copy(paintC).multiplyScalar(1 - 0.18 * v);
      c.lerp(new THREE.Color('#4a3f33'), Math.min(0.85, low * 0.75 + dust * w));
      if (w > 0.78) c.lerp(new THREE.Color('#5a2e18'), (w - 0.78) * 3);
    };
    const cols = {
      paint: dirt,
      glass: (p, n, c) => {
        const v = vnoise(p.x * 4, p.y * 4, p.z * 4);
        c.setRGB(0.05 + 0.12 * v, 0.06 + 0.12 * v, 0.08 + 0.13 * v);
      },
      rubber: tintNoise('#1d1e20', 0.3, 3),
      plastic: tintNoise('#2a2c30', 0.3, 3),
      chrome: tintNoise('#b8bcc2', 0.4, 4),
      plate: i % 2 ? '#e8e4d8' : '#e8c840',
      plateText: (p, n, c) => {
        // 번호판 바탕색 위에 흙때
        c.set(i % 2 ? '#e8e4d8' : '#e8c840').multiplyScalar(0.8 + 0.2 * vnoise(p.x * 30, p.y * 30, p.z * 30));
      },
      lampF: '#d8d4c8',
      lampR: '#8a1010',
      seam: '#000000'
    };
    B.push(mat4(x, 0, z, 0, ry, 0));
    for (const pt of carParts()) {
      const pg = B.add(pt.key, pt.geo, null, cols[pt.key]);
      if (pt.key === 'plateText') uvScale(pg, 1, 1, 0, (i % 4) * 0.25);
    }
    shadow(0, 0, 2.6, 5.2);
    B.pop();
  };

  // ---------- 구역 1: 폐허가 된 거리 (z 10 ~ -88) ----------
  const sLen = STAGE_Z[0] - STAGE_Z[1];
  const sMid = (STAGE_Z[0] + STAGE_Z[1]) / 2;
  {
    const road = floorGeo(10, sLen, 2.5, sLen / 4, 20, 98);
    B.add('asphalt', road, mat4(0, 0, sMid), (p, n, c) => {
      // 가장자리 배수로 때, 기름 얼룩
      const edge = Math.max(0, (Math.abs(p.x) - 3.6) / 1.4);
      const v = vnoise(p.x * 0.4, 0, p.z * 0.4);
      const k = 1 - 0.35 * edge * edge - 0.25 * v;
      c.setRGB(k, k, k * 1.02);
    });
  }
  // 물웅덩이(가장자리가 들쭉날쭉한 얇은 판, 하늘·불빛이 비침)
  for (const [px, pz, pr] of [[1.6, -7.5, 0.6], [-2.4, -19.5, 0.8], [2.3, -40, 0.7], [-1.2, -66, 0.9], [3.0, -83, 0.6]]) {
    const pg = new THREE.CircleGeometry(1, 28);
    const pp = pg.attributes.position;
    for (let i = 1; i < pp.count; i++) {
      const a = Math.atan2(pp.getY(i), pp.getX(i));
      const k = 0.7 + 0.45 * vnoise(Math.cos(a) * 1.5 + px, Math.sin(a) * 1.5, pz);
      pp.setXY(i, pp.getX(i) * k * pr * 1.4, pp.getY(i) * k * pr);
    }
    pg.rotateX(-Math.PI / 2);
    B.add('puddle', pg, mat4(px, 0.004, pz, 0, rnd(0, 3), 0), '#2a3444');
  }
  // 맨홀 뚜껑
  for (const [mx, mz] of [[1.2, -8], [-1.6, -33], [0.8, -61], [-0.6, -79]]) {
    const disc = new THREE.CylinderGeometry(0.42, 0.44, 0.03, 28);
    B.add('metal', disc, mat4(mx, 0.006, mz), (p, n, c) => {
      const r = Math.hypot(p.x - mx, p.z - mz);
      const ring = Math.abs(Math.sin(r * 40)) > 0.85 ? 0.6 : 1;
      c.setRGB(0.22 * ring, 0.21 * ring, 0.2 * ring);
    });
  }
  for (const sx of [-1, 1]) {
    // 보도: 블록 판 + 연석(1.5m 마디)
    const walk = uvBoxGeo(3.2, 0.16, sLen, 2);
    B.add('paving', walk, mat4(sx * 6.75, 0.08, sMid), tintNoise('#ffffff', 0.25, 0.5));
    for (let z = STAGE_Z[0]; z > STAGE_Z[1]; z -= 1.5) {
      B.add('concrete', rbox(0.26, 0.2, 1.47, 0.04, 1), mat4(sx * 5.13, 0.1, z - 0.75), tintNoise('#b8b8b4', 0.3, 1.2));
    }
    // 건물: 겉면 + 처마 돌림띠 + 층 띠 + 1층 가게(셔터·간판·차양) + 모서리 기둥
    let zc = STAGE_Z[0] + 4;
    let bi = 0;
    while (zc > STAGE_Z[1] - 6) {
      const bw = rnd(8, 14);
      const bh = Math.round(rnd(11, 24) / 4) * 4 + 0.6;
      const bz = zc - bw / 2;
      const front = sx * 8.2;
      const tone = pick(['#a0644e', '#b8aa8c', '#8f9196', '#7c6a5c', '#9a8270', '#6e7378']);
      const geo = uvBoxGeo(9, bh, bw, 8, R());
      B.add('facade', geo, mat4(sx * 12.7, bh / 2, bz), tintNoise(tone, 0.22, 0.25, 3));
      const trim = tintNoise('#a8a49c', 0.3, 0.8);
      B.add('concrete', rbox(0.5, 0.55, bw + 0.3, 0.08, 1), mat4(front - sx * 0.05, bh + 0.05, bz), trim);
      B.add('concrete', rbox(0.3, 0.2, bw + 0.1, 0.05, 1), mat4(front + sx * 0.02, bh - 0.5, bz), trim);
      for (let fy = 8; fy < bh - 1; fy += 4) B.add('concrete', rbox(0.18, 0.16, bw, 0.04, 1), mat4(front - sx * 0.05, fy - 0.2, bz), trim);
      for (const ez of [bz - bw / 2 + 0.25, bz + bw / 2 - 0.25]) B.add('concrete', rbox(0.3, bh, 0.5, 0.05, 1), mat4(front, bh / 2, ez), trim);
      // 1층 가게
      const shopW = bw - 1.4;
      B.add('concrete', rbox(0.4, 0.5, shopW + 0.4, 0.06, 1), mat4(front - sx * 0.08, 3.85, bz), trim);
      const sh = uvBoxGeo(0.1, 3.4, shopW, 3);
      B.add('shutter', sh, mat4(front - sx * 0.12, 1.75, bz), tintNoise('#ffffff', 0.25, 0.7, 1.2));
      B.add('metal', rbox(0.34, 0.3, shopW + 0.1, 0.06, 1), mat4(front - sx * 0.2, 3.5, bz), tintNoise('#4a4e54', 0.3, 2));
      for (const ez of [bz - shopW / 2, bz + shopW / 2]) B.add('metal', rbox(0.12, 3.4, 0.1, 0.02, 1), mat4(front - sx * 0.14, 1.7, ez), tintNoise('#3a3e44', 0.3, 2));
      if (R() < 0.65) {
        // 차양: 처진 천 + 앞 드림(가리비 끝) + 받침대
        const aw = bw * 0.6;
        const ap = new THREE.PlaneGeometry(2.2, aw, 6, 12);
        const apos = ap.attributes.position;
        for (let i = 0; i < apos.count; i++) {
          const u = (apos.getX(i) + 1.1) / 2.2;
          const v = apos.getY(i) / aw;
          apos.setZ(i, -0.08 * Math.sin(Math.PI * u) * Math.cos(Math.PI * v) - 0.02 * Math.sin(v * 40));
        }
        ap.computeVertexNormals();
        // 줄무늬가 벽에서 바깥쪽으로 뻗게: u 는 벽 따라, v 는 바깥쪽
        const auv = ap.attributes.uv;
        for (let i = 0; i < apos.count; i++) auv.setXY(i, (apos.getY(i) / aw + 0.5) * (aw / 1.6), apos.getX(i) / 2.2 + 0.5);
        ap.rotateX(-Math.PI / 2);
        ap.rotateZ(sx * 0.3);
        const hue = pick(['#a83a32', '#2f6a7a', '#5a7a3a', '#c08a2a', '#6a3a6a']);
        B.add('fabric', ap, mat4(sx * 7.15, 3.57, bz), tintNoise(hue, 0.25, 1.5));
        const val = new THREE.PlaneGeometry(aw, 0.28, 24, 2);
        const vpos = val.attributes.position;
        for (let i = 0; i < vpos.count; i++) if (vpos.getY(i) < 0) vpos.setY(i, vpos.getY(i) + 0.08 * Math.abs(Math.sin((vpos.getX(i) / aw) * Math.PI * 10)));
        val.computeVertexNormals();
        uvScale(val, aw / 1.6, 0.3);
        val.rotateY(sx * Math.PI / 2);
        B.add('fabric', val, mat4(sx * 6.1, 3.11, bz), tintNoise(hue, 0.25, 1.5));
        for (const ez of [bz - aw / 2, bz + aw / 2]) B.add('metal', taperTube([[sx * 8.15, 4.4, ez], [sx * 7.2, 3.85, ez], [sx * 6.15, 3.27, ez]], 0.018, 0.018, 6, 5), null, '#2a2c30');
      }
      // 비상계단(몇 채): 층마다 발판 + 난간 + 비스듬한 사다리
      if (bi % 3 === 1 && bh > 12) {
        for (let fy = 4.4; fy < bh - 3; fy += 4) {
          const fx = front - sx * 0.65;
          B.add('metal', rbox(1.1, 0.06, 3.2, 0.01, 1), mat4(fx, fy, bz), tintNoise('#2a2b2e', 0.4, 2));
          B.add('metal', taperTube([[fx - sx * 0.5, fy + 0.95, bz - 1.6], [fx - sx * 0.5, fy + 0.95, bz + 1.6]], 0.02, 0.02, 2, 5), null, '#26272a');
          for (let k = 0; k <= 6; k++) B.add('metal', new THREE.CylinderGeometry(0.012, 0.012, 0.95, 5), mat4(fx - sx * 0.5, fy + 0.48, bz - 1.6 + k * 0.533), '#26272a');
          // 계단: 옆판 두 개 + 디딤판
          const dir = fy % 8 < 4 ? 1 : -1;
          const ang = Math.atan2(4, 3.0);
          for (const ox of [-0.28, 0.28]) {
            const sg = rbox(0.035, 0.14, 5.0, 0.01, 1);
            sg.rotateX(ang * dir);
            B.add('metal', sg, mat4(fx + ox, fy - 2, bz), '#232427');
          }
          for (let k = 1; k < 16; k++) {
            const t = k / 16;
            B.add('metal', rbox(0.56, 0.02, 0.2, 0.005, 1), mat4(fx, fy - 4 + 4 * t, bz + dir * (-1.5 + 3 * t)), '#2c2d30');
          }
        }
      }
      zc -= bw + rnd(0, 1.2);
      bi++;
    }
  }
  // 가게 간판(거리) — 한 장짜리 질감 묶음
  const streetSigns = signAtlas([
    { ko: '약국', color: '#46e0ff' }, { ko: '편의점', color: '#8aff7a' }, { ko: '노래방', color: '#ff6a8a' }, { ko: '치킨', color: '#ffd23a' },
    { ko: '세탁소', color: '#c77dff' }, { ko: '분식', color: '#ff9b3d' }, { ko: '철물점', color: '#46e0ff' }, { ko: '정육점', color: '#ff6a8a' }
  ]);
  M.signLit = new THREE.MeshBasicMaterial({ map: streetSigns.tex, toneMapped: true });
  M.signDead = new THREE.MeshStandardMaterial({ map: streetSigns.tex, roughness: 0.6, color: '#5a5a5a' });
  {
    let si = 0;
    for (const [sx, z] of [[-1, 2], [1, -6], [-1, -19], [1, -27], [-1, -41], [1, -47], [-1, -63], [1, -71], [-1, -83], [1, 4]]) {
      const pl = new THREE.PlaneGeometry(3.2, 1.0);
      const uv = streetSigns.uv(si % 8);
      const a = pl.attributes.uv;
      for (let i = 0; i < a.count; i++) a.setXY(i, uv.u0 + a.getX(i) * (uv.u1 - uv.u0), uv.v0 + a.getY(i) * (uv.v1 - uv.v0));
      pl.rotateY(-sx * Math.PI / 2);
      B.add(si % 3 === 1 ? 'signDead' : 'signLit', pl, mat4(sx * 7.62, 4.62, z));
      B.add('metal', rbox(0.12, 1.12, 3.32, 0.03, 1), mat4(sx * 7.7, 4.62, z), '#1c1e22');
      si++;
    }
  }
  // 가로등(일부는 꺼짐), 깜빡이는 등
  for (let i = 0; i < 8; i++) {
    const sx = i % 2 ? 1 : -1;
    const z = 4 - i * 12;
    const x = sx * 5.3;
    const dead = i === 3 || i === 6;
    const metalC = tintNoise('#3a3d42', 0.45, 3, 1.2);
    B.add('metal', P.pole, mat4(x, 0, z), metalC);
    B.add('metal', taperTube([[x, 5.6, z], [x - sx * 0.3, 6.05, z], [x - sx * 0.9, 6.15, z], [x - sx * 1.35, 6.08, z]], 0.06, 0.045, 12, 8), null, metalC);
    B.add('metal', P.lampHead, mat4(x - sx * 1.45, 6.0, z, 0, Math.PI / 2, 0), metalC);
    B.add('emit', new THREE.CircleGeometry(1, 20).rotateX(Math.PI / 2), mat4(x - sx * 1.45, 5.99, z, 0, 0, 0, 0.27, 1, 0.13), dead ? '#2a3138' : '#ffcf8a');
    B.add('metal', rbox(0.3, 0.5, 0.22, 0.03, 1), mat4(x + sx * 0.12, 1.2, z), metalC); // 분전함
    shadow(x, z, 0.8, 0.8);
    if (!dead) lights.push({ x: x - sx * 1.4, y: 5.4, z, color: '#ffcd8b', intensity: 84, flicker: i === 2 || i === 5 ? 0.6 : 0.08 });
  }
  // 전깃줄(가로등 사이로 처짐)
  for (const sx of [-1, 1]) {
    const pts = [];
    for (let z = 8; z >= -86; z -= 3) pts.push([sx * 5.6, 7.6 - 0.35 * Math.abs(Math.sin(((z - 8) / 24) * Math.PI)), z]);
    B.add('metal', taperTube(pts, 0.012, 0.012, 64, 4), null, '#111214');
  }
  // 드럼통 불: 녹슨 드럼 + 숯 + 장작 + 불꽃 두 겹(장면이 흔듦)
  // 불꽃: 불길 그림을 그린 판 세 장을 60도씩 엇갈려 세움(어느 쪽에서 봐도 불길 모양). 크기는 장면이 흔듭니다.
  const flameMat = new THREE.MeshBasicMaterial({ map: flameTexture(), color: '#ffd9b0', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, fog: false }); // 안개를 끄지 않으면 검은 바탕에 안개색이 더해져 네모가 비칩니다
  const flameMat2 = flameMat.clone();
  flameMat2.color.set('#ff9a5a'); // 뒤 겹은 더 붉고 어둡게
  const flameGeo = mergeGeometries([0, 1, 2].map((k) => new THREE.PlaneGeometry(2, 1).rotateY((k * Math.PI) / 3)));
  for (const [bx, bz] of [[-3.6, -22], [3.6, -64]]) {
    B.add('rust', P.drum, mat4(bx, 0, bz, 0, rnd(0, 6), 0), tintNoise('#ffffff', 0.3, 3, 0.4));
    B.add('emit', new THREE.CircleGeometry(0.28, 20).rotateX(-Math.PI / 2), mat4(bx, 0.76, bz), '#ff6a1a');
    for (let k = 0; k < 4; k++) B.add('wood', new THREE.CylinderGeometry(0.035, 0.04, 0.55, 7), mat4(bx + rnd(-0.1, 0.1), 0.95, bz + rnd(-0.1, 0.1), rnd(-0.7, 0.7), 0, rnd(-0.7, 0.7)), '#2a1a10');
    shadow(bx, bz, 1.2, 1.2);
    for (let k = 0; k < 2; k++) {
      const f = new THREE.Mesh(flameGeo, flameMat);
      f.position.set(bx + (k ? 0.06 : -0.05), 1.2 + k * 0.05, bz + (k ? -0.04 : 0.05));
      f.rotation.y = k * 1.3;
      f.scale.set(0.26, 0.6, 0.26);
      if (k) f.material = flameMat2;
      f.userData.fire = true;
      g.add(f);
      fireCones.push(f);
    }
    lights.push({ x: bx, y: 1.8, z: bz, color: '#ff822f', intensity: 71, flicker: 0.5 });
  }
  // 버려진 차들
  [[-3.4, -4, 0.3], [3.8, -16, -0.4], [-4, -36, 0.1], [3.4, -42, 2.9], [-3.8, -58, -0.2], [4, -76, 0.5], [-3.2, -84, 3.0], [3.9, 2, 0.1]].forEach(([x, z, r], i) => car(x, z, r, carCols[i % carCols.length], i));
  // 모래주머니 더미(세 줄로 엇갈려 쌓음)
  for (const [x, z, r] of [[-2.2, -12, 0.3], [2.6, -30, -0.2], [-2.6, -48, 0.5], [2.4, -70, 0.1]]) {
    B.push(mat4(x, 0, z, 0, r, 0));
    const rows = [[-0.93, -0.31, 0.31, 0.93], [-0.62, 0, 0.62], [-0.31, 0.31]];
    rows.forEach((row, ry) => {
      for (const bx of row) B.add('burlap', P.sandbag, mat4(bx + rnd(-0.03, 0.03), 0.1 + ry * 0.19, rnd(-0.03, 0.03), rnd(-0.05, 0.05), rnd(-0.1, 0.1), rnd(-0.04, 0.04)), tintNoise('#ffffff', 0.35, 2));
    });
    shadow(0, 0, 2.6, 0.9);
    B.pop();
  }
  // 줄무늬 바리케이드(A 자 다리 + 판 + 경고등)
  const barricade = (x, z, w, h, ry = 0) => {
    B.push(mat4(x, 0, z, 0, ry, 0));
    const bd = uvScale(rbox(w, 0.3, 0.06, 0.025, 1), w / 1.8, 1);
    B.add('stripe', bd, mat4(0, h, 0.04), tintNoise('#ffffff', 0.3, 2));
    B.add('stripe', uvScale(rbox(w, 0.22, 0.06, 0.02, 1), w / 1.8, 1), mat4(0, h - 0.42, 0.04), tintNoise('#ffffff', 0.3, 2));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) B.add('metal', rbox(0.06, h + 0.25, 0.05, 0.015, 1), mat4(sx * (w / 2 - 0.12), (h + 0.25) / 2, sz * 0.12, sz * 0.22, 0, 0), '#d8d8d4');
      B.add('rubber', rbox(0.12, 0.05, 0.5, 0.015, 1), mat4(sx * (w / 2 - 0.12), 0.025, 0), '#1a1a1a');
    }
    B.add('plastic', new THREE.CylinderGeometry(0.06, 0.07, 0.09, 12), mat4(-w / 2 + 0.2, h + 0.2, 0.04), '#2a2a2a');
    B.add('emit', new THREE.SphereGeometry(0.06, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat4(-w / 2 + 0.2, h + 0.24, 0.04), '#ffb020');
    shadow(0, 0, w + 0.4, 0.8);
    B.pop();
  };
  for (const [x, z] of [[-1.6, -26], [1.8, -54], [-1.0, -80]]) barricade(x, z, 1.8, 0.8);
  // 쓰레기: 봉투·상자·깡통·돌 조각·신문지, 소화전·고깔
  for (let i = 0; i < 46; i++) {
    let x = rnd(-5, 5);
    if (Math.abs(x) < 1.4) x = Math.sign(x || 1) * rnd(1.4, 2.2); // 사격 줄 가운데는 비워 둠
    const z = rnd(8, -86);
    const kind = R();
    if (kind < 0.25) {
      const s = rnd(0.8, 1.3);
      B.add('bag', P.bag, mat4(x, 0, z, 0, rnd(0, 6), rnd(-0.2, 0.2), s, s * rnd(0.8, 1.1), s), tintNoise(pick(['#16171a', '#1d2a1f', '#3a3a40']), 0.4, 3));
      shadow(x, z, 0.8 * s, 0.7 * s);
    } else if (kind < 0.45) {
      const w = rnd(0.25, 0.55);
      B.add('plastic', rbox(w, w * rnd(0.5, 0.9), w * rnd(0.6, 1), 0.015, 1), mat4(x, w * 0.3, z, rnd(-0.1, 0.1), rnd(0, 6), rnd(-0.3, 0.3)), (p, n, c) => {
        c.set('#8a6a44').multiplyScalar(0.7 + 0.3 * vnoise(p.x * 20, p.y * 20, p.z * 20));
        if (Math.abs(n.y) > 0.8 && Math.abs(((p.x * 7 + p.z * 3) % 1)) < 0.12) c.set('#c9b48a');
      });
      shadow(x, z, w * 1.6, w * 1.4);
    } else if (kind < 0.65) {
      for (let k = 0; k < 3; k++) B.add('chrome', P.can, mat4(x + rnd(-0.3, 0.3), 0.034, z + rnd(-0.3, 0.3), Math.PI / 2, rnd(0, 6), 0, 1, rnd(0.5, 1), 1), pick(['#c03030', '#3060c0', '#d0d0d0', '#30a050']));
    } else if (kind < 0.88) {
      for (let k = 0; k < 4; k++) {
        const s = rnd(0.05, 0.16);
        B.add('concrete', P.rock, mat4(x + rnd(-0.5, 0.5), s * 0.3, z + rnd(-0.5, 0.5), ...rq(), s), tintNoise(pick(['#8a8684', '#7a5a48', '#6a6a6e']), 0.3, 5));
      }
    } else {
      B.add('plastic', P.paper, mat4(x, 0.008, z, rnd(-0.02, 0.02), rnd(0, 6), rnd(-0.02, 0.02), 1.3, 1, 1.3), paperCol('#9c9686'));
    }
  }
  for (const [hx, hz] of [[-5.5, -10], [5.6, -38], [-5.5, -67]]) {
    B.add('gloss', P.hydrant, mat4(hx, 0.16, hz, 0, rnd(0, 6), 0), tintNoise('#b02a1e', 0.35, 4));
    shadow(hx, hz, 0.5, 0.5, 0, 0.17);
  }
  for (const [cx, cz] of [[-1.2, -14.5], [-0.7, -15.2], [2.9, -33], [-2.9, -51.5], [3.2, -73], [0.5, -81]]) {
    B.push(mat4(cx, 0, cz, 0, rnd(0, 6), 0));
    B.add('plastic', P.cone, null, (p, n, c) => {
      const y = p.y;
      if (y > 0.3 && y < 0.38) c.set('#e8e8e8');
      else if (y > 0.48 && y < 0.54) c.set('#e8e8e8');
      else c.set('#e8641a').multiplyScalar(0.85 + 0.15 * vnoise(p.x * 9, p.y * 9, p.z * 9));
    });
    B.add('rubber', P.coneBase, null, '#1a1a1a');
    shadow(0, 0, 0.6, 0.6);
    B.pop();
  }

  // ---------- 쇼핑몰 입구 (z -88) ----------
  const doorW = 11;
  for (const sx of [-1, 1]) {
    B.add('concrete', uvBoxGeo(8, 14, 3, 6), mat4(sx * (doorW / 2 + 4), 7, STAGE_Z[1]), tintNoise('#9a9ca0', 0.25, 0.4, 2));
    // 입구 기둥 테
    B.add('concrete', rbox(0.6, 5.5, 3.3, 0.08, 1), mat4(sx * (doorW / 2 + 0.3), 2.75, STAGE_Z[1]), tintNoise('#b8b4ac', 0.25, 0.8));
  }
  B.add('concrete', uvBoxGeo(doorW + 0.2, 8.5, 3, 6), mat4(0, 9.5, STAGE_Z[1]), tintNoise('#9a9ca0', 0.25, 0.4));
  B.add('concrete', rbox(doorW + 1.4, 0.4, 3.6, 0.08, 1), mat4(0, 5.45, STAGE_Z[1] + 0.1), tintNoise('#b8b4ac', 0.25, 0.8));
  // 깨진 유리문 틀
  for (let k = -2; k <= 2; k++) B.add('metal', rbox(0.1, 5.2, 0.12, 0.02, 1), mat4(k * 2.6, 2.6, STAGE_Z[1] - 1.2), '#2a2d32');
  B.add('metal', rbox(doorW, 0.12, 0.14, 0.02, 1), mat4(0, 5.2, STAGE_Z[1] - 1.2), '#2a2d32');
  // 입구 위 간판(테두리 전구)
  const mallSign = new THREE.Mesh(new THREE.PlaneGeometry(9, 2.8), new THREE.MeshBasicMaterial({ map: signAtlas([{ ko: '드림 몰', color: '#ff4fa0' }]).tex }));
  {
    // 묶음 질감의 첫 칸만 보이게 UV 를 줄임
    const a = mallSign.geometry.attributes.uv;
    for (let i = 0; i < a.count; i++) a.setX(i, a.getX(i) * 0.25);
  }
  mallSign.position.set(0, 10.8, STAGE_Z[1] + 1.6);
  g.add(mallSign);
  B.add('metal', rbox(9.5, 3.2, 0.2, 0.06, 1), mat4(0, 10.8, STAGE_Z[1] + 1.46), '#1a1c20');
  for (let i = 0; i < 26; i++) {
    const t = i / 26;
    const per = 2 * (9.3 + 3.0);
    let d = t * per;
    let bx;
    let by;
    if (d < 9.3) [bx, by] = [-4.65 + d, 12.3];
    else if ((d -= 9.3) < 3.0) [bx, by] = [4.65, 12.3 - d];
    else if ((d -= 3.0) < 9.3) [bx, by] = [4.65 - d, 9.3];
    else [bx, by] = [-4.65, 9.3 + (d - 9.3)];
    B.add('emit', new THREE.SphereGeometry(0.05, 8, 6), mat4(bx, by, STAGE_Z[1] + 1.6), i % 5 === 2 ? '#3a2a20' : '#ffd8a0');
  }
  lights.push({ x: 0, y: 8, z: STAGE_Z[1] + 5, color: '#ff4fa0', intensity: 40, flicker: 0.3 });

  // ---------- 구역 2: 버려진 쇼핑몰 (z -88 ~ -156) ----------
  const mLen = STAGE_Z[1] - STAGE_Z[2];
  const mMid = (STAGE_Z[1] + STAGE_Z[2]) / 2;
  const mHalf = 9.4;
  B.add('tile', floorGeo(mHalf * 2, mLen, 5, mLen / 4, 19, 68), mat4(0, 0, mMid), (p, n, c) => {
    const v = vnoise(p.x * 0.5, 0, p.z * 0.5);
    const edge = Math.max(0, (Math.abs(p.x) - 7) / 2.4);
    const k = 1 - 0.3 * v - 0.3 * edge;
    c.setRGB(k, k * 0.98, k * 0.95);
  });
  {
    const ceil = floorGeo(mHalf * 2, mLen, 4, mLen / 4, 2, 8);
    ceil.rotateX(Math.PI);
    B.add('concrete', ceil, mat4(0, 7.2, mMid), tintNoise('#5a5c60', 0.3, 0.3));
  }
  const shopNames = ['카페', '약국', '오락실', '의류', '서점', '푸드', '마트', '신발'];
  const neon = ['#46e0ff', '#ff6a8a', '#ffd23a', '#8aff7a', '#c77dff', '#ff9b3d'];
  const mallSigns = signAtlas(Array.from({ length: 16 }, (_, i) => ({ ko: shopNames[(i % 8 + (i >= 8 ? 3 : 0)) % 8], color: neon[Math.floor(R() * neon.length)] })));
  M.mallSign = new THREE.MeshBasicMaterial({ map: mallSigns.tex });
  for (const sx of [-1, 1]) {
    B.add('concrete', uvBoxGeo(1, 7.2, mLen, 6), mat4(sx * (mHalf + 0.5), 3.6, mMid), tintNoise('#8a8c90', 0.3, 0.3, 1.5));
    for (let i = 0; i < 8; i++) {
      const z = STAGE_Z[1] - 5 - i * 8.2;
      const shH = 2.4 + rnd(0, 1.2);
      // 셔터(반쯤 내려옴) + 셔터 통 + 옆 레일 + 아래 깨진 유리
      B.add('shutter', uvBoxGeo(0.1, shH, 5.6, 3), mat4(sx * (mHalf - 0.1), 4.6 - shH / 2, z), tintNoise('#ffffff', 0.2, 0.8));
      B.add('metal', rbox(0.45, 0.45, 5.9, 0.08, 1), mat4(sx * (mHalf - 0.25), 4.75, z), tintNoise('#4a4e54', 0.3, 2));
      for (const ez of [z - 2.85, z + 2.85]) B.add('metal', rbox(0.16, 4.6, 0.14, 0.02, 1), mat4(sx * (mHalf - 0.12), 2.3, ez), '#2e3136');
      B.add('glass', rbox(0.04, 4.6 - shH, 5.6, 0.01, 1), mat4(sx * (mHalf - 0.04), (4.6 - shH) / 2, z), '#1a2a30');
      B.add('metal', rbox(0.3, 0.3, 6.2, 0.05, 1), mat4(sx * (mHalf - 0.2), 5.1, z), '#1c1e22');
      // 간판(묶음 질감 한 칸)
      const pl = new THREE.PlaneGeometry(4, 1.25);
      const uv = mallSigns.uv(i + (sx > 0 ? 8 : 0));
      const a = pl.attributes.uv;
      for (let q = 0; q < a.count; q++) a.setXY(q, uv.u0 + a.getX(q) * (uv.u1 - uv.u0), uv.v0 + a.getY(q) * (uv.v1 - uv.v0));
      pl.rotateY(-sx * Math.PI / 2);
      B.add('mallSign', pl, mat4(sx * (mHalf - 0.32), 5.85, z));
      B.add('metal', rbox(0.14, 1.4, 4.2, 0.04, 1), mat4(sx * (mHalf - 0.24), 5.85, z), '#15171a');
    }
  }
  for (let i = 0; i < 8; i++) {
    const z = STAGE_Z[1] - 6 - i * 8.6;
    for (const sx of [-1, 1]) {
      // 기둥: 둥근 모서리 몸통 + 밑동 + 머리 테
      const pc = tintNoise('#a7a9ac', 0.22, 0.9, 1.0);
      B.add('concrete', rbox(0.9, 7.2, 0.9, 0.08, 1), mat4(sx * 5.4, 3.6, z), pc);
      B.add('concrete', rbox(1.06, 0.35, 1.06, 0.05, 1), mat4(sx * 5.4, 0.175, z), tintNoise('#6a6c70', 0.25, 1));
      B.add('concrete', rbox(1.1, 0.3, 1.1, 0.05, 1), mat4(sx * 5.4, 6.95, z), pc);
      shadow(sx * 5.4, z, 1.9, 1.9);
      // 천장 형광등(몇 개는 꺼짐): 함 + 빛나는 판
      const on = !((i + (sx > 0 ? 1 : 0)) % 3 === 0);
      B.add('metal', rbox(0.42, 0.1, 2.75, 0.03, 1), mat4(sx * 2.6, 7.12, z + 2), '#c8ccd0');
      B.add('emit', new THREE.PlaneGeometry(0.3, 2.6).rotateX(Math.PI / 2), mat4(sx * 2.6, 7.065, z + 2), on ? '#dff0ff' : '#2a3138');
    }
    lights.push({ x: 0, y: 6.4, z: z + 2, color: i % 3 === 0 ? '#9fb8d8' : '#cfe8ff', intensity: i % 3 === 0 ? 22 : 38, flicker: i % 3 === 0 ? 0.7 : 0.1 });
  }
  // 죽은 분수
  {
    const fx = 5.4;
    const fz = -134;
    B.add('concrete', P.fountainBasin, mat4(fx, 0, fz), tintNoise('#b8b6b0', 0.3, 1.5, 0.3));
    B.add('concrete', P.fountainCol, mat4(fx, 0, fz), tintNoise('#c0beb8', 0.3, 2, 1.0));
    const water = new THREE.Mesh(new THREE.CircleGeometry(2.06, 40).rotateX(-Math.PI / 2), M.water);
    water.position.set(fx, 0.42, fz);
    g.add(water);
    for (let k = 0; k < 10; k++) B.add('leaf', new THREE.PlaneGeometry(0.12, 0.08).rotateX(-Math.PI / 2), mat4(fx + rnd(-1.6, 1.6), 0.425, fz + rnd(-1.6, 1.6), 0, rnd(0, 6), 0), pick(['#5a4020', '#6a5a2a', '#3a2a18']));
    shadow(fx, fz, 5.4, 5.4);
  }
  // 벤치(나무 살 + 주물 다리), 화분(콘크리트 + 흙 + 잎)
  for (let i = 0; i < 7; i++) {
    const z = STAGE_Z[1] - 12 - i * 8;
    const sx = i % 2 ? 1 : -1;
    B.push(mat4(sx * 7.2, 0, z, 0, sx * -Math.PI / 2, 0));
    for (let k = 0; k < 4; k++) B.add('wood', uvScale(rbox(1.7, 0.035, 0.1, 0.012, 1), 1, 1), mat4(0, 0.46, -0.17 + k * 0.115), tintNoise('#c8a080', 0.3, 3));
    for (let k = 0; k < 3; k++) B.add('wood', rbox(1.7, 0.1, 0.035, 0.012, 1), mat4(0, 0.6 + k * 0.13, -0.24 - k * 0.025, -0.2, 0, 0), tintNoise('#c8a080', 0.3, 3));
    for (const lx of [-0.72, 0.72]) B.add('metal', P.benchLeg, mat4(lx, 0, 0), '#1e2024');
    shadow(0, 0, 2.0, 0.9);
    B.pop();
    const px = sx * 3.9;
    const pz = z + 3;
    B.add('concrete', rbox(1.1, 0.7, 1.1, 0.06, 3), mat4(px, 0.35, pz), tintNoise('#9a9894', 0.3, 2, 0.4));
    B.add('rubber', rbox(0.96, 0.04, 0.96, 0.01, 1), mat4(px, 0.68, pz), tintNoise('#2a1e14', 0.4, 5));
    B.add('leaf', P.plant, mat4(px, 0, pz, 0, rnd(0, 6), 0, rnd(0.9, 1.2)), (p, n, c) => {
      const v = vnoise(p.x * 6, p.y * 6, p.z * 6);
      c.setRGB(0.16 + 0.15 * v, 0.24 + 0.12 * v, 0.1 + 0.04 * v);
      if (v > 0.7) c.setRGB(0.42, 0.32, 0.14);
    });
    shadow(px, pz, 1.6, 1.6);
  }
  // 미끄럼 주의 판, 떨어진 종이
  for (const [wx, wz] of [[-2.4, -106], [3.1, -127], [-1.2, -147]]) {
    const wr = rnd(0, 6);
    B.add('gloss', P.wetSign, mat4(wx, 0, wz, 0, wr, 0), tintNoise('#e8c420', 0.25, 6));
    B.add('rubber', P.wetFeet, mat4(wx, 0, wz, 0, wr, 0), '#1a1a1a');
    B.add('wetLabel', P.wetLabel, mat4(wx, 0, wz, 0, wr, 0), tintNoise('#ffffff', 0.2, 5));
    shadow(wx, wz, 0.6, 0.5);
  }
  for (let i = 0; i < 24; i++) B.add('plastic', P.paper, mat4(rnd(-8, 8), 0.004, rnd(-90, -154), 0, rnd(0, 6), 0), paperCol(pick(['#a8a498', '#9a8e76', '#b0a896'])));
  // 위쪽에서 비치는 달빛 기둥
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 3.4, 7, 24, 1, true), new THREE.MeshBasicMaterial({ color: '#9ab7ff', transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
  shaft.position.set(0, 3.6, -120);
  g.add(shaft);
  lights.push({ x: 0, y: 6, z: -120, color: '#8aa8ff', intensity: 55, flicker: 0 });
  // 몰 끝: 롤 셔터 문 + 셔터 통
  B.add('shutter', uvBoxGeo(mHalf * 2, 7.2, 1, 3), mat4(0, 3.6, STAGE_Z[2] + 0.5), tintNoise('#ffffff', 0.2, 0.4, 2));
  B.add('metal', rbox(mHalf * 2, 0.6, 0.6, 0.1, 1), mat4(0, 6.9, STAGE_Z[2] + 1.1), '#3a3e44');

  // ---------- 구역 3: 지하 주차장 (z -156 ~ -222) ----------
  const gLen = STAGE_Z[2] - STAGE_Z[3];
  const gMid = (STAGE_Z[2] + STAGE_Z[3]) / 2;
  const gHalf = 11;
  B.add('concrete', floorGeo(gHalf * 2, gLen, 5, gLen / 4, 22, 66), mat4(0, 0, gMid), (p, n, c) => {
    const v = vnoise(p.x * 0.6, 0, p.z * 0.6);
    const oil = vnoise(p.x * 1.7 + 4, 0, p.z * 1.7) > 0.72 ? 0.45 : 0;
    const k = (1 - 0.25 * v - oil) * 0.82;
    c.setRGB(k, k, k * 1.01);
  });
  // 천장: 앞쪽은 4.6m, 보스가 서는 안쪽 하역장(z < BAY_Z)은 7.6m 로 높게(키 6m 보스 머리가 천장에 묻히지 않게)
  const BAY_Z = -190;
  const GH = (z) => (z < BAY_Z ? 7.6 : 4.6);
  {
    const l1 = STAGE_Z[2] - BAY_Z;
    const l2 = BAY_Z - STAGE_Z[3];
    const c1 = floorGeo(gHalf * 2, l1, 5, l1 / 4, 2, 6).rotateX(Math.PI);
    B.add('concrete', c1, mat4(0, 4.6, (STAGE_Z[2] + BAY_Z) / 2), tintNoise('#4a4c50', 0.3, 0.3));
    const c2 = floorGeo(gHalf * 2, l2, 5, l2 / 4, 2, 6).rotateX(Math.PI);
    B.add('concrete', c2, mat4(0, 7.6, (BAY_Z + STAGE_Z[3]) / 2), tintNoise('#4a4c50', 0.3, 0.3));
    for (const sx of [-1, 1]) {
      B.add('concrete', uvBoxGeo(1, 4.6, l1, 6), mat4(sx * (gHalf + 0.5), 2.3, (STAGE_Z[2] + BAY_Z) / 2), tintNoise('#8a8c90', 0.3, 0.3, 1.2));
      B.add('concrete', uvBoxGeo(1, 7.6, l2, 6), mat4(sx * (gHalf + 0.5), 3.8, (BAY_Z + STAGE_Z[3]) / 2), tintNoise('#8a8c90', 0.3, 0.3, 1.2));
    }
    // 천장이 높아지는 곳의 보 머리(아래 끝에 줄무늬)
    B.add('concrete', uvBoxGeo(gHalf * 2 + 2, 3.0, 0.8, 6), mat4(0, 6.1, BAY_Z), tintNoise('#7a7c80', 0.3, 0.4));
    B.add('stripe', uvScale(rbox(gHalf * 2 + 2, 0.32, 0.84, 0.04, 1), (gHalf * 2) / 1.8, 1), mat4(0, 4.76, BAY_Z), tintNoise('#ffffff', 0.3, 1));
    B.add('concrete', uvBoxGeo(gHalf * 2 + 2, 7.6, 1, 6), mat4(0, 3.8, STAGE_Z[3] - 0.5), tintNoise('#8a8c90', 0.3, 0.3, 1.2));
  }
  // 안쪽 큰 셔터와 비상등
  B.add('shutter', uvBoxGeo(9, 3.8, 0.2, 3), mat4(0, 1.9, STAGE_Z[3] + 0.2), tintNoise('#ffffff', 0.2, 0.6, 1));
  B.add('stripe', uvScale(rbox(9.4, 0.3, 0.3, 0.04, 1), 9.4 / 1.8, 1), mat4(0, 3.9, STAGE_Z[3] + 0.3), tintNoise('#ffffff', 0.3, 1));
  for (const sx of [-1, 1]) {
    B.add('metal', rbox(0.56, 0.26, 0.16, 0.04, 1), mat4(sx * 5.4, 3.5, STAGE_Z[3] + 0.32), '#2a2a2e');
    B.add('emit', rbox(0.48, 0.18, 0.06, 0.02, 1), mat4(sx * 5.4, 3.5, STAGE_Z[3] + 0.4), '#ff3030');
  }
  lights.push({ x: 0, y: 3.4, z: STAGE_Z[3] + 3, color: '#ff3a2a', intensity: 60, flicker: 0.35 });
  for (let i = 0; i < 7; i++) {
    const z = STAGE_Z[2] - 6 - i * 9;
    [-4.8, 4.8, -10, 10].forEach((x, xi) => {
      // 기둥: 둥근 모서리 + 밑동 줄무늬 띠 + 위 번호판 칸(네 면에 구역 번호)
      B.add('concrete', rbox(0.8, GH(z), 0.8, 0.06, 1), mat4(x, GH(z) / 2, z), tintNoise('#a0a2a4', 0.25, 0.9, 0.9));
      B.add('stripe', uvScale(rbox(0.84, 0.9, 0.84, 0.05, 1), 0.5, 0.5), mat4(x, 0.45, z), tintNoise('#ffffff', 0.35, 2));
      B.add('plastic', rbox(0.84, 0.5, 0.84, 0.04, 1), mat4(x, 2.6, z), tintNoise('#2a5a9a', 0.25, 3));
      for (let f = 0; f < 4; f++) {
        const lab = uvScale(new THREE.PlaneGeometry(0.7, 0.4), 0.25, 1 / 7, xi * 0.25, (6 - i) / 7);
        B.add('pillarLabel', lab.translate(0, 0, 0.4225).rotateY((f * Math.PI) / 2), mat4(x, 2.6, z), tintNoise('#ffffff', 0.2, 4));
      }
      shadow(x, z, 1.6, 1.6);
    });
    // 주차선 + 바퀴 멈춤턱
    for (const sx of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        B.add('plastic', rbox(0.12, 0.012, 4.5, 0.004, 1), mat4(sx * (6.6 + k * 1.2 - 0.2), 0.006, z + 2.2), (p, n, c) => {
          const v = vnoise(p.x * 6, 0, p.z * 2);
          c.set('#d8d2b0').multiplyScalar(0.5 + 0.5 * Math.min(1, v * 1.6));
        });
        if (k < 3) B.add('concrete', rbox(0.9, 0.12, 0.18, 0.04, 1), mat4(sx * (7.2 + k * 1.2), 0.06, z + 4.2), tintNoise('#c8c4a0', 0.3, 3));
      }
    }
    // 천장 배관(이음 테·걸이) · 조명 함
    for (const x of [-7.5, 7.5]) {
      B.add('metal', new THREE.CylinderGeometry(0.14, 0.14, 9, 14).rotateX(Math.PI / 2), mat4(x, 4.2, z + 4.5), tintNoise('#56606a', 0.35, 2));
      for (const dz of [0.2, 4.5, 8.8]) {
        B.add('metal', new THREE.TorusGeometry(0.155, 0.025, 6, 16), mat4(x, 4.2, z + dz), '#3a4048');
        B.add('metal', rbox(0.03, 0.25, 0.03, 0.01, 1), mat4(x, 4.45, z + dz), '#2a2e34');
      }
    }
    const dead = i % 4 === 1;
    const ly = GH(z);
    B.add('metal', rbox(0.5, 0.12, 2.35, 0.03, 1), mat4(0, ly - 0.08, z), '#9a9ea4');
    B.add('emit', new THREE.PlaneGeometry(0.4, 2.2).rotateX(Math.PI / 2), mat4(0, ly - 0.145, z), dead ? '#2a3138' : '#ffa04d');
    if (!dead) lights.push({ x: 0, y: ly - 0.6, z, color: '#ffa04d', intensity: ly > 5 ? 55 : 40, flicker: i % 3 === 0 ? 0.5 : 0.06 });
  }
  // 비상구 표시
  B.add('emit', rbox(0.9, 0.3, 0.05, 0.02, 1), mat4(-8, 3.6, STAGE_Z[3] + 0.08), '#1ee07a');
  [[-8, -166, 0.1], [8.4, -172, 3.0], [-8.2, -184, -0.1], [7.6, -190, 0.2], [-7.6, -204, 3.1], [8.2, -210, 0]].forEach(([x, z, r], i) => car(x, z, r, carCols[(i + 2) % carCols.length], i + 1));
  for (const [x, z] of [[-3.2, -176], [3.0, -186], [-2.6, -200]]) barricade(x, z, 2.2, 0.7);

  // ---------- 합치기 ----------
  B.build(g, M, { chunk: 40 });

  // 건물 입면의 배수관과 창호, 연석 조명. 장식 난수는 기존 장면과 독립적이다.
  const detail = seeded(3707);
  const street = new Structure();
  for (const sign of [-1, 1]) {
    for (let z = 6; z > STAGE_Z[1] + 5; z -= 8) {
      const x = sign * 7.86;
      street.pole(0x6c716e, x, 7.85, z, .079, 8);
      street.beam(0x5f6769, x, 7.74, z, .18, .14, 8.0);
      for (const y of [4.35, 6.55, 8.45, 10.3]) {
        street.beam(0x384453, x, y, z, .49, .085, .22);
      }
      const ac = z - 1.2;
      street.box(0x8a9090, x, 4.52, ac, .65, .83, 1.16);
      for (let j = -3; j <= 3; ++j) street.beam(0x263240, x - sign * .33, 4.52 + j * .088, ac, .068, .056, .92);
      street.beam(0x59626c, sign * 5.0, .13, z, .047, .14, .84);
      street.lamp(sign > 0 ? 0x94754d : 0x527894, sign * 4.97, .144, z, .024, .056, .58);
      street.lamp(detail() < .55 ? 0xd2a461 : 0x6893a9, x - sign * .16, 3.8, z - 2.75, .12, .085, 2.37);
    }
  }
  street.build(g, 'Street detail');
  // 상가 천장의 채광창 프레임과 양측 간접 조명.
  const arcade = new Structure();
  for (let z = STAGE_Z[1] - 3; z > STAGE_Z[2] + 2; z -= 4) {
    arcade.beam(0x707b80, 0, 6.76, z, 18.72, .16, .23);
    for (let i = -4; i <= 4; ++i) {
      arcade.beam(0x36434c, i * 2, 6.98, z, .15, .29, 4);
      if (Math.abs(i) === 3) arcade.lamp(0x577885, i * 2, 6.73, z, .11, .047, 3.7);
    }
    for (const sign of [-1, 1]) {
      arcade.beam(0x82786f, sign*8.12, 4.29, z, .34, .24, 4);
      arcade.lamp(0xb88a54, sign*7.96, 4.18, z, .1, .053, 3.6);
    }
  }
  arcade.build(g, 'Atrium glazing');
  // 지하 주차장의 천장 설비와 콘크리트 이음매.
  const garage = new Structure();
  for (let z = STAGE_Z[2] - 3; z > STAGE_Z[3] + 2; z -= 6) {
    const y = GH(z);
    garage.beam(0x525860, 0, y - .37, z, 21.75, .13, .14);
    for (const s of [-1, 1]) {
      garage.beam(0x524239, s * 5.5, y - .24, z, .44, .24, 6);
      garage.pole(0x56626a, s * 5.12, y - .26, z, .095, 6, Math.PI/2);
      garage.beam(0x777169, s * 10.93, 1.3, z, .12, .084, 6);
      garage.lamp(detail() < .8 ? 0xb2824c : 0x493e37, s*5.5, y - .48, z, .2, .07, 1.7);
      garage.lamp(0x76634d, s*10.85, .31, z, .06, .075, .66);
    }
  }
  garage.build(g, 'Parking ventilation');
  g.userData.fireCones = fireCones;
  g.userData.materials = M;
  return { group: g, lights };
}
