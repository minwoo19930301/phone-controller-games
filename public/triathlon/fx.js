// 물보라·흙먼지·물결 고리.
import * as THREE from 'three';

function dot() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.6, 'rgba(255,255,255,.6)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function pool(scene, n, { color, size, gravity, life, opacity }) {
  const pos = new Float32Array(n * 3), vel = new Float32Array(n * 3), age = new Float32Array(n).fill(99);
  pos.fill(-999);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const m = new THREE.PointsMaterial({ color, size, map: dot(), transparent: true, depthWrite: false, opacity, sizeAttenuation: true });
  const points = new THREE.Points(g, m);
  points.frustumCulled = false;
  points.renderOrder = 6;
  scene.add(points);
  let next = 0;
  return {
    emit(p, count, spread, up) {
      for (let i = 0; i < count; i++) {
        const k = next++ % n;
        pos.set([p.x + (Math.random() - 0.5) * 0.2, p.y + 0.05, p.z + (Math.random() - 0.5) * 0.2], k * 3);
        vel.set([(Math.random() - 0.5) * spread, up * (0.4 + Math.random() * 0.8), (Math.random() - 0.5) * spread], k * 3);
        age[k] = 0;
      }
    },
    update(dt) {
      for (let k = 0; k < n; k++) {
        if (age[k] > life) continue;
        age[k] += dt;
        if (age[k] > life) { pos[k * 3 + 1] = -999; continue; }
        vel[k * 3 + 1] -= gravity * dt;
        for (let j = 0; j < 3; j++) pos[k * 3 + j] += vel[k * 3 + j] * dt;
      }
      g.attributes.position.needsUpdate = true;
    }
  };
}

export function createFx(scene) {
  const water = pool(scene, 700, { color: '#eef8ff', size: 0.12, gravity: 7, life: 0.55, opacity: 0.9 });
  const dust = pool(scene, 500, { color: '#c3a172', size: 0.5, gravity: 0.8, life: 0.9, opacity: 0.35 });
  const confetti = ['#ff5a5f', '#ffc93c', '#3ab4ff', '#5ee07a', '#ffffff'].map((c) => pool(scene, 120, { color: c, size: 0.2, gravity: 2.2, life: 3, opacity: 1 }));
  const ringG = new THREE.RingGeometry(0.82, 1, 36);
  ringG.rotateX(-Math.PI / 2);
  const rings = Array.from({ length: 48 }, () => {
    const m = new THREE.Mesh(ringG, new THREE.MeshBasicMaterial({ color: '#d8f0ff', transparent: true, opacity: 0, depthWrite: false }));
    m.renderOrder = 5;
    m.visible = false;
    scene.add(m);
    return { m, age: 9, size: 1 };
  });
  let ri = 0;
  return {
    splash: (p, n, v = 1) => water.emit(p, n, 1.2 * v, 1.5 * v),
    dust: (p, n) => dust.emit(p, n, 1.2, 0.8),
    confetti: (p) => confetti.forEach((c) => c.emit(p, 22, 6, 5)),
    ripple(p, size) {
      const r = rings[ri++ % rings.length];
      r.age = 0; r.size = size;
      r.m.position.set(p.x, 0.03, p.z);
      r.m.visible = true;
    },
    update(dt) {
      water.update(dt); dust.update(dt); confetti.forEach((c) => c.update(dt));
      for (const r of rings) {
        if (!r.m.visible) continue;
        r.age += dt;
        const k = r.age / 1.3;
        if (k >= 1) { r.m.visible = false; continue; }
        r.m.scale.setScalar(0.25 + k * 1.1 * r.size);
        r.m.material.opacity = 0.2 * (1 - k);
      }
    }
  };
}
