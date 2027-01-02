// 몸체는 z축의 음의 방향으로 뻗는다. 정적 부품은 재질별로 합쳐 모바일 드로우 콜을 줄인다.
import * as THREE from 'three';
import { makeGrip } from './grip.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function grainTexture() {
  // 사출 플라스틱의 엠보와 금속의 헤어라인. 색과 미세 요철에 같은 무늬를 쓴다.
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d');
  const data = g.createImageData(256, 256);
  for (let i = 0; i < data.data.length; i += 4) {
    const v = 184 + Math.random() * 70;
    data.data.set([v, v, v, 255], i);
  }
  g.putImageData(data, 0, 0);
  g.fillStyle = 'rgba(40,40,40,.12)';
  for (let i = 0; i < 180; i++) g.fillRect(Math.random() * 256, Math.random() * 256, 0.8, 4 + Math.random() * 108);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

function coatedGlass() {
  const c = document.createElement('canvas'); c.width = c.height = 192;
  const g = c.getContext('2d');
  const body = g.createRadialGradient(72, 60, 3, 96, 96, 97);
  body.addColorStop(0, '#4368a2'); body.addColorStop(0.4, '#212345');
  body.addColorStop(0.8, '#140d27'); body.addColorStop(0.97, '#572285');
  body.addColorStop(1, '#0b0c29'); g.fillStyle = body; g.fillRect(0, 0, 192, 192);
  const flare = g.createLinearGradient(0, 0, 73, 92);
  flare.addColorStop(0, '#ffffff'); flare.addColorStop(0.6, '#adb5ff8a'); flare.addColorStop(1, '#9f9aff00');
  g.fillStyle = flare;
  g.beginPath(); g.ellipse(88, 66, 110, 51, -0.43, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#d2adffa0'; g.lineWidth = 2;
  g.beginPath(); g.arc(96, 96, 84, 0.19, 1.51); g.stroke();
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({
    map, emissiveMap: map, emissive: 0x8087d6, metalness: 0.35, roughness: 0.28
  });
}

function counter() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 160;
  const ctx = c.getContext('2d');
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = false; map.minFilter = THREE.LinearFilter;
  const screen = new THREE.MeshBasicMaterial({ map, toneMapped: false });
  let prev = '';
  function update(w, left, mag, reloading, color) {
    const id = [w, left, reloading].join('-');
    if (id === prev) return;
    prev = id;
    const ink = left && !reloading ? color : '#ff7d40';
    ctx.fillStyle = '#06121a'; ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.font = 'bold 36px monospace';
    ctx.fillText(['PX', 'BX', 'LX'][w], 40, 47);
    ctx.shadowColor = ink; ctx.shadowBlur = 12;
    ctx.font = 'bold 122px monospace';
    ctx.fillText(reloading ? '--' : String(left).padStart(2, '0'), 162, 112);
    ctx.shadowBlur = 0;
    for (let i = 0; i < 3; i++) ctx.fillRect(15, 60 + i * 18, 48, 8);
    for (let i = 0; i < mag; i++) {
      ctx.fillStyle = !reloading && i < left ? ink : '#284050';
      ctx.fillRect(14 + i * 228 / mag, 128, 228 / mag - 5, 18);
    }
    map.needsUpdate = true;
  }
  return { screen, update };
}

