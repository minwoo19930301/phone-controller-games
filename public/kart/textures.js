// 카트 화면 공통 캔버스 텍스처 도우미와 빛 번짐·불꽃 텍스처.
import * as THREE from 'three';

// opt.repeat: 반복, opt.nearest: 픽셀 그대로, opt.linear: 색 공간 없이(거칠기·금속 같은 데이터 텍스처)
export function canvasTex(w, h, draw, opt = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = opt.linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (opt.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  if (opt.nearest) { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; }
  return t;
}

export const glowTex = canvasTex(64, 64, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,255,255,.45)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, w, h);
});

// 불꽃 텍스처: 왼쪽(뿌리)이 진하고 오른쪽 끝으로 가늘어지는 혀 모양. 추격 불꽃에 씁니다.
export const flameTex = canvasTex(128, 32, (g, w, h) => {
  const gr = g.createLinearGradient(0, 0, w, 0);
  gr.addColorStop(0, 'rgba(255,255,255,0)');
  gr.addColorStop(0.18, 'rgba(255,255,255,.95)');
  gr.addColorStop(0.55, 'rgba(255,255,255,.55)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(0, h / 2);
  g.quadraticCurveTo(w * 0.2, 1, w * 0.45, h * 0.18);
  g.quadraticCurveTo(w * 0.8, h * 0.32, w, h / 2);
  g.quadraticCurveTo(w * 0.8, h * 0.68, w * 0.45, h * 0.82);
  g.quadraticCurveTo(w * 0.2, h - 1, 0, h / 2);
  g.fill();
});
