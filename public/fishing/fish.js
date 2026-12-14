import * as THREE from 'three';
import { underwater } from './underwater.js';
import { anatomy, forms, trunk, features } from './anatomy.js';
import { fins } from './fins.js';
import { LOOK, paintSkin, paintFin } from './skin.js';

function cv(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  return c;
}

// Wave number, amplitude, stiffness. The eel sends a wave from just behind
// the skull. Tuna drive mostly with the caudal peduncle. Gliding reef fish
// scull their pectoral fins instead of wagging their entire body.
function gait(id) {
  if (['eel','lch'].includes(id)) return [10.7,2.25,1.02, .013];
  if (['ytl','tun','sai','mah'].includes(id)) return [4.4,1.68,3.35,.012];
  if (['ang','lio','blg','brm'].includes(id)) return [5.7,1.12,2.25,.034];
  if (['snk','cat','aro','stg'].includes(id)) return [7.6,1.95,1.58,.021];
  if (['crp','koi','cru'].includes(id)) return [5.1,1.65,1.81,.028];
  return [6.1,1.86,2.04,.019];
}
function animate(mat, U, part) {
  const fin = part === 'fin';
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,U);
    shader.vertexShader = `
      uniform float uTime, uAmp, uFreq, uCurl;
      uniform vec4 uGait;
      ${fin ? 'attribute float flutter;' : ''}
    ` + shader.vertexShader
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        float fbT = clamp(.5-position.x, .0001, 1.);
        float fbTime = uTime*uFreq;
        float fbPhase = fbT*uGait.x-fbTime;
        float fbEnv = uGait.y*pow(fbT, uGait.z);
        float fbWave = sin(fbPhase)*uAmp*fbEnv;
        float fbSlope = -(uGait.x*cos(fbPhase)*uAmp*fbEnv+fbWave*uGait.z/fbT)
                        - uCurl*(3.6*fbT-1.8);
        float fbC = inversesqrt(1.+fbSlope*fbSlope);
        float fbS = fbSlope*fbC;
        objectNormal.xz = mat2(fbC,fbS,-fbS,fbC)*objectNormal.xz;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed.x -= fbS*position.z;
        transformed.z = fbC*position.z + fbWave + uCurl*1.8*fbT*(fbT-1.);
        ${fin ? `
        float beat = sin(fbTime*.72-fbT*6.+uv.y*1.3);
        transformed.z += flutter*uGait.w*beat*clamp(position.z*25.,-1.,1.);
        transformed.y += flutter*uGait.w*.52*cos(fbTime*.72+fbT*1.2);` : ''}`);
  };
  return underwater(mat, 'fish-swim-4-'+part);
}
function texture(canvas, detail) {
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.flipY = false;
  map.anisotropy = detail ? 4 : 1;
  return map;
}

// Cache only the tiers currently referenced by swimmers and the exhibit.
// Detailed models and their original canvas bitmaps are released on eviction.
const cache = new Map();
function acquire(id, detail) {
  const key = id + (detail ? ':macro' : ':pond');
  if (!cache.has(key)) {
    const shape = anatomy(id);
    const width = detail ? 1280 : 384;
    const body = trunk(shape,detail), head = features(id,shape,detail);
    const fan = fins(id,shape.section,detail);
    const skin = texture(paintSkin(id,width,width/2),detail);
    const fin = texture(paintFin(id,detail?512:128,detail?256:64),detail);
    const box = new THREE.Box3();
    for (const geometry of [body,head,fan]) {
      geometry.computeBoundingBox();
      box.union(geometry.boundingBox);
      geometry.computeBoundingSphere();
      geometry.boundingSphere.radius += .12;
    }
    const mouth = new THREE.Vector3(.5,shape.section(0).c,0);
    cache.set(key, {key, refs:0, body, head, fan, skin, fin, box, mouth});
  }
  const asset = cache.get(key);
  asset.refs++;
  return asset;
}
function release(asset) {
  if (--asset.refs) return;
  cache.delete(asset.key);
  for (const geo of [asset.body,asset.head,asset.fan]) geo.dispose();
  for (const texture of [asset.skin,asset.fin]) {
    texture.dispose();
    texture.image.width = texture.image.height = 1;
  }
}

export function makeFish(species, detail = false) {
  const id = Object.hasOwn(forms,species) ? species : 'lmb';
  const asset = acquire(id,detail);
  const U = { uTime:{value:0}, uAmp:{value:.02}, uFreq:{value:1}, uCurl:{value:0},
    uGait:{value:new THREE.Vector4(...gait(id))} };
  const group = new THREE.Group();
  const scaled = LOOK[id].scale > 0;
  const body = detail ? new THREE.MeshPhysicalMaterial({
    map:asset.skin, roughness:scaled ? .39 : .29, metalness:scaled ? .14 : .04,
    clearcoat:.48, clearcoatRoughness:.24, envMapIntensity:.44,
    sheen:.18, sheenRoughness:.56, sheenColor:new THREE.Color('#9ae3ff'),
    bumpMap:asset.skin, bumpScale:scaled ? .068 : .014
  }) : new THREE.MeshStandardMaterial({map:asset.skin,roughness:.48,metalness:.06,envMapIntensity:.46});
  const head = new THREE.MeshStandardMaterial({
    vertexColors:true, roughness:.28, envMapIntensity:.43, side:THREE.DoubleSide
  });
  const fan = new THREE.MeshStandardMaterial({
    map:asset.fin, transparent:true, side:THREE.DoubleSide, roughness:.53,
    alphaTest:.05, depthWrite:true, envMapIntensity:.48
  });
  fan.forceSinglePass = true;
  for (const [part, geo, mat] of [['body',asset.body,body],['head',asset.head,head],['fin',asset.fan,fan]]) {
    const mesh = new THREE.Mesh(geo,animate(mat,U,part));
    mesh.name = part;
    group.add(mesh);
  }
  group.name = id;
  let disposed = false;
  group.userData = {
    species:id, detail, uniforms:U, bounds:asset.box, mouth:asset.mouth,
    dispose() {
      if (disposed) return;
      disposed=true;
      group.removeFromParent();
      for (const m of [body,head,fan]) m.dispose();
      release(asset);
    }
  };
  return group;
}

export function fishShadowTexture() {
  const c = cv(256, 128, (g, W, H) => {
    g.filter = 'blur(6px)';
    g.fillStyle = 'rgba(8,14,12,0.9)';
    g.beginPath();
    g.moveTo(W * 0.96, H * 0.5);
    g.bezierCurveTo(W * 0.85, H * 0.18, W * 0.45, H * 0.2, W * 0.18, H * 0.42);
    g.lineTo(W * 0.04, H * 0.18);
    g.lineTo(W * 0.08, H * 0.5);
    g.lineTo(W * 0.04, H * 0.82);
    g.lineTo(W * 0.18, H * 0.58);
    g.bezierCurveTo(W * 0.45, H * 0.8, W * 0.85, H * 0.82, W * 0.96, H * 0.5);
    g.fill();
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