export function buildBlasters() {
  const texture = grainTexture();
  const finish = (color, metalness, roughness, bumpScale) => new THREE.MeshStandardMaterial({
    color, metalness, roughness, map: texture, bumpMap: texture, bumpScale
  });
  const steel = finish(0xb1c2d2, 0.81, 0.32, 0.00022);
  const shell = finish(0x495568, 0.63, 0.36, 0.00014);
  const rubber = finish(0x161c24, 0.12, 0.72, 0.0005);
  const inset = new THREE.MeshStandardMaterial({ color: 0x040609, roughness: 0.76 });
  const glow = new THREE.MeshBasicMaterial({ color: 0x57f0ff, toneMapped: false });
  const paint = finish(0xff6523, 0.38, 0.42, 0.0002);
  const lens = coatedGlass();
  const display = counter();

  function build(w) {
    const group = new THREE.Group(), parts = new Map();
    function part(shape, material, x, y, z, tilt = 0) {
      const geom = shape.index ? shape.toNonIndexed() : shape;
      geom.rotateX(tilt); geom.translate(x, y, z);
      if (!parts.has(material)) parts.set(material, []);
      parts.get(material).push(geom);
    }
    const block = (m, x, y, z, a, b, c, r = 0.005) =>
      part(new RoundedBoxGeometry(a, b, c, 1, r), m, x, y, z);
    const tube = (m, x, y, z, r, d, edges = 20) =>
      part(new THREE.CylinderGeometry(r, r, d, edges), m, x, y, z, Math.PI / 2);
    const ring = (m, x, y, z, r, d) => part(new THREE.TorusGeometry(r, d, 6, 24), m, x, y, z);
    const screw = (x, y, z) => {
      tube(inset, x, y, z, 0.009, 0.005, 12);
      tube(steel, x, y, z + 0.003, 0.006, 0.004, 6);
      tube(rubber, x, y, z + 0.006, 0.003, 0.002, 6);
    };
    // 그립, 양각 레일과 통풍구, 플레이어 색 도장, 고무 범퍼 안의 잔탄 표시창.
    const width = [0.166, 0.205, 0.153][w], x = width / 2;
    part(new RoundedBoxGeometry(0.128, 0.38, 0.18, 1, 0.028), rubber, 0, -0.16, 0.185, -0.32);
    block(shell, 0, 0.012, -0.038, width, 0.191, 0.602, 0.024);
    block(rubber, 0, -0.095, -0.178, 0.155, 0.076, 0.286, 0.015);
    block(rubber, 0, -0.13, 0.014, 0.062, 0.032, 0.269);
    block(rubber, 0, -0.09, 0.027, 0.056, 0.08, 0.03);
    block(rubber, 0, 0.03, 0.234, width + 0.014, 0.176, 0.091, 0.021);
    block(steel, 0, 0.035, 0.272, 0.137, 0.1, 0.022, 0.01);
    block(inset, 0, 0.035, 0.282, 0.132, 0.095, 0.011);
    part(new THREE.PlaneGeometry(0.116, 0.073), display.screen, 0, 0.035, 0.288);
    for (const s of [-1, 1]) {
      screw(0.052 * s, 0.1, 0.28); screw(0.052 * s, -0.031, 0.28);
      block(steel, s * (x - 0.024), 0.105, -0.06, 0.033, 0.035, 0.484);
      block(inset, s * (x - 0.024), 0.121, -0.083, 0.018, 0.008, 0.38);
      block(glow, s * (x - 0.024), 0.125, -0.102, 0.009, 0.004, 0.28);
      block(paint, s * x, 0.019, 0.033, 0.016, 0.115, 0.184);
      block(paint, s * (x - 0.011), 0.103, 0.166, 0.009, 0.009, 0.095);
      for (let i = 0; i < 3; i++) block(rubber, s * x, 0.011, 0.032 + i * 0.025, 0.024, 0.076, 0.008);
      block(inset, s * x, 0.018, -0.182, 0.016, 0.072, 0.217);
      for (let i = 0; i < 6; i++) block(shell, s * (x + 0.008), 0.018, -0.268 + i * 0.035, 0.012, 0.077, 0.014);
    }
    block(rubber, 0, 0.106, -0.04, 0.086, 0.025, 0.526);
    for (let i = 0; i < 12; i++) block(shell, 0, 0.121, -0.27 + i * 0.042, 0.088, 0.016, 0.022);
    if (w === 0) {
      // 펄스: 반사식 가늠자
      tube(rubber, 0, 0.035, -0.44, 0.068, 0.24);
      for (let i = 0; i < 4; i++) tube(i === 3 ? glow : shell, 0, 0.035, -0.382 - i * 0.052, 0.075, 0.019);
      tube(steel, 0, 0.035, -0.568, 0.069, 0.041);
      block(rubber, 0, 0.139, 0.07, 0.143, 0.036, 0.1);
      for (const s of [-1, 1]) {
        block(shell, s * 0.055, 0.181, 0.068, 0.021, 0.095, 0.06);
        block(glow, s * 0.055, 0.18, 0.099, 0.008, 0.019, 0.004);
        screw(0.045 * s, 0.142, 0.12);
      }
      block(shell, 0, 0.22, 0.068, 0.125, 0.018, 0.06);
      block(inset, 0, 0.144, -0.277, 0.02, 0.05, 0.02);
      block(glow, 0, 0.162, -0.267, 0.011, 0.014, 0.004);
    } else if (w === 1) {
      // 스캐터: 삼중 발광관과 방열 덮개
      for (const [a, b] of [[-0.068, 0.08], [0.068, 0.08], [0, -0.032]]) {
        tube(rubber, a, b, -0.31, 0.065, 0.43);
        for (let i = 0; i < 6; i++) tube(i % 2 ? steel : glow, a, b, -0.49 + i * 0.052, 0.069, i % 2 ? 0.04 : 0.011);
      }
      block(shell, 0, 0.072, -0.168, 0.272, 0.198, 0.18, 0.028);
      for (let i = -2; i <= 2; i++) {
        block(inset, i * 0.04, 0.17, -0.17, 0.028, 0.008, 0.121);
        block(glow, i * 0.04, 0.174, -0.17, 0.013, 0.005, 0.094);
      }
    } else {
      // 랜스: 코일과 광학 조준경
      tube(rubber, 0, 0.032, -0.584, 0.038, 0.528);
      for (let i = 0; i < 6; i++) {
        tube(steel, 0, 0.032, -0.774 + i * 0.074, 0.065, 0.042);
        ring(glow, 0, 0.032, -0.804 + i * 0.074, 0.059, 0.009);
      }
      block(rubber, 0, 0.151, -0.084, 0.068, 0.072, 0.28);
      tube(shell, 0, 0.203, -0.085, 0.06, 0.396);
      for (const z of [-0.27, 0.093]) {
        tube(rubber, 0, 0.203, z, 0.078, 0.112);
        for (let i = -2; i <= 2; i++) ring(i ? shell : glow, 0, 0.203, z + i * 0.02, 0.077, 0.006);
      }
      ring(steel, 0, 0.203, 0.15, 0.07, 0.005);
      part(new THREE.CircleGeometry(0.061, 36), lens, 0, 0.203, 0.155);
      for (let i = 0; i < 24; i++) {
        const a = i * Math.PI / 12;
        part(new THREE.BoxGeometry(0.0025, i % 3 ? 0.007 : 0.014, 0.002).rotateZ(a),
          i % 3 ? steel : glow, -Math.sin(a) * 0.049, 0.203 + Math.cos(a) * 0.049, 0.156);
      }
      ring(glow, 0, 0.203, 0.156, 0.036, 0.0014);
      tube(glow, 0, 0.203, 0.157, 0.003, 0.002);
    }
    for (const [mat, geoms] of parts) group.add(new THREE.Mesh(mergeGeometries(geoms), mat));
    group.userData.muzzle = new THREE.Vector3(0, 0.035, [-0.59, -0.53, -0.85][w]);
    return group;
  }
  return { models: [0, 1, 2].map(build), grip: makeGrip(paint, rubber), glow, paint, setAmmo: display.update };
}
