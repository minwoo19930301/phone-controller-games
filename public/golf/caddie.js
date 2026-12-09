// 캐디: 골프백 옆에 서서 골퍼를 지켜보는 사람(공통 사람 키트 /common/human.js, 기본 hero 단계).
// 그림만 있는 사람입니다. 공·판정과 상관없고, 골프백이 숨으면 같이 숨습니다.
import * as THREE from 'three';
import { makeHuman } from '/common/human.js';

const _p = new THREE.Vector3();

// tier: 'hero'(기본, 가까이 보이는 PC 화면) 또는 'mid'(느린 기기·낮은 품질. 삼각형 약 1/3)
export function makeCaddie({ tier = 'hero' } = {}) {
  const h = makeHuman({
    tier,
    seed: 31,
    build: { age: 'adult', height: 1.74, bodyType: 'average' },
    skin: '#c99272',
    hair: { style: 'short', color: '#1d1611' },
    face: { expression: 'smile' },
    outfit: {
      top: { type: 'polo', color: '#f3f1ea' },
      bottom: { type: 'trousers', color: '#3b4a38' },
      shoes: 'sneakers',
      headwear: { type: 'cap', color: '#1d3b2a' },
      accent: '#1d3b2a'
    },
    pose: 'idle'
  });
  h.root.name = 'caddie';
  h.root.traverse((o) => {
    if (o.isSkinnedMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    } else if (o.isMesh) {
      // 키트의 발밑 접지 그림자(원판): 비탈에서도 땅에 묻히지 않게 조금 띄우고 넓힙니다. 그림자는 드리우지 않음
      o.castShadow = false;
      o.position.y = 0.02;
      o.scale.multiplyScalar(1.2);
    }
  });
  const look = new THREE.Vector3();
  return {
    human: h,
    root: h.root,
    // (x, groundY, z) 에 세우고 (tx, tz) 쪽을 봅니다. 고개는 lookAt 점(월드)
    place(x, y, z, tx, tz, lookAt) {
      h.root.position.set(x, y, z);
      h.root.rotation.set(0, Math.atan2(tx - x, tz - z), 0);
      h.root.updateMatrixWorld(true);
      if (lookAt) h.lookAt(look.copy(lookAt));
    },
    update(dt) {
      if (h.root.visible) h.update(dt);
    },
    dispose() {
      h.dispose();
      h.root.removeFromParent();
    },
    // 머리 높이(카메라·시험용)
    headWorld(out = _p) {
      return h.socket('head').getWorldPosition(out);
    }
  };
}
