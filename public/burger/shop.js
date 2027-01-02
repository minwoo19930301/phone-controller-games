// 버거 크루 가게 정적 모형: 방(바닥·벽·창·간판·후드·카운터·카페·줄 기둥), 바깥(차선·보도·생울타리·나무), 시설(그릴·조립대·계산대·진열대·돈 탁자·드라이브 스루).
// 같은 재질은 Builder 로 합쳐 그리기 호출을 줄입니다. 시설은 지을 수 있어야 해서 시설마다 따로 묶습니다.
// 좌표는 layout.mjs 와 명세 1장 그대로(미터, +x 오른쪽, +z 카메라 쪽, 바닥 y 0).
import * as THREE from 'three';
import { Builder, RB, lathe, roundCyl, place, tint, rng, prep } from './models.js';
import { STATIONS, QUEUE_Z, PADS } from './layout.mjs';

const PI = Math.PI;
const k2 = (r) => ['#D8432F', '#2F6F6A', '#F2B33D'][Math.floor(r() * 3)];
// 벽 조각용 세계 좌표 uv(벽면 축에 맞춰 m 단위 → 반복)
function worldUV(g, axis, scale = 1) {
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (axis === 'z') uv.setXY(i, x / scale, y / scale);
    else if (axis === 'x') uv.setXY(i, z / scale, y / scale);
    else uv.setXY(i, x / scale, z / scale);
  }
  return g;
}
// 상자를 [x0,x1]×[y0,y1]×[z0,z1] 에 맞춰
function boxAt(x0, x1, y0, y1, z0, z1, r = 0.015, seg = 2) {
  const g = RB(Math.max(0.01, x1 - x0), Math.max(0.01, y1 - y0), Math.max(0.01, z1 - z0), r, seg);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
}
const cyl = (r0, r1, h, s = 16) => new THREE.CylinderGeometry(r0, r1, h, s);

// 영업 실적 보상. 기존 설비 뒤와 계산대 위만 써서 일꾼의 동선을 막지 않습니다.
export function buildEquipment(MAT, low = false) {
  const base = new Builder(), fryer = new Builder(), soda = new Builder(), pager = new Builder(), packer = new Builder();
  const basket = new Builder(), stream = new Builder(), box = new Builder(), press = new Builder();
  const rand = rng(317);
  const oil = MAT.gloss.clone(), carton = MAT.paper.clone(), potato = MAT.paint.clone();
  const simmer = { value: 0 }, seconds = { value: 0 };
  if (!low) {
    // 가볍고 거친 종이와 감자 표면. 작은 반복 무늬 한 장을 공유합니다.
    const noise = rng(126), bytes = new Uint8Array(128 * 128);
    for (let i = 0; i < bytes.length; i++) bytes[i] = 184 + 71 * noise();
    const grain = new THREE.DataTexture(bytes, 128, 128, THREE.RedFormat);
    grain.generateMipmaps = true;
    grain.needsUpdate = true;
    grain.minFilter = THREE.LinearMipmapLinearFilter;
    grain.magFilter = THREE.LinearFilter;
    for (const material of [carton, potato]) {
      material.bumpMap = grain;
      material.bumpScale = material === carton ? .045 : .085;
      material.onBeforeCompile = sh => {
        sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `
          #include <color_fragment>
          diffuseColor.rgb *= texture2D(bumpMap, vBumpMapUv).r;
        `);
      };
    }
    // 기름 표면의 잔물결과 튀기는 동안 올라오는 작은 기포.
    oil.onBeforeCompile = sh => {
      sh.uniforms.fryTime = seconds;
      sh.uniforms.fryHeat = simmer;
      sh.vertexShader = 'varying vec2 oilPos;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\noilPos = position.xz;');
      sh.fragmentShader = 'uniform float fryTime, fryHeat; varying vec2 oilPos;\n' +
        sh.fragmentShader.replace('#include <normal_fragment_maps>', `
          #include <normal_fragment_maps>
          vec2 pt = oilPos * 35.;
          float seed = fract(sin(dot(floor(pt), vec2(73.9, 59.2))) * 137.91);
          float phase = fract(fryTime * (.68 + seed * 1.53) + seed);
          vec2 d = fract(pt) - .5 + .15 * sin(vec2(5.9, 16.4) * seed + 1.);
          float r = length(d);
          float ring = 1. - smoothstep(.015, .094, abs(r - .29 * phase));
          float bubbles = ring * (1. - phase) * fryHeat * smoothstep(.08,.45,seed);
          vec2 wave = sin(pt + sin(pt.yx * 2.4 + fryTime)) * (.04 + fryHeat * .1);
          normal = normalize(normal + vec3(wave + d * bubbles, 0.));
          diffuseColor.rgb += vec3(1.,.67,.28) * bubbles;
        `);
    };
  }
  for (const [x, model] of [[-1.73, base], [-.97, fryer]]) {
    model.add('steel', boxAt(x - .38, x + .38, .06, .95, -6.4, -5.62, .04), '#c8d0d5');
    model.add('paint', boxAt(x - .38, x + .38, .56, .88, -5.64, -5.59), '#1f4945');
    model.add('steel', boxAt(x - .34, x + .34, .95, 1.02, -6.32, -5.7), '#e5e6de');
    model.add('oil', boxAt(x - .3, x + .3, 1.015, 1.065, -6.28, -5.74), '#99541d');
    // 기름받이 테두리, 바구니가 오르내리는 뒤쪽 레일과 구동부.
    for (const sign of [-1, 1]) {
      const rx = x + .19 * sign;
      model.add('steel', place(RB(.05, .085, .61), x + .32 * sign, 1.045, -6.01), '#e2dfd5');
      model.add('steel', place(RB(.64, .085, .04), x, 1.045, -6.01 + .29 * sign), '#e2dfd5');
      model.add('steel', place(cyl(.024, .024, .49, 10), rx, 1.28, -6.345), '#f5f9f8');
      model.add('paint', place(cyl(.045, .045, .04), x + .246 * sign, .717, -5.567, PI/2), '#273432');
      model.add('paint', place(RB(.013, .035, .009), x + .246 * sign, .734, -5.545, 0, 0, -.3 * sign), '#ffb940');
    }
    model.add('steel', boxAt(x - .254, x + .254, 1.5, 1.565, -6.404, -6.293), '#adbabe');
    model.add('paint', boxAt(x - .13, x + .13, .675, .765, -5.61, -5.58), '#122728');
    for (let i = 0; i < 8; i++) {
      model.add('emis', boxAt(x - .11 + i * .028, x - .09 + i * .028, .70, .74, -5.583, -5.573), i < 6 ? '#90ffd8' : '#ffbe46');
    }
    for (let k = 0; k < 4; k++) {
      model.add('paint', boxAt(x - .24, x + .24, .2 + .065 * k, .23 + .065 * k, -5.63, -5.61), '#42565d');
    }
  }
  // 철망과 감자를 함께 올려 기름을 빼고, 다음 조리를 시작할 때 다시 내립니다.
  for (const sign of [-1, 1]) {
    basket.add('steel', place(RB(.075, .066, .148), .19 * sign, .105, -.30), '#a7bac3');
    basket.add('steel', place(cyl(.011, .011, .57, 6), 0, -.02, sign * .254, 0, 0, PI / 2), '#cfd5d7');
    basket.add('steel', place(cyl(.011, .011, .53, 6), sign * .28, -.02, 0, PI / 2), '#cfd5d7');
    basket.add('steel', place(cyl(.012, .012, .57, 6), 0, .12, sign * .254, 0, 0, PI / 2), '#d4e0e1');
    basket.add('steel', place(cyl(.012, .012, .53, 6), sign * .28, .12, 0, PI / 2), '#d4e0e1');
    for (let i = -4; i <= 4; ++i) {
      basket.add('steel', place(cyl(.006, .006, .15, 5), i * .065, .05, sign * .25), '#c9d3d8');
      basket.add('steel', place(cyl(.006, .006, .15, 5), sign * .28, .05, i * .061), '#c9d3d8');
    }
  }
  for (let i = -4; i <= 4; ++i) basket.add('steel', place(cyl(.006, .006, .55, 5), i * .065, -.023, 0, PI / 2), '#d6dee8');
  basket.add('paint', boxAt(-.055, .055, .075, .15, .245, .64, .031), '#ce382b');
  for (let i = 0; i < 26; ++i) {
    const fry = RB(.052, .049, .22 + rand() * .045, .01, 1);
    basket.add('potato', place(fry, (i % 5 - 2) * .081, .012 + rand() * .082, (Math.floor(i / 5) - 2) * .053,
      rand() * .34, rand() * 2, rand() * .26), i % 2 ? '#eda32a' : '#ffd86d', { vary: .15, scale: .032 });
  }
  // 시럽 탱크 세 개와 금속 배관.
  for (const [i, color] of ['#ce3924', '#e9a225', '#148981'].entries()) {
    const x = 4.53 + i * .32;
    soda.add('steel', place(cyl(.15, .15, .47), x, 2.13, -6.12), '#d7dfe2');
    soda.add('paint', place(cyl(.154, .154, .32), x, 2.13, -6.12), color);
    soda.add('paint', place(cyl(.085, .085, .07), x, 2.39, -6.12), '#283439');
  }
  soda.add('emis', boxAt(4.4, 5.3, 1.91, 1.96, -5.94, -5.84), '#87ffdd');
  for (let k = 0; k < 4; ++k) {
    stream.add('gloss', place(cyl(.014, .022, .145, 8), 4.5 + .24 * k, -.072, -5.775), '#8b4821');
  }
  // 충전 독에 꽂힌 대기 호출기.
  pager.add('paint', boxAt(4.6, 5.08, 1, 1.09, -4.91, -4.43, .04), '#193333');
  for (let k = 0; k < 5; k++) {
    const y = 1.13 + k * .077;
    pager.add('paint', place(cyl(.22, .22, .06), 4.84, y, -4.67), '#1f3339');
    pager.add('emis', place(cyl(.215, .215, .017), 4.84, y + .038, -4.67), k < 4 ? '#ff473a' : '#78ffc2');
  }
  // 자동 포장기와 롤러 위의 테이크아웃 상자.
  packer.add('paint', boxAt(4.56, 5.45, 1, 1.11, -1.63, -.5), '#214743');
  for (let k = 0; k < 9; k++) packer.add('steel', place(cyl(.055, .055, .78), 5, 1.13, -1.54 + k * .12, 0, 0, PI / 2), '#c6cdda');
  for (const x of [4.62, 5.38]) packer.add('paint', boxAt(x - .06, x + .06, 1.11, 1.72, -1.53, -1.19), '#348d86');
  packer.add('paint', boxAt(4.56, 5.44, 1.6, 1.82, -1.57, -1.15, .045), '#348d86');
  packer.add('paint', boxAt(4.79, 5.21, 1.66, 1.72, -1.16, -1.14), '#193734');
  for (let i = 0; i < 9; ++i) {
    packer.add('emis', boxAt(4.82 + i * .041, 4.85 + i * .041, 1.674, 1.707, -1.145, -1.135), i < 7 ? '#84ffc6' : '#ffe19c');
  }
  for (const x of [4.67, 5.33]) {
    packer.add('paint', place(cyl(.028, .028, .013), x, 1.69, -1.145, PI / 2), '#193734');
    packer.add('emis', place(cyl(.014, .014, .014), x, 1.69, -1.138, PI / 2), x < 5 ? '#80ffc0' : '#ff7254');
  }
  press.add('steel', boxAt(4.7, 5.3, 1.565, 1.6, -1.567, -1.16, .012), '#d4dce3');
  for (const x of [4.83, 5.17]) press.add('steel', place(cyl(.037, .037, .15), x, 1.666, -1.33), '#d8e0e3');
  // 상자 뚜껑에서 앞으로 접히는 봉인 띠와 매장 마크.
  box.add('carton', boxAt(-.26, .26, 0, .21, -.22, .22, .018), '#cf3927');
  box.add('carton', boxAt(-.28, .28, .18, .28, -.23, .23, .021), '#ffcc63');
  box.add('carton', boxAt(-.044, .044, .28, .287, -.227, .237), '#fff3d8');
  box.add('carton', boxAt(-.044, .044, .083, .286, .228, .237), '#fff3d8');
  for (let i = 0; i < 12; ++i) {
    const x = -.24 + i * .04, y = i % 2 === 0 ? .026 : .066;
    box.add('carton', boxAt(x, x + .04, y, y + .04, .214, .222, 0, 1), '#ffb450');
  }
  box.add('carton', place(cyl(.104, .104, .008, 32), 0, .29, 0), '#fff1c8');
  box.add('carton', place(cyl(.095, .095, .006, 32), 0, .296, 0), '#144d45');
  for (const [w, z, depth, color] of [[.106, -.036, .031, '#ffce62'], [.127, 0, .017, '#fff9e1'], [.108, .032, .022, '#ffce62']]) {
    box.add('carton', place(RB(w, .01, depth, .004, 1), 0, .301, z), color);
  }
  const materials = { ...MAT, oil, carton, potato };
  const make = builder => builder.build(materials, { cast: false });
  const root = make(base), right = make(fryer), first = make(basket), second = first.clone();
  const tanks = make(soda), flow = make(stream), dock = make(pager), conveyor = make(packer), parcel = make(box), stamp = make(press);
  root.add(first, right, tanks, flow, dock, conveyor);
  right.add(second);
  conveyor.add(parcel, stamp);
  first.position.set(-1.73, 1.15, -6.01);
  second.position.set(-.97, 1.15, -6.01);
  second.scale.x = -1;
  flow.position.y = 1.27;
  const smooth = (x, a, b) => THREE.MathUtils.smoothstep(x, a, b);
  let packedAt = -10;
  return {
    root,
    sale(time) { packedAt = time; },
    reset() { packedAt = -10; },
    update(state, time) {
      right.visible = !state || !!state.equipment.fryer;
      tanks.visible = !state || !!state.equipment.soda;
      dock.visible = !state || !!state.equipment.pager;
      conveyor.visible = !state || !!state.equipment.packer;
      const fries = state?.kitchen.fries, drink = state?.kitchen.drink;
      const u = fries ? fries.remaining ? 1 - fries.remaining / fries.duration : 1 : time % 4 / 4;
      const depth = smooth(u, 0, .14) * (1 - smooth(u, .74, .94));
      simmer.value = depth;
      seconds.value = time;
      first.position.y = 1.31 - depth * .26;
      second.position.y = first.position.y;
      first.rotation.x = second.rotation.x = -.12 * (1 - depth);
      flow.visible = drink ? drink.remaining > 0 : time % 3 < 2;
      flow.scale.y = drink ? Math.min(1, drink.remaining * 8) : 1;
      const v = state ? (time - packedAt) / .8 : time % 1.4;
      parcel.visible = v >= 0 && v < 1;
      const seal = v >= 0 && v < .32 ? Math.sin(v * PI / .32) : 0;
      stamp.position.y = -.12 * seal;
      parcel.position.set(5, 1.19, -1.4 + smooth(v, .32, .92) * .69);
      parcel.scale.setScalar(1 - smooth(v, .92, 1));
      parcel.scale.y *= 1 - .12 * seal;
    }
  };
}

// ================================================================
// 방
// ================================================================
export function buildRoom(T, MAT) {
  const B = new Builder();
  const r = rng(101);
  // --- 바닥판(두꺼운 판, 앞쪽 자른 면이 보임) ---
  B.add('slab', boxAt(-11.3, 11.3, -0.5, 0.0, -6.8, 6.62, 0.06, 3), '#cdb08a', { vary: 0.05, scale: 1.5, grad: 0.25 });
  B.add('slabEdge', boxAt(-11.32, 11.32, -0.52, -0.02, 6.58, 6.66, 0.03, 2), '#9c7e5c', { vary: 0.06, scale: 0.6 });
  // 앞쪽 연석(0.15 m)
  B.add('paint', boxAt(-11.0, 11.0, 0, 0.15, 6.38, 6.52, 0.04, 3), '#e9dcc6', { vary: 0.04, scale: 0.8 });
  // --- 바닥 면 ---
  const fk = new THREE.PlaneGeometry(16.0, 13.0); fk.rotateX(-PI / 2); fk.translate(-3.0, 0.002, 0);
  worldUV(fk, 'y', T.kitchen.metersPerTile); B.add('floorK', fk);
  const fo = new THREE.PlaneGeometry(6.0, 13.0); fo.rotateX(-PI / 2); fo.translate(8.0, 0.002, 0);
  worldUV(fo, 'y', T.oak.meters); B.add('floorOak', fo);
  // 고무 매트(그릴 앞, 조립대 양 끝)
  for (const gx of [-8.6, -6.0, -3.4]) B.add('rubber', worldUV(boxAt(gx - 0.8, gx + 0.8, 0.002, 0.016, -5.36, -4.7, 0.01, 2), 'y', 0.6));
  for (const [mx, mz] of [[-7.45, -1.6], [-3.75, -1.6], [-7.45, 1.6], [-3.75, 1.6]]) B.add('rubber', worldUV(boxAt(mx - 0.32, mx + 0.32, 0.002, 0.014, mz - 0.5, mz + 0.5, 0.01, 2), 'y', 0.6));
  // 고무 매트 밝은 갈색 테두리(바닥에 난 구멍처럼 안 보이게)
  for (const gx of [-8.6, -6.0, -3.4]) B.add('paint', boxAt(gx - 0.86, gx + 0.86, 0.001, 0.01, -5.42, -4.64, 0.012, 2), '#b08a5e', { vary: 0.04 });
  for (const [mx, mz] of [[-7.45, -1.6], [-3.75, -1.6], [-7.45, 1.6], [-3.75, 1.6]]) B.add('paint', boxAt(mx - 0.38, mx + 0.38, 0.001, 0.009, mz - 0.56, mz + 0.56, 0.012, 2), '#b08a5e', { vary: 0.04 });
  // 바닥 배수구: 크롬 테를 두른 긴 홈 배수(가운데)와 그릴 앞 하나
  const drain = (x0, x1, z0, z1) => {
    B.add('chrome', boxAt(x0 - 0.04, x1 + 0.04, 0.002, 0.014, z0 - 0.04, z1 + 0.04, 0.012, 2), '#e3e6e9');
    B.add('dark', boxAt(x0, x1, 0.003, 0.015, z0, z1, 0.004, 1), '#3b3d40');
    const along = x1 - x0 > z1 - z0;
    const n = Math.round((along ? x1 - x0 : z1 - z0) / 0.06);
    for (let k = 0; k < n; k++) {
      const a = (along ? x0 : z0) + 0.02 + k * 0.06;
      B.add('steel', along ? boxAt(a, a + 0.03, 0.012, 0.017, z0 + 0.02, z1 - 0.02, 0.004, 1) : boxAt(x0 + 0.02, x1 - 0.02, 0.012, 0.017, a, a + 0.03, 0.004, 1), '#aeb4b9');
    }
  };
  drain(-1.6, 1.6, 4.3, 4.56);
  drain(-1.4, -1.0, -3.9, -3.5);
  // ----- 앞줄 발판 띠(리뷰 2: 하루 시작에 발판 둘만 넓은 맨 체크 바닥에 떠 있었음) -----
  // 띠 위·아래 어두운 고무 테두리 + 발판 자리마다 옅은 네모 테(아직 안 보이는 업그레이드 자리, 다 사면 기념 소품 받침 자리)
  for (const [z0, z1] of [[4.42, 4.56], [6.0, 6.14]]) B.add('paint', boxAt(-10.4, 3.4, 0.001, 0.004, z0, z1, 0.004, 1), '#6d5846', { vary: 0.03 });
  for (const P of PADS) {
    if (P.building) continue;
    const h = 0.8, w = 0.05;
    for (const [a0, a1, b0, b1] of [[-h, h, -h, -h + w], [-h, h, h - w, h], [-h, -h + w, -h + w, h - w], [h - w, h, -h + w, h - w]]) B.add('paint', boxAt(P.x + a0, P.x + a1, 0.001, 0.003, P.z + b0, P.z + b1, 0.002, 1), '#b9a07a');
  }
  // ----- 가운데 빈 바닥 꾸밈(리뷰 1). 모두 바닥에 붙은 납작한 것이라 길을 막지 않음 -----
  // 조립대 출구 → 카운터 고무 통로(밝은 테두리) + 노란 흐름 화살표
  B.add('paint', boxAt(-2.6, 2.2, 0.001, 0.009, -3.2, -2.25, 0.015, 2), '#b08a5e', { vary: 0.04 });
  B.add('rubber', worldUV(boxAt(-2.55, 2.15, 0.002, 0.012, -3.15, -2.3, 0.012, 2), 'y', 0.6));
  const chevron = (cx, cz, rot, col = '#F2B33D') => {
    const sh = new THREE.Shape();
    sh.moveTo(-0.16, -0.22); sh.lineTo(0.02, 0); sh.lineTo(-0.16, 0.22); sh.lineTo(-0.04, 0.22); sh.lineTo(0.14, 0); sh.lineTo(-0.04, -0.22); sh.closePath();
    const g = new THREE.ShapeGeometry(sh); g.rotateX(-PI / 2); g.rotateY(rot); g.translate(cx, 0.0135, cz);
    B.add('paint', g, col, { vary: 0.03 });
  };
  for (const cx of [-1.8, -0.7, 0.4, 1.5]) chevron(cx, -2.72, 0);
  // 그릴 앞 뜨거운 구역 노랑·검정 안전선(그릴 고리 앞, 끝은 둥글게 두지 않고 반듯하게)
  const tapeStrip = (x0, x1, z0, z1) => {
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0); g.rotateX(-PI / 2); g.translate((x0 + x1) / 2, 0.006, (z0 + z1) / 2);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - x0) / 0.32, (p.getZ(i) - z0) / (z1 - z0));
    B.add('tape', g);
  };
  tapeStrip(-10.4, -2.3, -3.48, -3.4);
  // 조립대 사이 통로 화살표(그릴 → 조립대 입구 쪽 흐름)
  for (const cz of [-3.0, 0.0]) chevron(-7.6, cz, -PI / 2, '#e9c46a');
  // 그릴 앞 닳은 타일(조금 어두운 판 몇 장)
  for (const [tx, tz] of [[-8.4, -4.3], [-8.1, -4.6], [-5.7, -4.4], [-3.1, -4.5], [-6.3, -4.7]]) B.add('paint', boxAt(tx - 0.14, tx + 0.14, 0.001, 0.0045, tz - 0.14, tz + 0.14, 0.004, 1), '#b99f7c', { vary: 0.08 });

  // --- 뒷벽 z=-6.5(두께 0.25) ---
  const wallZ0 = -6.75, wallZ1 = -6.5, H = 3.2;
  const holes = [
    { x0: -10.85, x1: -10.1, y0: 1.25, y1: 2.55, kind: 'win' }, // 왼쪽 끝 작은 창
    { x0: 1.1, x1: 2.1, y0: 0, y1: 2.15, kind: 'door' }, // 직원 문
    { x0: 7.7, x1: 10.5, y0: 1.15, y1: 2.75, kind: 'win' } // 손님 쪽 큰 창
  ];
  // 구멍을 피해 세로 띠로 자르기
  const xs = [-11.25, 11.25];
  for (const h of holes) xs.push(h.x0, h.x1);
  xs.sort((a, b) => a - b);
  for (let i = 0; i < xs.length - 1; i++) {
    const x0 = xs[i], x1 = xs[i + 1];
    if (x1 - x0 < 1e-3) continue;
    const hole = holes.find((h) => h.x0 <= x0 + 1e-6 && h.x1 >= x1 - 1e-6);
    const segs = hole ? [[0, hole.y0], [hole.y1, H]] : [[0, H]];
    for (const [y0, y1] of segs) if (y1 - y0 > 1e-3) B.add(x0 >= 2.1 ? 'brick' : 'plaster', worldUV(boxAt(x0, x1, y0, y1, wallZ0, wallZ1, 0.004, 1), 'z', 2.0), '#F4E9D8', { vary: 0.03, scale: 2 });
  }
  // 벽 윗면 마감 띠
  B.add('paint', boxAt(-11.3, 11.3, H, H + 0.05, wallZ0 - 0.03, wallZ1 + 0.03, 0.02, 2), '#fbf4e8');
  // 주방 타일 벽(뒷벽 x -10.9..4.2, 높이 2.2; 문 자리 빼고)
  const tileSeg = (x0, x1, y1) => { const g = new THREE.PlaneGeometry(x1 - x0, y1); g.translate((x0 + x1) / 2, y1 / 2, wallZ1 + 0.004); worldUV(g, 'z', 1); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / T.subway.w, uv.getY(i) / T.subway.h); B.add('tile', g); };
  tileSeg(-11.0, -10.85, 2.2); tileSeg(-10.1, 1.1, 2.2); tileSeg(2.1, 4.2, 2.2);
  { const g = new THREE.PlaneGeometry(0.75, 1.25); g.translate(-10.475, 0.625, wallZ1 + 0.004); B.add('tile', g); } // 작은 창 아래
  B.add('gloss', boxAt(-11.0, 4.2, 2.2, 2.34, wallZ1, wallZ1 + 0.025, 0.008, 1), '#2F6F6A', { vary: 0.05, scale: 0.3 }); // 타일 위 청록 띠
  B.add('gloss', boxAt(-11.0, 4.2, 2.34, 2.37, wallZ1, wallZ1 + 0.02, 0.006, 1), '#F2B33D');
  B.add('gloss', boxAt(-11.0, 4.2, 0.0, 0.14, wallZ1, wallZ1 + 0.02, 0.006, 1), '#2F6F6A'); // 걸레받이
  // 손님 쪽: 청록 징두리 판(1.0 아래) + 놋쇠 띠
  const wains = (x0, x1, z0, z1, axisX) => {
    B.add('paint', boxAt(x0, x1, 0, 1.0, z0, z1, 0.01, 2), '#2F6F6A', { vary: 0.04, scale: 0.6 });
    // 판넬 홈(세로 줄)
    const len = axisX ? z1 - z0 : x1 - x0;
    const n = Math.floor(len / 0.6);
    for (let k = 1; k < n; k++) {
      if (axisX) B.add('paint', boxAt(x0 - 0.012, x1 + 0.012, 0.12, 0.88, z0 + (k * len) / n - 0.012, z0 + (k * len) / n + 0.012, 0.006, 1), '#1F4D49');
      else B.add('paint', boxAt(x0 + (k * len) / n - 0.012, x0 + (k * len) / n + 0.012, 0.12, 0.88, z0 - 0.012, z1 + 0.012, 0.006, 1), '#1F4D49');
    }
    B.add('brass', axisX ? boxAt(x0 - 0.02, x1 + 0.02, 0.98, 1.04, z0, z1, 0.015, 2) : boxAt(x0, x1, 0.98, 1.04, z0 - 0.02, z1 + 0.02, 0.015, 2), '#c9a24f');
  };
  wains(5.45, 11.0, wallZ1, wallZ1 + 0.04, false);
  wains(10.96, 11.0, -6.5, 4.4, true);
  wains(10.96, 11.0, 6.0, 6.5, true);
  // --- 왼쪽 벽 x=-11(높이 1.1로 자름, 드라이브 스루 창틀 z -2.6..-0.4 는 2.4 까지) ---
  const lx0 = -11.25, lx1 = -11.0, cut = 1.1;
  B.add('plaster', worldUV(boxAt(lx0, lx1, 0, cut, -6.75, -2.6, 0.004, 1), 'x', 2), '#F4E9D8', { vary: 0.03 });
  B.add('plaster', worldUV(boxAt(lx0, lx1, 0, cut, -0.4, 6.62, 0.004, 1), 'x', 2), '#F4E9D8', { vary: 0.03 });
  B.add('plaster', worldUV(boxAt(lx0, lx1, 0, 0.95, -2.6, -0.4, 0.004, 1), 'x', 2), '#F4E9D8', { vary: 0.03 }); // 창 아래
  for (const [z0, z1] of [[-2.75, -2.6], [-0.4, -0.25]]) B.add('paint', boxAt(lx0 - 0.02, lx1 + 0.02, 0, 2.4, z0, z1, 0.02, 2), '#2F6F6A');
  B.add('paint', boxAt(lx0 - 0.02, lx1 + 0.02, 2.25, 2.45, -2.75, -0.25, 0.02, 2), '#2F6F6A');
  // 작은 차양(창 바깥): 기울어진 줄무늬 천(빨강·크림 7칸, 살짝 처짐) + 앞 드림(반달 물결) + 쇠 팔
  {
    // 둥근 차양: 창틀 위(x -11.27, y 2.50)에서 바깥 아래(x -12.06, y 2.22)로 굽은 4분의 1 타원 면, 줄 7칸
    const prof = (v) => { const a = v * PI / 2; return [-11.27 - 0.79 * Math.sin(a), 2.22 + 0.28 * Math.cos(a)]; };
    for (let k = 0; k < 7; k++) {
      const zc = -2.7 + k * 0.4, col = k % 2 ? '#f4e9d8' : '#D8432F';
      const st = new THREE.PlaneGeometry(0.4, 1, 2, 14);
      const sp = st.attributes.position;
      for (let i = 0; i < sp.count; i++) { const v = 0.5 - sp.getY(i), zz = sp.getX(i); const [px, py] = prof(v); sp.setXYZ(i, px, py - 0.012 * Math.sin(v * PI) * (1 - (2 * zz / 0.4) ** 2), zc + zz); }
      st.computeVertexNormals();
      B.add('awning', st, col, { vary: 0.05, scale: 0.2 });
      B.add('awning', boxAt(-12.075, -12.055, 2.09, 2.23, zc - 0.2, zc + 0.2, 0.004, 1), col);
      for (const dz of [-0.1, 0.1]) { const sc = new THREE.CircleGeometry(0.1, 12, PI, PI); sc.rotateY(-PI / 2); place(sc, -12.068, 2.09, zc + dz); B.add('awning', sc, col); }
    }
    // 양 옆 마구리(부채꼴)
    for (const z of [-2.9, -0.1]) {
      const sh = new THREE.Shape(); sh.moveTo(-11.27, 2.22);
      for (let k = 0; k <= 14; k++) { const [px, py] = prof(k / 14); sh.lineTo(px, py); }
      sh.closePath();
      const cap = new THREE.ShapeGeometry(sh); cap.translate(0, 0, z); B.add('awning', cap, '#D8432F');
    }
    B.add('dark', boxAt(-11.32, -11.22, 2.44, 2.52, -2.95, -0.05, 0.012, 1), '#3a3530'); // 창틀 위 고정 막대
  }
  for (const z of [-2.92, -0.08]) {
    B.add('dark', place(cyl(0.01, 0.01, 0.62, 8), -11.52, 2.08, z, 0, 0, 0.95), '#3a3530'); // 벽에서 받치는 팔
  }
  // 왼쪽 벽 안쪽 타일(주방)
  { const g = new THREE.PlaneGeometry(13.1, cut); g.rotateY(PI / 2); g.translate(lx1 + 0.004, cut / 2, -0.05); worldUV(g, 'x', 1); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / T.subway.w, uv.getY(i) / T.subway.h); B.add('tile', g); }
  // --- 오른쪽 벽 x=11(1.1 로 자름, 손님 문 z 4.4..6.0 틀은 2.4) ---
  const rx0 = 11.0, rx1 = 11.25;
  B.add('plaster', worldUV(boxAt(rx0, rx1, 0, cut, -6.75, 4.4, 0.004, 1), 'x', 2), '#F4E9D8', { vary: 0.03 });
  B.add('plaster', worldUV(boxAt(rx0, rx1, 0, cut, 6.0, 6.62, 0.004, 1), 'x', 2), '#F4E9D8', { vary: 0.03 });
  for (const [z0, z1] of [[4.25, 4.4], [6.0, 6.15]]) B.add('paint', boxAt(rx0 - 0.02, rx1 + 0.02, 0, 2.4, z0, z1, 0.02, 2), '#2F6F6A');
  B.add('paint', boxAt(rx0 - 0.02, rx1 + 0.02, 2.25, 2.45, 4.25, 6.15, 0.02, 2), '#2F6F6A');
  B.add('brass', boxAt(rx0 - 0.01, rx1 + 0.01, 0, 0.02, 4.4, 6.0, 0.005, 1), '#c9a24f'); // 문턱
  // 벽 자른 면 마감
  for (const [x0, x1, z0, z1] of [[lx0 - 0.02, lx1 + 0.02, -6.75, -2.75], [lx0 - 0.02, lx1 + 0.02, -0.25, 6.62], [rx0 - 0.02, rx1 + 0.02, -6.75, 4.25], [rx0 - 0.02, rx1 + 0.02, 6.15, 6.62]]) B.add('paint', boxAt(x0, x1, cut, cut + 0.04, z0, z1, 0.015, 2), '#fbf4e8');
  // --- 칸막이(x 4.85..5.15, z 2.8..6.5): 반벽 1.1 + 유리 1.8 ---
  B.add('paint', boxAt(4.85, 5.15, 0, 1.1, 2.8, 6.45, 0.02, 2), '#2F6F6A', { vary: 0.04 });
  B.add('wood', boxAt(4.82, 5.18, 1.08, 1.14, 2.78, 6.47, 0.015, 2), '#ffffff');
  for (const z of [2.85, 4.65, 6.4]) B.add('brass', boxAt(4.97, 5.03, 1.12, 1.8, z - 0.03, z + 0.03, 0.01, 1), '#c9a24f');
  B.add('brass', boxAt(4.96, 5.04, 1.78, 1.83, 2.82, 6.43, 0.01, 1), '#c9a24f');
  B.add('glass', boxAt(4.99, 5.01, 1.14, 1.78, 2.85, 6.4, 0.003, 1));
  // --- 계산대(x 4.55..5.45, z -5.6..2.8, 윗면 1.0) ---
  B.add('paint', boxAt(4.95, 5.4, 0.08, 0.95, -5.6, 2.78, 0.02, 2), '#2F6F6A', { vary: 0.035 });
  B.add('wood', worldUV(boxAt(4.52, 5.5, 0.94, 1.0, -5.62, 2.82, 0.015, 2), 'y', 1.0), '#ffffff');
  B.add('paint', boxAt(4.63, 5.37, 0, 0.08, -5.58, 2.76, 0.01, 1), '#1F4D49');
  // 손님 쪽 판넬(둥근 홈)
  for (let z = -5.4; z < 2.6; z += 0.9) {
    B.add('paint', boxAt(5.4, 5.43, 0.22, 0.82, z + 0.06, z + 0.8, 0.03, 3), '#367c76', { vary: 0.03 });
    B.add('paint', boxAt(5.425, 5.44, 0.27, 0.77, z + 0.11, z + 0.75, 0.02, 2), '#2a6560');
  }
  B.add('brass', place(cyl(0.025, 0.025, 8.3, 10), 5.56, 0.16, -1.4, PI / 2), '#c9a24f'); // 발 걸이
  for (let z = -5.2; z <= 2.6; z += 1.3) B.add('brass', boxAt(5.42, 5.56, 0.14, 0.18, z - 0.02, z + 0.02, 0.01, 1), '#c9a24f');
  // 주방 쪽: 열린 선반 두 칸(스테인리스 판 + 칸막이) + 어두운 안쪽, 선반 위 종이봉투·컵 통·냅킨·상자
  B.add('dark', boxAt(4.93, 4.96, 0.08, 0.94, -5.58, 2.76, 0.004, 1), '#3a332c');
  for (const sy of [0.08, 0.5]) {
    B.add('steel', boxAt(4.57, 4.95, sy, sy + 0.03, -5.58, 2.76, 0.008, 1), '#cfd4d8');
    B.add('steel', boxAt(4.555, 4.585, sy - 0.01, sy + 0.05, -5.58, 2.76, 0.008, 1), '#b9bfc4'); // 앞 턱
  }
  B.add('steel', boxAt(4.57, 4.95, 0.9, 0.94, -5.58, 2.76, 0.008, 1), '#c3c8cc');
  for (let z = -5.58; z <= 2.8; z += 1.396) B.add('steel', boxAt(4.56, 4.95, 0.08, 0.94, z - 0.015, z + 0.015, 0.006, 1), '#c9ced3');
  {
    const r = rng(404);
    for (const sy of [0.11, 0.53]) {
      let z = -5.45;
      while (z < 2.55) {
        const kind = Math.floor(r() * 4);
        if (kind === 0) { // 종이봉투 더미
          const w = 0.22; for (let k = 0; k < 3 + Math.floor(r() * 3); k++) B.add('paper', boxAt(4.62, 4.88, sy + k * 0.03, sy + k * 0.03 + 0.028, z, z + w, 0.006, 1), '#c9a273', { vary: 0.05 });
          z += w + 0.06;
        } else if (kind === 1) { // 컵 통(눕힌 원통 대신 세운 컵 탑)
          for (let j = 0; j < 2; j++) { const cz = z + 0.07 + j * 0.15; B.add('gloss', place(cyl(0.06, 0.05, 0.3, 14), 4.74, sy + 0.15, cz), '#f7f1e4'); B.add('gloss', place(cyl(0.061, 0.061, 0.05, 14), 4.74, sy + 0.24, cz), '#D8432F'); }
          z += 0.36;
        } else if (kind === 2) { // 냅킨 묶음
          for (let k = 0; k < 2; k++) B.add('paper', boxAt(4.64, 4.86, sy + k * 0.09, sy + k * 0.09 + 0.085, z, z + 0.16, 0.015, 2), '#fbf7ee', { vary: 0.03 });
          z += 0.22;
        } else { // 상자(빨간 띠 표)
          const h = 0.18 + r() * 0.12;
          B.add('paper', boxAt(4.63, 4.9, sy, sy + h, z, z + 0.3, 0.01, 1), '#e9dcc6', { vary: 0.04 });
          B.add('paint', boxAt(4.625, 4.63, sy + h * 0.45, sy + h * 0.65, z + 0.02, z + 0.28, 0.002, 1), k2(r));
          z += 0.36;
        }
        z += 0.04 + r() * 0.12;
        if (Math.abs(((z + 5.58) % 1.396)) < 0.05) z += 0.05;
      }
    }
  }
  // 냅킨 통·빨대 통
  for (const z of [-4.75, -0.6, 2.35]) {
    B.add('chrome', boxAt(5.2, 5.38, 1.0, 1.15, z - 0.09, z + 0.09, 0.02, 2), '#dfe3e6');
    B.add('paper', boxAt(5.22, 5.36, 1.15, 1.17, z - 0.07, z + 0.07, 0.005, 1), '#ffffff');
    B.add('gloss', place(cyl(0.045, 0.04, 0.16, 12), 5.28, 1.08, z + 0.2), '#e6eef0');
    for (let k = 0; k < 6; k++) B.add('gloss', place(cyl(0.006, 0.006, 0.22, 5), 5.28 + Math.cos(k) * 0.02, 1.16 + 0.02 * (k % 2), z + 0.2 + Math.sin(k) * 0.02, 0.1 * Math.cos(k * 2), 0, 0.1 * Math.sin(k * 2)), k % 2 ? '#D8432F' : '#ffffff');
  }
  // --- 뒤 수납장 + 음료 기계(x 4.2..5.45, z -6.5..-5.6) ---
  B.add('paint', boxAt(4.2, 5.45, 0, 0.95, -6.5, -5.6, 0.02, 2), '#1F4D49');
  B.add('steel', boxAt(4.18, 5.47, 0.95, 1.0, -6.5, -5.58, 0.01, 1), '#d5d9dc');
  B.add('steel', boxAt(4.35, 5.35, 1.0, 1.85, -6.45, -5.85, 0.05, 3), '#c9ced3');
  B.add('paint', boxAt(4.38, 5.32, 1.5, 1.82, -5.86, -5.84, 0.01, 1), '#D8432F');
  B.add('emis', boxAt(4.45, 5.25, 1.58, 1.74, -5.845, -5.835, 0.005, 1), '#ffe9b8');
  for (let k = 0; k < 4; k++) {
    B.add('chrome', place(cyl(0.025, 0.02, 0.1, 10), 4.5 + k * 0.24, 1.32, -5.8), '#e8ebee');
    B.add('gloss', place(cyl(0.05, 0.04, 0.15, 14), 4.5 + k * 0.24, 1.08, -5.75), ['#f4e9d8', '#D8432F', '#f4e9d8', '#F2B33D'][k]);
  }
  for (let k = 0; k < 5; k++) B.add('gloss', place(cyl(0.05, 0.04, 0.15, 14), 4.4 + k * 0.03, 1.08 + k * 0.1, -6.25), '#ffffff'); // 컵 탑
  B.add('paint', boxAt(4.32, 5.38, 1.85, 1.93, -6.48, -5.82, 0.035, 3), '#2F6F6A'); // 윗 덮개
  B.add('paint', boxAt(4.31, 5.39, 1.85, 1.865, -5.84, -5.815, 0.006, 1), '#F2B33D'); // 겨자 줄
  for (let k = 0; k < 10; k++) B.add('paint', boxAt(4.5 + k * 0.085, 4.515 + k * 0.085, 1.93, 1.933, -6.36, -6.1, 0.002, 1), '#1F4D49'); // 윗면 통풍 살
  { // 앞 광고판: 청록 물결 띠 + 거품 동그라미
    const wv = new THREE.PlaneGeometry(0.8, 0.06, 16, 1); const wp = wv.attributes.position; for (let i = 0; i < wp.count; i++) wp.setY(i, wp.getY(i) + 0.012 * Math.sin(wp.getX(i) * 18));
    place(wv, 4.85, 1.6, -5.834); B.add('paint', wv, '#2F6F6A');
    const r = rng(55); for (let k = 0; k < 9; k++) B.add('paint', place(new THREE.CircleGeometry(0.012 + r() * 0.018, 12), 4.5 + r() * 0.7, 1.66 + r() * 0.06, -5.833), '#ffffff');
  }
  B.add('steel', boxAt(4.38, 5.32, 1.0, 1.035, -5.86, -5.64, 0.012, 2), '#bfc5ca'); // 물받이
  for (let k = 0; k < 9; k++) B.add('dark', boxAt(4.42 + k * 0.1, 4.47 + k * 0.1, 1.035, 1.037, -5.83, -5.67, 0.002, 1), '#4a5156');
  for (let k = 0; k < 4; k++) {
    const nx = 4.5 + k * 0.24;
    B.add('chrome', place(RB(0.05, 0.1, 0.02, 0.008, 1), nx, 1.23, -5.77, -0.35), '#e8ebee'); // 누름 손잡이
    B.add('paint', place(new THREE.CircleGeometry(0.045, 18), nx, 1.43, -5.843), ['#D8432F', '#F2B33D', '#6b3a26', '#7DBA3C'][k]); // 맛 표
    B.add('chrome', place(new THREE.RingGeometry(0.045, 0.054, 18), nx, 1.43, -5.842), '#e8ebee');
  }
  // --- 계산대 위 들보 + 펜던트 3개 ---
  B.add('paint', boxAt(4.9, 5.1, 3.22, 3.36, -6.5, 2.8, 0.03, 2), '#1F4D49');
  for (const z of [-4.6, -1.0, 2.2]) {
    B.add('dark', place(cyl(0.006, 0.006, 0.5, 4), 5.0, 2.98, z), '#222');
    const shade = lathe([[0.195, -0.01], [0.2, 0], [0.17, 0.05], [0.08, 0.22], [0.05, 0.3], [0.02, 0.32]], 24);
    shade.translate(5.0, 2.42, z);
    B.add('paint', shade, '#2F6F6A');
    const inner = lathe([[0.03, 0.29], [0.07, 0.21], [0.16, 0.05], [0.19, -0.005]], 24);
    inner.translate(5.0, 2.42, z);
    B.add('paint', inner, '#f4e9d8');
    B.add('emis', place(new THREE.SphereGeometry(0.06, 12, 8), 5.0, 2.47, z), '#fff1c8');
  }
  // --- 창(손님 쪽 큰 창 · 왼쪽 작은 창): 창틀·유리·하늘 카드 ---
  for (const h of holes.filter((q) => q.kind === 'win')) {
    const fx0 = h.x0, fx1 = h.x1, fy0 = h.y0, fy1 = h.y1;
    B.add('paint', boxAt(fx0 - 0.06, fx1 + 0.06, fy0 - 0.08, fy0, -6.78, -6.42, 0.02, 2), '#fbf4e8'); // 창턱
    for (const [a, b2] of [[fx0 - 0.05, fx0 + 0.02], [fx1 - 0.02, fx1 + 0.05]]) B.add('paint', boxAt(a, b2, fy0, fy1, -6.74, -6.48, 0.012, 2), '#2F6F6A');
    B.add('paint', boxAt(fx0 - 0.05, fx1 + 0.05, fy1 - 0.02, fy1 + 0.05, -6.74, -6.48, 0.012, 2), '#2F6F6A');
    const n = Math.max(1, Math.round((fx1 - fx0) / 0.75));
    for (let k = 1; k < n; k++) { const xm = fx0 + ((fx1 - fx0) * k) / n; B.add('paint', boxAt(xm - 0.025, xm + 0.025, fy0, fy1, -6.66, -6.58, 0.01, 2), '#2F6F6A'); }
    const ym = fy0 + (fy1 - fy0) * 0.62;
    B.add('paint', boxAt(fx0, fx1, ym - 0.025, ym + 0.025, -6.66, -6.58, 0.01, 2), '#2F6F6A');
    B.add('glass', boxAt(fx0, fx1, fy0, fy1, -6.63, -6.61, 0.002, 1));
    const sky = new THREE.PlaneGeometry(fx1 - fx0 + 0.4, fy1 - fy0 + 0.4);
    sky.translate((fx0 + fx1) / 2, (fy0 + fy1) / 2, -6.95);
    B.add('sky', sky);
  }
  // --- 직원 문: 두꺼운 문틀(안쪽 깊이) + 문짝 판넬 + 둥근 창(크롬 테) + 미는 판 + 발판 보호판 + 경첩 ---
  B.add('paint', boxAt(0.98, 1.1, 0, 2.27, -6.56, -6.38, 0.02, 2), '#1F4D49'); // 왼쪽 문틀
  B.add('paint', boxAt(2.1, 2.22, 0, 2.27, -6.56, -6.38, 0.02, 2), '#1F4D49'); // 오른쪽 문틀
  B.add('paint', boxAt(0.98, 2.22, 2.15, 2.27, -6.56, -6.38, 0.02, 2), '#1F4D49'); // 위 문틀
  B.add('paint', boxAt(1.1, 2.1, 0.02, 2.15, -6.62, -6.52, 0.02, 2), '#2F6F6A', { vary: 0.04 });
  for (const [y0, y1] of [[0.35, 0.95], [1.15, 1.35]]) B.add('paint', boxAt(1.22, 1.98, y0, y1, -6.525, -6.51, 0.02, 2), '#28625d'); // 판넬 홈
  B.add('glass', place(new THREE.CircleGeometry(0.2, 28), 1.6, 1.72, -6.505));
  B.add('dark', place(new THREE.CircleGeometry(0.2, 28), 1.6, 1.72, -6.515), '#22313a');
  B.add('chrome', place(new THREE.TorusGeometry(0.205, 0.025, 8, 28), 1.6, 1.72, -6.51), '#e3e6e9'); // 둥근 창 테
  B.add('steel', boxAt(1.86, 2.0, 0.95, 1.3, -6.52, -6.5, 0.01, 1), '#d0d5d9'); // 미는 판
  B.add('steel', boxAt(1.14, 2.06, 0.02, 0.3, -6.52, -6.505, 0.005, 1), '#c9ced3'); // 발판 보호판
  for (const hy of [0.4, 1.1, 1.8]) B.add('brass', boxAt(1.1, 1.14, hy, hy + 0.12, -6.53, -6.5, 0.006, 1), '#c9a24f'); // 경첩
  // 문 위 벽시계(둥근 테·눈금·바늘)
  {
    const cx = 1.6, cy = 2.68, zf = -6.45;
    B.add('paint', place(roundCyl(0.24, 0.06, 0.012, 32), cx, cy, zf, PI / 2), '#2F6F6A');
    B.add('paint', place(new THREE.CircleGeometry(0.2, 32), cx, cy, zf + 0.062), '#fbf4e8');
    for (let k = 0; k < 12; k++) { const a = (k / 12) * PI * 2; B.add('dark', place(new THREE.PlaneGeometry(0.014, k % 3 ? 0.03 : 0.05), cx + Math.sin(a) * 0.17, cy + Math.cos(a) * 0.17, zf + 0.064, 0, 0, -a), '#2b2622'); }
    B.add('dark', place(new THREE.PlaneGeometry(0.018, 0.11), cx + 0.03, cy + 0.045, zf + 0.066, 0, 0, -0.6), '#2b2622');
    B.add('dark', place(new THREE.PlaneGeometry(0.012, 0.15), cx - 0.05, cy + 0.06, zf + 0.067, 0, 0, 0.75), '#2b2622');
    B.add('glow', place(new THREE.CircleGeometry(0.018, 12), cx, cy, zf + 0.068), '#D8432F');
  }
  // 주문표 줄(간판 아래 스테인리스 막대 + 걸린 종이 주문표)
  {
    B.add('steel', boxAt(-1.95, 0.45, 2.36, 2.4, -6.5, -6.44, 0.01, 1), '#d0d5d9');
    const r2 = rng(5);
    for (let k = 0; k < 7; k++) {
      const x = -1.8 + k * 0.33 + (r2() - 0.5) * 0.06, h = 0.16 + r2() * 0.06;
      B.add('paper', boxAt(x, x + 0.13, 2.38 - h, 2.38, -6.44, -6.436, 0.002, 1), k % 3 === 1 ? '#fff1c7' : '#fbf8f1');
      for (let j = 0; j < 3; j++) B.add('dark', boxAt(x + 0.02, x + 0.11 - j * 0.02, 2.33 - j * 0.035, 2.34 - j * 0.035, -6.435, -6.433, 0.001, 1), '#8a8178');
    }
  }
  // 직원 게시판(코르크판에 꽂힌 종이·사진) — 선반 아래
  {
    B.add('woodDark', boxAt(-1.62, -0.62, 0.92, 1.42, -6.5, -6.46, 0.015, 2), '#7a5530');
    B.add('paper', boxAt(-1.58, -0.66, 0.96, 1.38, -6.46, -6.455, 0.004, 1), '#c9a173', { vary: 0.1, scale: 0.05 });
    const r3 = rng(9);
    for (let k = 0; k < 6; k++) {
      const x = -1.52 + (k % 3) * 0.29 + r3() * 0.03, y = 0.99 + Math.floor(k / 3) * 0.2 + r3() * 0.03;
      B.add('paper', place(new THREE.PlaneGeometry(0.2, 0.15), x + 0.1, y + 0.08, -6.452, 0, 0, (r3() - 0.5) * 0.2), ['#fbf8f1', '#fff1c7', '#cfe9e6'][k % 3]);
      B.add('gloss', place(new THREE.SphereGeometry(0.012, 6, 4), x + 0.1, y + 0.14, -6.448), ['#D8432F', '#2F6F6A', '#F2B33D'][k % 3]);
    }
  }
  // 바닥 철망 선반(상자·통) — 게시판 오른쪽, 벽에 붙음(일꾼 길 밖 z < -6.05)
  {
    const x0 = -0.45, x1 = 0.85, z0 = -6.48, z1 = -6.08;
    for (const px of [x0, x1]) for (const pz of [z0, z1]) B.add('chrome', place(cyl(0.014, 0.014, 0.95, 8), px, 0.475, pz), '#dfe3e6');
    for (const y of [0.12, 0.5, 0.9]) {
      B.add('chrome', boxAt(x0, x1, y - 0.012, y, z0, z1, 0.006, 1), '#cfd4d8');
      for (let k = 0; k < 9; k++) B.add('chrome', boxAt(x0, x1, y, y + 0.006, z0 + k * 0.05, z0 + k * 0.05 + 0.008, 0.002, 1), '#bfc5ca');
    }
    const r4 = rng(13);
    for (let k = 0; k < 4; k++) B.add('paper', boxAt(x0 + 0.05 + k * 0.32, x0 + 0.33 + k * 0.32, 0.12, 0.34 + r4() * 0.08, z0 + 0.04, z1 - 0.05, 0.015, 2), '#d9b98a', { vary: 0.08 });
    for (let k = 0; k < 5; k++) B.add('gloss', place(cyl(0.07, 0.07, 0.24, 14), x0 + 0.14 + k * 0.25, 0.62, (z0 + z1) / 2), ['#f4e9d8', '#D8432F', '#f4e9d8', '#F2B33D', '#f4e9d8'][k]);
  }
  // --- 간판 판(teal) ---
  B.add('paint', boxAt(-2.15, 0.55, 2.55, 3.28, -6.5, -6.42, 0.04, 3), '#1F4D49');
  B.add('brass', boxAt(-2.2, 0.6, 2.5, 2.56, -6.5, -6.4, 0.015, 2), '#c9a24f');
  // --- 벽 선반(후드 오른쪽): 상자·컵·병 ---
  B.add('wood', boxAt(-1.7, 0.7, 1.6, 1.65, -6.5, -6.22, 0.01, 2), '#ffffff');
  for (const bx of [-1.6, 0.6]) B.add('dark', boxAt(bx - 0.02, bx + 0.02, 1.4, 1.6, -6.5, -6.3, 0.005, 1), '#3a3530');
  for (let k = 0; k < 6; k++) {
    const x = -1.55 + k * 0.38;
    if (k % 3 === 0) B.add('paper', boxAt(x, x + 0.28, 1.65, 1.65 + 0.22, -6.45, -6.27, 0.015, 2), '#d9b98a', { vary: 0.08 });
    else if (k % 3 === 1) { for (let j = 0; j < 3; j++) B.add('gloss', place(cyl(0.05, 0.05, 0.18, 12), x + 0.06 + j * 0.09, 1.74, -6.36), ['#D8432F', '#F2B33D', '#f4e9d8'][j]); }
    else B.add('gloss', place(lathe([[0, 0], [0.07, 0], [0.08, 0.02], [0.08, 0.18], [0.05, 0.22], [0, 0.22]], 14), x + 0.12, 1.65, -6.36), '#7DBA3C');
  }
  // --- 두 문 냉장고(직원 문 오른쪽, 일꾼 길 밖): 둥근 스테인리스 몸통, 세로 손잡이, 온도 창, 아래 통풍 판 ---
  {
    const fx0 = 2.45, fx1 = 3.95, fz0 = -6.47, fz1 = -5.78;
    B.add('steel', boxAt(fx0, fx1, 0.12, 2.05, fz0, fz1, 0.05, 3), '#cdd2d6', { vary: 0.03, scale: 0.9 });
    B.add('dark', boxAt(fx0 + 0.04, fx1 - 0.04, 0.0, 0.12, fz0 + 0.04, fz1 - 0.06, 0.01, 1), '#3a3f43');
    for (let k = 0; k < 12; k++) B.add('steel', boxAt(fx0 + 0.1 + k * 0.11, fx0 + 0.16 + k * 0.11, 0.03, 0.1, fz1 - 0.065, fz1 - 0.055, 0.002, 1), '#8d9499');
    const xm = (fx0 + fx1) / 2;
    for (const [dx0, dx1, hx] of [[fx0 + 0.03, xm - 0.01, xm - 0.09], [xm + 0.01, fx1 - 0.03, xm + 0.09]]) {
      B.add('steel', boxAt(dx0, dx1, 0.2, 1.72, fz1 - 0.01, fz1 + 0.02, 0.03, 3), '#d8dce0', { vary: 0.03, scale: 0.6 });
      B.add('chrome', place(cyl(0.016, 0.016, 0.62, 10), hx, 1.1, fz1 + 0.07), '#eef0f2');
      for (const hy of [0.82, 1.38]) B.add('chrome', boxAt(hx - 0.012, hx + 0.012, hy - 0.015, hy + 0.015, fz1 + 0.015, fz1 + 0.07, 0.006, 1), '#e3e6e9');
    }
    B.add('paint', boxAt(fx0 + 0.03, fx1 - 0.03, 1.76, 2.0, fz1 - 0.005, fz1 + 0.015, 0.02, 2), '#2F6F6A');
    B.add('emis', boxAt(xm - 0.12, xm + 0.12, 1.83, 1.93, fz1 + 0.015, fz1 + 0.02, 0.006, 1), '#9fe8c0');
    B.add('paint', boxAt(fx0 + 0.03, fx1 - 0.03, 1.995, 2.005, fz1 + 0.012, fz1 + 0.02, 0.002, 1), '#F2B33D');
  }
  // --- 메뉴판(손님 쪽 뒷벽) ---
  { const g = boxAt(5.7, 7.45, 1.62, 2.78, -6.5, -6.44, 0.02, 2); B.add('paint', g, '#1F4D49'); const m = new THREE.PlaneGeometry(1.65, 1.06); m.translate(6.575, 2.2, -6.437); B.add('menu', m); }
  // --- 문 위 아이콘 판은 scene 이 따로(열림/닫힘 바뀜) ---
  // --- 카페 탁자 둘 + 의자 넷 ---
  const table = (cx, cz) => {
    B.add('marble', place(roundCyl(0.42, 0.04, 0.012, 32), cx, 0.74, cz));
    B.add('dark', place(lathe([[0, 0], [0.26, 0], [0.27, 0.015], [0.2, 0.03], [0.05, 0.06], [0.035, 0.1], [0.035, 0.66], [0.07, 0.7], [0.12, 0.74], [0, 0.74]], 20), cx, 0, cz), '#2b2826');
  };
  table(6.9, 3.6); table(6.9, 5.6);
  const chair = (cx, cz, face) => {
    const seat = roundCyl(0.21, 0.04, 0.012, 20); place(seat, cx, 0.44, cz);
    B.add('wood', seat, '#a8743c');
    const legs = [[0.13, 0.13], [-0.13, 0.13], [0.13, -0.13], [-0.13, -0.13]];
    for (const [lx, lz] of legs) {
      const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(cx + lx * 1.25, 0, cz + lz * 1.25), new THREE.Vector3(cx + lx * 1.05, 0.22, cz + lz * 1.05), new THREE.Vector3(cx + lx, 0.44, cz + lz)]);
      B.add('woodDark', new THREE.TubeGeometry(curve, 5, 0.018, 5), '#6b4523');
    }
    // 구부린 나무 등받이(고리)
    const bx = -Math.sin(face) * 0.2, bz = -Math.cos(face) * 0.2;
    const pts = [];
    for (let k = 0; k <= 12; k++) { const a = (k / 12) * PI; const s = Math.cos(a) * 0.17; pts.push(new THREE.Vector3(cx + bx + Math.cos(face) * s, 0.46 + Math.sin(a) * 0.4, cz + bz - Math.sin(face) * s)); }
    B.add('woodDark', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 14, 0.018, 5), '#6b4523');
    B.add('woodDark', new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(cx + bx + (p.x - cx - bx) * 0.6, 0.46 + (p.y - 0.46) * 0.75, cz + bz + (p.z - cz - bz) * 0.6))), 16, 0.012, 5), '#6b4523');
    // 의자 아래 고리
    const ring = new THREE.TorusGeometry(0.16, 0.01, 5, 20); ring.rotateX(PI / 2); ring.translate(cx, 0.18, cz);
    B.add('woodDark', ring, '#6b4523');
  };
  chair(6.2, 3.6, PI / 2); chair(7.6, 3.6, -PI / 2); chair(6.2, 5.6, PI / 2); chair(7.6, 5.6, -PI / 2);
  // 탁자 위 소품(케첩·머스터드 병, 냅킨 통)
  for (const cz of [3.6, 5.6]) {
    B.add('gloss', place(lathe([[0, 0], [0.035, 0], [0.04, 0.03], [0.04, 0.12], [0.02, 0.16], [0.008, 0.19], [0, 0.19]], 12), 6.82, 0.78, cz - 0.08), '#D8432F');
    B.add('gloss', place(lathe([[0, 0], [0.035, 0], [0.04, 0.03], [0.04, 0.12], [0.02, 0.16], [0.008, 0.19], [0, 0.19]], 12), 6.92, 0.78, cz - 0.12), '#F2B33D');
    B.add('chrome', boxAt(6.96, 7.08, 0.78, 0.9, cz + 0.02, cz + 0.12, 0.015, 2), '#dfe3e6');
  }
  // 화분 셋(놓는 자리는 손님 길 밖)
  const plant = (px, pz, s = 1, seed = 1) => {
    B.add('pot', place(lathe([[0, 0], [0.16, 0], [0.19, 0.04], [0.22, 0.38], [0.24, 0.4], [0.23, 0.42], [0, 0.42]], 20), px, 0, pz, 0, 0, 0, s), '#c96f4a', { vary: 0.08 });
    B.add('soil', place(cyl(0.2, 0.2, 0.02, 16), px, 0.39 * s, pz), '#4a3424');
    const rr = rng(seed);
    for (let k = 0; k < 18; k++) {
      const a = rr() * PI * 2, tilt = 0.4 + rr() * 0.7, len = (0.35 + rr() * 0.35) * s;
      const leaf = new THREE.PlaneGeometry(0.12 * s, len, 1, 3);
      const p = leaf.attributes.position;
      for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setZ(i, ((y / len + 0.5) ** 2) * 0.12 * s); p.setX(i, p.getX(i) * (1 - Math.abs(y / len) * 0.9)); }
      leaf.translate(0, len / 2, 0);
      place(leaf, px, 0.4 * s, pz, tilt * Math.cos(a), a, tilt * Math.sin(a));
      B.add('leaf', leaf, rr() < 0.5 ? '#4f8a3a' : '#6aa24a', { vary: 0.12, scale: 0.1 });
    }
  };
  plant(10.55, -6.05, 1.1, 3); plant(5.85, 6.1, 1, 7); plant(10.5, 3.6, 0.9, 11); plant(-10.6, 6.0, 1, 13);
  // --- 줄 기둥(놋쇠) + 청록 띠(살짝 처짐) ---
  for (const reg of ['R1', 'R2']) {
    const zq = QUEUE_Z[reg];
    for (const zr of [zq - 0.55, zq + 0.55]) {
      for (const px of [6.5, 8.1, 9.7]) {
        B.add('brass', place(lathe([[0, 0], [0.16, 0], [0.165, 0.012], [0.15, 0.03], [0.06, 0.05], [0.025, 0.07], [0.022, 0.88], [0.035, 0.9], [0.04, 0.95], [0.03, 0.98], [0, 0.99]], 18), px, 0, zr), '#c9a24f');
        B.add('dark', place(cyl(0.035, 0.035, 0.06, 12), px, 0.86, zr), '#2b2826');
      }
      for (const [a, b2] of [[6.5, 8.1], [8.1, 9.7]]) {
        const pts = [];
        for (let k = 0; k <= 10; k++) { const tt = k / 10; pts.push(new THREE.Vector3(a + (b2 - a) * tt, 0.86 - Math.sin(tt * PI) * 0.06, zr)); }
        const belt = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.022, 4);
        belt.scale(1, 1.8, 0.35); belt.translate(0, -0.86 * 0.8 + 0, zr * 0.65);
        B.add('paint', belt, '#2F6F6A');
      }
    }
  }
  // --- 후드(x -9.9..-2.1, z -6.5..-5.2, y 2.2..3.2): 벽에 붙은 윗상자 + 기울어진 앞판 + 앞 테두리, 얕은 이음 줄과 리벳 ---
  {
    const x0 = -9.9, x1 = -2.1, W = x1 - x0, xc = (x0 + x1) / 2;
    B.add('steel', boxAt(x0, x1, 2.78, 3.2, -6.5, -5.62, 0.03, 3), '#a7aeb4', { vary: 0.035, scale: 1.4 });
    // 윗면 판 넷(리뷰 2: 화면에서 가장 큰 물건이 밝은 회색 한 판이었음): 벽 쪽이 어둡고 앞쪽이 밝은 띠 셋으로 결 + 판마다 조금 다른 톤
    for (let k = 0; k < 4; k++) {
      const p0 = x0 + (W * k) / 4 + 0.03, p1 = x0 + (W * (k + 1)) / 4 - 0.03;
      const tone = ['#b9bfc5', '#aeb5bb', '#b5bbc1', '#a9b0b6'][k];
      B.add('steel', boxAt(p0, p1, 3.2, 3.206, -6.46, -6.2, 0.002, 1), '#8f979e', { vary: 0.03, scale: 2 });
      B.add('steel', boxAt(p0, p1, 3.2, 3.206, -6.2, -5.92, 0.002, 1), tone, { vary: 0.03, scale: 2 });
      B.add('steel', boxAt(p0, p1, 3.2, 3.206, -5.92, -5.66, 0.002, 1), '#cdd2d6', { vary: 0.03, scale: 2 });
    }
    const slope = RB(W, 0.56, 0.04, 0.015, 2);
    place(slope, xc, 2.55, -5.43, -0.62);
    B.add('steel', slope, '#c6cbd0', { vary: 0.035, scale: 1.4 });
    B.add('steel', boxAt(x0, x1, 2.2, 2.33, -5.3, -5.2, 0.03, 3), '#bfc5ca');
    B.add('dark', boxAt(x0 + 0.02, x1 - 0.02, 2.19, 2.2, -6.45, -5.22, 0.004, 1), '#24272a'); // 아래 거름망 어둠
    for (let k = 0; k < 26; k++) B.add('steel', boxAt(x0 + 0.08 + k * 0.3, x0 + 0.08 + k * 0.3 + 0.24, 2.18, 2.19, -6.4, -5.3, 0.003, 1), '#5e646a'); // 거름망 살(어둡게)
    for (const lx of [-8.6, -6.0, -3.4]) B.add('emis', boxAt(lx - 0.22, lx + 0.22, 2.17, 2.18, -5.5, -5.38, 0.004, 1), '#ffcf8a'); // 따뜻한 작은 등(그릴마다)
    for (let k = 1; k < 4; k++) {
      const xm = x0 + (W * k) / 4;
      const seam = RB(0.012, 0.56, 0.046, 0.004, 1); place(seam, xm, 2.55, -5.43, -0.62); B.add('steel', seam, '#a3aaaf');
      B.add('steel', boxAt(xm - 0.006, xm + 0.006, 2.78, 3.2, -5.63, -5.61, 0.002, 1), '#a3aaaf');
    }
    for (const sx of [x0, x1]) B.add('steel', boxAt(sx - 0.02, sx + 0.02, 2.2, 3.2, -6.5, -5.2, 0.01, 1), '#b8bec3');
    for (let k = 0; k <= 30; k++) B.add('chrome', place(new THREE.SphereGeometry(0.012, 6, 4), x0 + 0.08 + (k * (W - 0.16)) / 30, 2.265, -5.195), '#e3e6e9');
    B.add('paint', boxAt(x0, x1, 2.235, 2.3, -5.196, -5.186, 0.004, 1), '#2F6F6A'); // 앞 테두리 청록 띠
    // 윗면: 이음 띠·리벳 줄, 배기 덕트 둘(플랜지·둥근 모서리, 자른 면은 어두운 속 + 밝은 테), 덕트 사이 점검 뚜껑
    for (let k = 1; k < 4; k++) { const xm = x0 + (W * k) / 4; B.add('steel', boxAt(xm - 0.018, xm + 0.018, 3.2, 3.215, -6.48, -5.64, 0.006, 1), '#b3b9be'); }
    for (const zr of [-6.42, -5.7]) for (let k = 0; k <= 24; k++) B.add('chrome', place(new THREE.SphereGeometry(0.011, 6, 4), x0 + 0.1 + (k * (W - 0.2)) / 24, 3.204, zr), '#e3e6e9');
    for (const dx of [xc - 2.0, xc + 2.0]) {
      const zc = -6.08;
      B.add('steel', place(lathe([[0, 0], [0.42, 0], [0.43, 0.012], [0.43, 0.03], [0.33, 0.045], [0, 0.045]], 28), dx, 3.2, zc), '#bfc5ca'); // 플랜지
      B.add('steel', place(lathe([[0.3, 0], [0.3, 0.4]], 28), dx, 3.22, zc), '#d3d7db', { vary: 0.03, scale: 0.5 }); // 둥근 덕트
      B.add('steel', place(new THREE.TorusGeometry(0.302, 0.012, 6, 28), dx, 3.42, zc, PI / 2), '#a9b0b5'); // 이음 띠
      B.add('dark', place(new THREE.CircleGeometry(0.29, 28), dx, 3.615, zc, -PI / 2), '#3a3f44'); // 자른 면 속
      B.add('paint', place(new THREE.TorusGeometry(0.3, 0.014, 6, 28), dx, 3.62, zc, PI / 2), '#fbf4e8'); // 자른 면 테
    }
    B.add('steel', boxAt(xc - 0.45, xc + 0.45, 3.2, 3.23, -6.3, -5.85, 0.015, 2), '#c3c9ce'); // 점검 뚜껑
    for (const sx of [-1, 1]) B.add('chrome', place(new THREE.SphereGeometry(0.018, 8, 6), xc + sx * 0.36, 3.235, -6.07), '#e3e6e9');
    B.add('paint', boxAt(x0, x1, 2.3, 2.308, -5.195, -5.185, 0.002, 1), '#F2B33D');
    // 작은 경고 띠 + 빛 새는 곳(아래쪽 따뜻한 띠)
    B.add('emis', boxAt(x0 + 0.1, x1 - 0.1, 2.196, 2.2, -5.36, -5.3, 0.002, 1), '#9a6a3a');
  }
  // Steel prep rails, saucepans and turners below the extractor.
  for (const center of [-8.6, -6.0, -3.4]) {
    B.add('steel', boxAt(center - 1.06, center + 1.06, 1.96, 2.01, -6.44, -6.35, .012, 1), '#cfd4d3');
    for (let i = 0; i < 5; i++) {
      const x = center - .78 + i * .39;
      B.add('brass', place(new THREE.TorusGeometry(.048, .009, 6, 15), x, 1.943, -6.338), '#dea76a');
      B.add('woodDark', boxAt(x-.023,x+.023,1.68,1.93,-6.325,-6.29,.013,2), '#7c4932');
      if (i % 2 === 0) {
        const radius = .126 + i * .009;
        B.add('iron', place(cyl(radius, radius*.87, .083, 24), x, 1.56, -6.29, PI/2), '#37322f');
        B.add('brass', place(new THREE.TorusGeometry(radius,.012,6,28),x,1.56,-6.25), '#b57548');
        B.add('steel', place(new THREE.CircleGeometry(radius*.79,24),x,1.56,-6.246), '#8c8781');
      } else {
        B.add('steel', boxAt(x-.071,x+.071,1.50,1.70,-6.32,-6.29,.014,2), '#c9ccca');
        for (const dx of [-.033, 0, .033]) B.add('dark', boxAt(x+dx-.006,x+dx+.006,1.53,1.64,-6.29,-6.285,.003,1), '#323334');
      }
    }
  }
  // --- 문 위 열림 표시판 받침 ---
  B.add('dark', boxAt(11.05, 11.12, 2.46, 2.9, 4.95, 5.45, 0.02, 2), '#1c1a1a');
  return B.build(MAT, { noCast: ['floorK', 'floorOak', 'rubber', 'tile', 'sky', 'menu', 'slab', 'slabEdge', 'glass', 'emis', 'paper', 'chrome', 'dark', 'gloss'] }); // 작은 소품(컵·봉투·냅킨·손잡이)은 그림자 지도에서 빼서 그림자 패스를 가볍게(바닥 얼룩이 대신)
}

// ================================================================
// 바깥(차선·보도·생울타리·나무·벤치·주문 기둥)
// ================================================================
export function buildOutside(T, MAT) {
  const B = new Builder();
  const g = new THREE.PlaneGeometry(90, 70); g.rotateX(-PI / 2); g.translate(0, -0.52, 0); worldUV(g, 'y', 6); B.add('ground', g);
  // 드라이브 스루 차선(x -16.4..-12.2, z -16..12) + 연석
  const lane = new THREE.PlaneGeometry(4.6, 30); lane.rotateX(-PI / 2); lane.translate(-14.3, -0.49, -2); worldUV(lane, 'y', 4); B.add('asphalt', lane);
  B.add('paint', boxAt(-12.2, -11.95, -0.52, -0.38, -17, 13, 0.03, 2), '#d9d2c6');
  B.add('paint', boxAt(-16.75, -16.5, -0.52, -0.38, -17, 13, 0.03, 2), '#d9d2c6');
  // 차선 화살표(흰 페인트)
  for (const z of [-9, -3.5, 3.0, 8]) {
    const sh = new THREE.Shape();
    sh.moveTo(-0.12, -0.6); sh.lineTo(0.12, -0.6); sh.lineTo(0.12, 0.1); sh.lineTo(0.32, 0.1); sh.lineTo(0, 0.6); sh.lineTo(-0.32, 0.1); sh.lineTo(-0.12, 0.1); sh.closePath();
    const a = new THREE.ShapeGeometry(sh); a.rotateX(-PI / 2); a.rotateY(PI); a.translate(-13.4, -0.485, z);
    B.add('lanePaint', a, '#f4f1ea');
  }
  for (let z = -15; z < 12; z += 2.2) B.add('lanePaint', boxAt(-15.5, -15.4, -0.488, -0.484, z, z + 1.2, 0.004, 1), '#f2b33d');
  // 주문 기둥(-12.5, -6.0): 메뉴 상자 + 스피커
  B.add('paint', boxAt(-12.62, -12.38, -0.5, 1.2, -6.15, -5.85, 0.04, 3), '#1F4D49');
  B.add('paint', boxAt(-12.66, -12.34, 1.2, 2.0, -6.6, -5.4, 0.04, 3), '#1F4D49');
  { const m = new THREE.PlaneGeometry(1.1, 0.7); m.rotateY(-PI / 2); m.translate(-12.67, 1.6, -6.0); B.add('menu', m); }
  B.add('dark', boxAt(-12.7, -12.62, 0.85, 1.05, -6.1, -5.9, 0.02, 2), '#2b2826');
  // 보도(오른쪽 벽 밖 x 11.3..15) + 판석
  const sw = new THREE.PlaneGeometry(4.0, 16); sw.rotateX(-PI / 2); sw.translate(13.3, -0.47, 0); worldUV(sw, 'y', 1.2); B.add('paving', sw);
  B.add('paving', worldUV(boxAt(11.3, 15.3, -0.52, -0.47, -8, 8, 0.02, 1), 'y', 1.2));
  // 벤치(보도, 길 쪽을 봄): 나무 살 5 + 등받이 살 3, 양 끝 무쇠 옆틀(둥근 막대 다리·팔걸이), 볼트. d 는 앞(0)→뒤(0.6), 앞이 +x
  {
    const X = (d) => 13.1 - d, y0 = -0.5, zA = -3.35, zB = -1.65, len = zB - zA, zc = (zA + zB) / 2;
    for (let k = 0; k < 5; k++) B.add('wood', place(RB(0.075, 0.034, len, 0.012, 2), X(0.05 + k * 0.088), y0 + 0.43, zc), '#ffffff');
    for (let k = 0; k < 3; k++) { const sl = RB(0.03, 0.085, len, 0.012, 2); place(sl, X(0.5 + k * 0.025), y0 + 0.56 + k * 0.11, zc, 0, 0, 0.22); B.add('wood', sl, '#ffffff'); }
    const iron = '#2b2826';
    for (const z of [zA + 0.1, zB - 0.1]) {
      const P = (pts) => new THREE.CatmullRomCurve3(pts.map(([d, h]) => new THREE.Vector3(X(d), y0 + h, z)));
      B.add('dark', new THREE.TubeGeometry(P([[0.04, 0], [0.06, 0.2], [0.05, 0.41], [0.03, 0.58], [0.12, 0.63], [0.3, 0.62], [0.46, 0.6]]), 28, 0.022, 8), iron); // 앞다리 + 팔걸이
      B.add('dark', new THREE.TubeGeometry(P([[0.5, 0], [0.47, 0.22], [0.47, 0.42], [0.52, 0.6], [0.58, 0.86]]), 20, 0.022, 8), iron); // 뒷다리 + 등받이 기둥
      B.add('dark', new THREE.TubeGeometry(P([[0.04, 0.41], [0.26, 0.4], [0.48, 0.41]]), 10, 0.018, 8), iron); // 앉음판 받침
      for (const d of [0.04, 0.5]) B.add('dark', place(RB(0.09, 0.02, 0.07, 0.008, 1), X(d), y0 + 0.01, z), iron); // 발
      B.add('dark', place(new THREE.SphereGeometry(0.03, 10, 8), X(0.03), y0 + 0.59, z), iron); // 팔걸이 끝 둥근 마개
      for (let k = 0; k < 5; k++) B.add('chrome', place(new THREE.SphereGeometry(0.009, 6, 4), X(0.05 + k * 0.088), y0 + 0.449, z), '#c9ced3'); // 볼트
    }
  }
  return B.build(MAT, { cast: false });
}

// ================================================================
// 시설(지을 수 있음): 그룹 하나 + 자리 정보
// ================================================================
const KNOB = () => lathe([[0, 0], [0.045, 0], [0.05, 0.01], [0.05, 0.035], [0.04, 0.05], [0.015, 0.055], [0, 0.055]], 16);
export function buildGrill(id, T, MAT) {
  const S = STATIONS[id];
  const B = new Builder();
  const x0 = S.x - 1.0, x1 = S.x + 1.0, z0 = S.z - 0.5, z1 = S.z + 0.5;
  B.add('steel', boxAt(x0 - 0.02, x1 + 0.02, 0, 0.07, z0 - 0.02, z1 + 0.02, 0.02, 2), '#b9bfc4'); // 받침
  for (const [lx, lz] of [[x0 + 0.1, z0 + 0.1], [x1 - 0.1, z0 + 0.1], [x0 + 0.1, z1 - 0.1], [x1 - 0.1, z1 - 0.1]]) B.add('chrome', place(lathe([[0, 0], [0.05, 0], [0.045, 0.02], [0.03, 0.04], [0.03, 0.14], [0, 0.14]], 12), lx, 0.04, lz), '#dfe3e6');
  B.add('iron', boxAt(x0, x1, 0.16, 0.86, z0, z1, 0.04, 3), '#2B2A2E', { vary: 0.06, scale: 0.4 }); // 무쇠 몸통
  // 앞 조작판(기울어진 띠) + 손잡이 4개 + 크롬 테
  const panel = RB(1.9, 0.2, 0.05, 0.02, 2); place(panel, S.x, 0.72, z1 + 0.02, -0.35);
  B.add('steel', panel, '#c9ced3');
  for (let k = 0; k < 4; k++) {
    const kx = S.x - 0.66 + k * 0.44;
    const bezel = new THREE.TorusGeometry(0.058, 0.009, 6, 18); place(bezel, kx, 0.72, z1 + 0.05, -0.35);
    B.add('chrome', bezel, '#eef0f2');
    const knob = KNOB(); place(knob, kx, 0.72, z1 + 0.04, PI / 2 - 0.35);
    B.add('gloss', knob, '#1d1b1c');
    B.add('paint', place(RB(0.012, 0.05, 0.012, 0.004, 1), kx, 0.735, z1 + 0.1, -0.35), '#F2B33D'); // 손잡이 표시
  }
  // 불꽃 구멍(앞쪽 아래 어두운 띠) + 기름 받이
  B.add('dark', boxAt(x0 + 0.1, x1 - 0.1, 0.32, 0.5, z1 - 0.02, z1 + 0.005, 0.02, 2), '#0d0b0b');
  B.add('steel', boxAt(x0 + 0.08, x1 - 0.08, 0.28, 0.32, z1 - 0.05, z1 + 0.06, 0.01, 1), '#aeb4b9');
  const trough = new THREE.CylinderGeometry(0.05, 0.05, 1.9, 12, 1, true, 0, PI); place(trough, S.x, 0.87, z1 + 0.03, 0, 0, PI / 2);
  B.add('steel', trough, '#b3b9be');
  // 철판 + 뒤 튀김막이 + 옆막이
  B.add('griddle', worldUV(boxAt(x0 + 0.04, x1 - 0.04, 0.86, 0.92, z0 + 0.02, z1 - 0.06, 0.01, 1), 'y', 1.2));
  B.add('steel', boxAt(x0, x1, 0.86, 1.16, z0, z0 + 0.05, 0.015, 2), '#c9ced3');
  for (const sx of [x0, x1 - 0.04]) B.add('steel', boxAt(sx, sx + 0.04, 0.86, 1.04, z0, z1 - 0.06, 0.012, 2), '#c3c8cc');
  // 나무 손잡이 뒤집개(오른쪽 끝에 걸림)
  B.add('steel', boxAt(x1 - 0.06, x1 + 0.02, 0.95, 1.12, z0 + 0.1, z0 + 0.22, 0.01, 1), '#d9dde0');
  B.add('woodDark', place(cyl(0.018, 0.018, 0.22, 8), x1 - 0.02, 1.2, z0 + 0.16), '#6b4523');
  // 결과 쟁반(앞 가장자리 z -5.25): 구멍 뚫린 스테인리스 + 앞 테두리
  const tz = S.trayZ;
  B.add('steel', boxAt(S.x - 0.55, S.x + 0.55, 0.9, 0.93, tz - 0.24, tz + 0.24, 0.012, 2), '#d2d6da');
  B.add('steel', boxAt(S.x - 0.55, S.x + 0.55, 0.9, 0.97, tz + 0.21, tz + 0.25, 0.01, 1), '#c3c8cc');
  for (const sx of [S.x - 0.55, S.x + 0.51]) B.add('steel', boxAt(sx, sx + 0.04, 0.9, 0.97, tz - 0.24, tz + 0.25, 0.008, 1), '#c3c8cc');
  for (let k = 0; k < 18; k++) for (let j = 0; j < 7; j++) B.add('dark', place(new THREE.CircleGeometry(0.009, 6), S.x - 0.5 + k * 0.059, 0.931, tz - 0.2 + j * 0.065, -PI / 2), '#5d6267');
  return { group: B.build(MAT, { noCast: ['dark'] }), id };
}
// 지을 그릴 자리(노랑·검정 띠 테두리 + 천 덮은 받침)
export function buildGrillSite(id, T, MAT) {
  const S = STATIONS[id];
  const B = new Builder();
  const x0 = S.x - 1.05, x1 = S.x + 1.05, z0 = S.z - 0.55, z1 = S.z + 0.55;
  const tape = (a0, a1, b0, b1, along) => { const g = boxAt(a0, a1, 0.003, 0.008, b0, b1, 0.002, 1); const uv = g.attributes.uv; const p = g.attributes.position; for (let i = 0; i < p.count; i++) uv.setXY(i, (along === 'x' ? p.getX(i) : p.getZ(i)) * 3, uv.getY(i)); B.add('tape', g); };
  tape(x0, x1, z1 - 0.08, z1, 'x'); tape(x0, x1, z0, z0 + 0.08, 'x'); tape(x0, x0 + 0.08, z0, z1, 'z'); tape(x1 - 0.08, x1, z0, z1, 'z');
  B.add('steel', boxAt(S.x - 0.9, S.x + 0.9, 0, 0.1, S.z - 0.42, S.z + 0.42, 0.02, 2), '#b9bfc4');
  const cloth = RB(1.7, 0.4, 0.8, 0.14, 4); const p = cloth.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i); p.setY(i, y + 0.03 * Math.sin(x * 9) * (y < 0 ? 1 : 0.3) + 0.02 * Math.cos(z * 11)); }
  cloth.computeVertexNormals(); cloth.translate(S.x, 0.3, S.z);
  B.add('cloth', cloth, '#6f7a5c', { vary: 0.12, scale: 0.25 });
  for (const dx of [-0.5, 0.5]) { const rope = new THREE.TorusGeometry(0.42, 0.012, 4, 24, PI); place(rope, S.x + dx, 0.08, S.z, 0, PI / 2, 0); rope.scale(1, 1.15, 1); B.add('paint', rope, '#d9c9a0'); }
  return B.build(MAT);
}

export function buildIsland(id, T, MAT) {
  const S = STATIONS[id];
  const B = new Builder();
  const x0 = S.x - 1.2, x1 = S.x + 1.2, z0 = S.z - 0.5, z1 = S.z + 0.5;
  B.add('paint', boxAt(x0 + 0.04, x1 - 0.04, 0.08, 0.9, z0 + 0.04, z1 - 0.04, 0.03, 3), '#2F6F6A', { vary: 0.04 });
  B.add('paint', boxAt(x0 + 0.06, x1 - 0.06, 0, 0.08, z0 + 0.06, z1 - 0.06, 0.01, 1), '#1F4D49');
  // 문짝(앞·뒤) + 놋쇠 손잡이
  for (const fz of [z1 - 0.035, z0 + 0.035]) {
    const sgn = fz > S.z ? 1 : -1;
    for (let k = 0; k < 4; k++) {
      const dx0 = x0 + 0.1 + k * 0.56;
      B.add('paint', boxAt(dx0, dx0 + 0.52, 0.14, 0.84, fz - 0.012 * sgn, fz + 0.012 * sgn, 0.025, 3), '#367c76', { vary: 0.03 });
      B.add('brass', place(cyl(0.012, 0.012, 0.18, 8), dx0 + (k % 2 ? 0.08 : 0.44), 0.62, fz + 0.03 * sgn), '#c9a24f');
    }
  }
  // 스테인리스 윗판 + 말린 앞 가장자리
  B.add('steel', boxAt(x0, x1, 0.9, 0.95, z0, z1, 0.012, 2), '#d5d9dc', { vary: 0.03, scale: 0.8 });
  for (const ez of [z1, z0]) B.add('steel', place(cyl(0.028, 0.028, 2.4, 12), S.x, 0.925, ez, 0, 0, PI / 2), '#cdd2d6');
  // 조립 도마(가운데)
  B.add('wood', boxAt(S.x - 0.62, S.x + 0.12, 0.95, 0.975, S.z - 0.3, S.z + 0.3, 0.012, 2), '#ffffff');
  // 왼쪽 입구: 패티 보온통(스테인리스 + 앞 유리)
  const wx0 = x0 + 0.05, wx1 = x0 + 0.7;
  B.add('steel', boxAt(wx0, wx1, 0.95, 0.98, z0 + 0.03, z1 - 0.03, 0.008, 1), '#c9ced3');
  B.add('steel', boxAt(wx0, wx1, 0.95, 1.52, z0 + 0.03, z0 + 0.07, 0.01, 1), '#c9ced3');
  for (const sx of [wx0, wx1 - 0.03]) B.add('steel', boxAt(sx, sx + 0.03, 0.95, 1.52, z0 + 0.03, z1 - 0.03, 0.008, 1), '#c3c8cc');
  B.add('glass', boxAt(wx0 + 0.03, wx1 - 0.03, 0.98, 1.5, z1 - 0.06, z1 - 0.045, 0.003, 1));
  B.add('steel', boxAt(wx0, wx1, 1.5, 1.56, z0 + 0.03, z1 - 0.03, 0.01, 1), '#d5d9dc');
  B.add('emis', boxAt(wx0 + 0.05, wx1 - 0.05, 1.495, 1.5, z0 + 0.1, z1 - 0.1, 0.002, 1), '#ffb36b');
  for (const [px, pz] of [[wx0 + 0.015, z1 - 0.045], [wx1 - 0.015, z1 - 0.045]]) B.add('chrome', place(cyl(0.017, 0.017, 0.6, 12), px, 1.255, pz), '#e3e6e9'); // 앞 모서리 둥근 기둥
  B.add('glow', boxAt(wx0 + 0.04, wx1 - 0.04, 0.982, 0.99, z0 + 0.08, z1 - 0.08, 0.003, 1), '#ff9a4a'); // 데움 바닥판
  B.add('chrome', place(cyl(0.011, 0.011, 0.42, 10), (wx0 + wx1) / 2, 1.42, z1 - 0.02, 0, 0, PI / 2), '#e3e6e9'); // 유리문 손잡이
  for (const hx of [(wx0 + wx1) / 2 - 0.21, (wx0 + wx1) / 2 + 0.21]) B.add('chrome', boxAt(hx - 0.012, hx + 0.012, 1.41, 1.43, z1 - 0.045, z1 - 0.02, 0.004, 1), '#e3e6e9');
  B.add('paint', boxAt(wx0 + 0.06, wx1 - 0.06, 1.525, 1.56, z1 - 0.04, z1 - 0.02, 0.006, 1), '#2F6F6A'); // 이름 띠
  for (let k = 0; k < 9; k++) B.add('steel', boxAt(wx0 + 0.1 + k * 0.055, wx0 + 0.112 + k * 0.055, 1.56, 1.5625, z0 + 0.16, z0 + 0.42, 0.002, 1), '#9aa1a6'); // 윗면 통풍(가는 홈)
  B.add('chrome', place(lathe([[0, 0], [0.028, 0], [0.03, 0.012], [0.024, 0.03], [0, 0.032]], 16), wx1 - 0.07, 1.54, z1 - 0.03, PI / 2), '#e3e6e9'); // 온도 손잡이
  B.add('emis', place(new THREE.SphereGeometry(0.012, 8, 6), wx0 + 0.07, 1.543, z1 - 0.025), '#7cf09a'); // 켜짐 불
  // 오른쪽 출구 쟁반(0.96, 종이 깔개)
  const ox = x1 - 0.48;
  B.add('steel', boxAt(ox - 0.48, ox + 0.48, 0.95, 0.965, S.z - 0.48, S.z + 0.48, 0.01, 1), '#cfd4d8');
  B.add('paper', boxAt(ox - 0.44, ox + 0.44, 0.965, 0.968, S.z - 0.44, S.z + 0.44, 0.002, 1), '#f3ead8', { vary: 0.03 });
  for (let k = 0; k < 8; k++) B.add('paint', boxAt(ox - 0.44 + k * 0.11 + 0.04, ox - 0.44 + k * 0.11 + 0.07, 0.968, 0.969, S.z - 0.44, S.z + 0.44, 0.001, 1), '#e8c8a8');
  // 뒤쪽 재료 선반(y 1.9): 기둥 둘 + 선반 + 재료 통
  for (const px of [x0 + 0.85, x1 - 1.05]) B.add('steel', place(cyl(0.025, 0.025, 0.98, 10), px, 1.42, z0 + 0.08), '#c9ced3');
  B.add('steel', boxAt(x0 + 0.75, x1 - 0.95, 1.88, 1.92, z0 + 0.0, z0 + 0.3, 0.01, 1), '#d2d6da');
  const sx0 = x0 + 0.82;
  // 빵 더미(둥근 지붕)
  for (let k = 0; k < 3; k++) for (let j = 0; j < 2; j++) {
    const bun = lathe([[0, 0], [0.07, 0], [0.075, 0.01], [0.06, 0.04], [0.03, 0.055], [0, 0.058]], 14);
    place(bun, sx0 + 0.07 + j * 0.15, 1.92 + k * 0.05, z0 + 0.15);
    B.add('gloss', bun, '#E0A458');
  }
  // 치즈 더미
  for (let k = 0; k < 6; k++) B.add('gloss', place(RB(0.13, 0.008, 0.13, 0.003, 1), sx0 + 0.42, 1.925 + k * 0.009, z0 + 0.15, 0, k * 0.15), '#F7C52B');
  // 양상추·토마토 통
  const tub = (tx, c, fill) => {
    B.add('steel', place(lathe([[0, 0], [0.08, 0], [0.09, 0.08], [0.095, 0.09], [0.09, 0.09], [0.08, 0.01], [0, 0.01]], 16), tx, 1.92, z0 + 0.15), '#d5d9dc');
    for (let k = 0; k < 7; k++) B.add('gloss', place(new THREE.SphereGeometry(0.03, 8, 6), tx + Math.cos(k * 0.9) * 0.04, 2.0, z0 + 0.15 + Math.sin(k * 0.9) * 0.04, 0, 0, 0, 1, 0.6, 1), k % 2 ? c : fill);
  };
  tub(sx0 + 0.62, '#7DBA3C', '#B8DD7A'); tub(sx0 + 0.84, '#D8432F', '#e86a5b');
  // 짜는 병 둘
  for (const [bx, c] of [[sx0 + 1.02, '#D8432F'], [sx0 + 1.12, '#F2B33D']]) {
    B.add('gloss', place(lathe([[0, 0], [0.035, 0], [0.04, 0.03], [0.04, 0.14], [0.02, 0.18], [0.006, 0.23], [0, 0.23]], 12), bx, 1.92, z0 + 0.15), c);
  }
  return { group: B.build(MAT, { noCast: ['emis', 'paper', 'glow'] }), id };
}
export function buildIslandSite(id, T, MAT) {
  const S = STATIONS[id];
  const B = new Builder();
  const x0 = S.x - 1.25, x1 = S.x + 1.25, z0 = S.z - 0.55, z1 = S.z + 0.55;
  const tape = (a0, a1, b0, b1, along) => { const g = boxAt(a0, a1, 0.003, 0.008, b0, b1, 0.002, 1); const uv = g.attributes.uv; const p = g.attributes.position; for (let i = 0; i < p.count; i++) uv.setXY(i, (along === 'x' ? p.getX(i) : p.getZ(i)) * 3, uv.getY(i)); B.add('tape', g); };
  tape(x0, x1, z1 - 0.08, z1, 'x'); tape(x0, x1, z0, z0 + 0.08, 'x'); tape(x0, x0 + 0.08, z0, z1, 'z'); tape(x1 - 0.08, x1, z0, z1, 'z');
  return B.build(MAT);
}

// 계산대 위: 금전 등록기(몸통·건반·서랍·숫자 깃발은 scene 이 움직임) + 진열대(K) + 열등 받침대
export function buildRegister(id, T, MAT) {
  const S = STATIONS[id];
  const K = STATIONS[id === 'R1' ? 'K1' : 'K2'];
  const B = new Builder();
  const y = 1.0;
  // 등록기 몸통(뒤쪽은 손님, 앞쪽 -x 는 주방): 크림 + 청록
  B.add('gloss', boxAt(S.x - 0.25, S.x + 0.22, y, y + 0.2, S.z - 0.22, S.z + 0.22, 0.04, 3), '#f4e9d8', { vary: 0.03 });
  B.add('gloss', boxAt(S.x - 0.27, S.x + 0.24, y, y + 0.06, S.z - 0.24, S.z + 0.24, 0.02, 2), '#2F6F6A');
  const deck = RB(0.28, 0.06, 0.4, 0.02, 2); place(deck, S.x - 0.1, y + 0.24, S.z, 0, 0, 0.45);
  B.add('gloss', deck, '#2F6F6A');
  for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) {
    const key = RB(0.045, 0.03, 0.05, 0.01, 1);
    place(key, S.x - 0.18 + i * 0.055, y + 0.25 + i * 0.026, S.z - 0.14 + j * 0.07, 0, 0, 0.45);
    B.add('gloss', key, j === 4 && i === 0 ? '#D8432F' : '#f7f1e4');
  }
  B.add('gloss', boxAt(S.x + 0.02, S.x + 0.2, y + 0.2, y + 0.42, S.z - 0.2, S.z + 0.2, 0.04, 3), '#f4e9d8');
  B.add('emis', boxAt(S.x + 0.199, S.x + 0.205, y + 0.3, y + 0.38, S.z - 0.12, S.z + 0.12, 0.004, 1), '#9fe8c0'); // 손님 쪽 숫자 창
  B.add('emis', boxAt(S.x + 0.015, S.x + 0.025, y + 0.3, y + 0.38, S.z - 0.12, S.z + 0.12, 0.004, 1), '#9fe8c0');
  B.add('chrome', place(new THREE.TorusGeometry(0.05, 0.012, 6, 16), S.x + 0.24, y + 0.1, S.z + 0.26, 0, PI / 2), '#e3e6e9'); // 손잡이
  // 진열대(K): 스테인리스 데움 선반 0.5 × 1.44 + 받침
  const kx0 = K.x - 0.25, kx1 = K.x + 0.25, kz0 = K.z - 0.72, kz1 = K.z + 0.72;
  B.add('steel', boxAt(kx0, kx1, y, y + 0.04, kz0, kz1, 0.01, 1), '#d5d9dc');
  // 종이 깔개(리뷰 2: 위에서 보면 긴 크림 띠 하나였음): 크림·겨자 체크 무늬 종이 + 접어 올린 테 + 청록 가게 띠
  const lx0 = kx0 + 0.03, lx1 = kx1 - 0.03, lz0 = kz0 + 0.04, lz1 = kz1 - 0.04, rows = 12, cw = (lx1 - lx0) / 4, rh = (lz1 - lz0) / rows;
  for (let r = 0; r < rows; r++) for (let c = 0; c < 4; c++) B.add('paper', boxAt(lx0 + c * cw, lx0 + (c + 1) * cw, y + 0.04, y + 0.045, lz0 + r * rh, lz0 + (r + 1) * rh, 0.001, 1), (r + c) % 2 ? '#f7ead0' : '#efc976');
  for (const [a0, a1, b0, b1] of [[lx0 - 0.012, lx0, lz0, lz1], [lx1, lx1 + 0.012, lz0, lz1], [lx0, lx1, lz0 - 0.012, lz0], [lx0, lx1, lz1, lz1 + 0.012]]) B.add('paper', boxAt(a0, a1, y + 0.04, y + 0.075, b0, b1, 0.003, 1), '#e9d9b6');
  B.add('paint', boxAt(lx0, lx1, y + 0.045, y + 0.047, K.z - 0.035, K.z + 0.035, 0.001, 1), '#2F6F6A');
  for (const ez of [kz0, kz1]) B.add('steel', boxAt(kx0, kx1, y, y + 0.08, ez - 0.015, ez + 0.015, 0.008, 1), '#c3c8cc');
  // 열등: 리뷰 2 에서 넓은 흰 상자 덮개가 고정 카메라에서 맨 판처럼 보이고 버거 더미를 가렸음 → 가는 둥근 레일 둘 + 가로대,
  // 그 사이 가운데 가는 막대에 열린 등갓 셋(어두운 쇠, 윗면에 주황 빛 원판)이 매달림. 아래 더미가 그대로 보임
  // 더미가 14개까지 쌓여도 등갓에 안 닿게 레일을 2.9 m 로(예전 2.6)
  for (const ez of [kz0 + 0.02, kz1 - 0.02]) B.add('steel', place(cyl(0.022, 0.022, 1.95, 10), K.x + 0.18, y + 0.975, ez), '#c9ced3');
  for (const rx of [K.x - 0.17, K.x + 0.18]) B.add('steel', place(cyl(0.024, 0.024, kz1 - kz0 + 0.04, 10), rx, 2.9, K.z, PI / 2), '#cfd3d7');
  for (const ez of [kz0 + 0.02, kz1 - 0.02]) B.add('steel', place(cyl(0.02, 0.02, 0.36, 8), K.x, 2.9, ez, 0, 0, PI / 2), '#bfc5ca');
  B.add('steel', boxAt(K.x - 0.025, K.x + 0.025, 2.86, 2.92, kz0 + 0.02, kz1 - 0.02, 0.01, 1), '#9aa1a7');
  for (let k = 0; k < 3; k++) {
    const lz = K.z + (k - 1) * 0.48;
    B.add('dark', place(cyl(0.008, 0.008, 0.1, 6), K.x, 2.82, lz), '#3a3f44');
    B.add('steel', place(lathe([[0.03, 0], [0.13, 0], [0.135, 0.02], [0.09, 0.1], [0.03, 0.12]], 18), K.x, 2.66, lz), '#7f878e');
    B.add('glow', place(new THREE.CircleGeometry(0.075, 18), K.x, 2.785, lz, -PI / 2), '#ffb15a'); // 위에서 보이는 따뜻한 빛
    B.add('glow', place(new THREE.SphereGeometry(0.07, 12, 8), K.x, 2.69, lz, 0, 0, 0, 1, 0.5, 1), '#ff9a4a');
  }
  return { group: B.build(MAT, { noCast: ['emis', 'glow'] }), id };
}

// 돈 탁자(나무 + 청록 쟁반)
export function buildCashTable(id, T, MAT) {
  const S = STATIONS[id];
  const B = new Builder();
  const turn = id === 'C2';
  const sx = turn ? S.sz : S.sx, sz = turn ? S.sx : S.sz;
  B.add('wood', boxAt(S.x - sx / 2, S.x + sx / 2, S.top - 0.05, S.top, S.z - sz / 2, S.z + sz / 2, 0.02, 2), '#ffffff');
  for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) B.add('woodDark', boxAt(S.x + lx * (sx / 2 - 0.08) - 0.03, S.x + lx * (sx / 2 - 0.08) + 0.03, 0, S.top - 0.05, S.z + lz * (sz / 2 - 0.08) - 0.03, S.z + lz * (sz / 2 - 0.08) + 0.03, 0.01, 1), '#7a5130');
  B.add('woodDark', boxAt(S.x - sx / 2 + 0.06, S.x + sx / 2 - 0.06, 0.18, 0.22, S.z - sz / 2 + 0.07, S.z + sz / 2 - 0.07, 0.01, 1), '#7a5130');
  // 쟁반
  const tw = turn ? 0.7 : 0.96, td = turn ? 0.96 : 0.7;
  B.add('gloss', boxAt(S.x - tw / 2, S.x + tw / 2, S.top, S.top + 0.02, S.z - td / 2, S.z + td / 2, 0.01, 2), '#2F6F6A');
  for (const [a, b] of [[-1, 0], [1, 0]]) B.add('gloss', turn ? boxAt(S.x - tw / 2, S.x + tw / 2, S.top, S.top + 0.05, S.z + a * (td / 2 - 0.015) - 0.015, S.z + a * (td / 2 - 0.015) + 0.015, 0.008, 1) : boxAt(S.x + a * (tw / 2 - 0.015) - 0.015, S.x + a * (tw / 2 - 0.015) + 0.015, S.top, S.top + 0.05, S.z - td / 2, S.z + td / 2, 0.008, 1), '#2a6560'), void b;
  return { group: B.build(MAT), id };
}

// 드라이브 스루 창(선반 + 미닫이 유리는 scene 이 움직임) + 돈 쟁반 C2
export function buildDrive(T, MAT) {
  const S = STATIONS.DT;
  const B = new Builder();
  // 창 선반(x -11..-10.5, z -2.3..-0.7, 윗면 1.0)
  B.add('steel', boxAt(-11.0, -10.5, 0.94, 1.0, -2.3, -0.7, 0.012, 2), '#d5d9dc');
  B.add('paint', boxAt(-10.98, -10.55, 0, 0.94, -2.28, -0.72, 0.02, 2), '#2F6F6A');
  B.add('steel', boxAt(-11.3, -10.95, 0.94, 0.98, -2.5, -0.5, 0.01, 1), '#cfd4d8'); // 바깥 받침
  // 선반 장: 문 두 짝(파인 판·놋쇠 손잡이), 아래 걸레받이, 윗판 앞 둥근 테
  for (const [z0, z1] of [[-2.22, -1.52], [-1.48, -0.78]]) {
    B.add('paint', boxAt(-10.565, -10.545, 0.12, 0.86, z0, z1, 0.012, 2), '#2a5f5b');
    B.add('paint', boxAt(-10.555, -10.535, 0.2, 0.78, z0 + 0.07, z1 - 0.07, 0.01, 2), '#2F6F6A');
    B.add('brass', place(RB(0.02, 0.16, 0.025, 0.008, 1), -10.53, 0.66, z0 < -2 ? z1 - 0.1 : z0 + 0.1), '#c9a24f');
  }
  B.add('dark', boxAt(-10.57, -10.54, 0, 0.1, -2.28, -0.72, 0.01, 1), '#2b2826');
  B.add('steel', place(cyl(0.022, 0.022, 1.6, 12), -10.5, 0.975, -1.5, PI / 2), '#e1e5e8');
  // 바깥 받침: 앞 턱 + 세모 받침쇠 둘
  B.add('steel', boxAt(-11.32, -11.29, 0.97, 1.02, -2.5, -0.5, 0.006, 1), '#c3c9ce');
  for (const z of [-2.3, -0.7]) { const br = new THREE.Shape(); br.moveTo(0, 0); br.lineTo(0.28, 0); br.lineTo(0, -0.26); br.closePath(); const g = new THREE.ExtrudeGeometry(br, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 }); g.rotateY(PI); place(g, -11.0, 0.94, z - 0.01); B.add('steel', g, '#aab1b6'); }
  // 미닫이 유리 길(위·아래 알루미늄 레일) + 창 안쪽 크림 테
  for (const y of [0.99, 2.22]) B.add('steel', boxAt(-11.2, -11.08, y, y + 0.03, -2.6, -0.4, 0.006, 1), '#b9bfc4');
  for (const [z0, z1] of [[-2.62, -2.58], [-0.42, -0.38]]) B.add('paint', boxAt(-11.03, -10.98, 1.0, 2.25, z0, z1, 0.008, 1), '#fbf4e8');
  // 창문 틀 위 열등
  B.add('steel', boxAt(-10.9, -10.6, 2.0, 2.08, -2.2, -0.8, 0.02, 2), '#cfd3d7');
  B.add('glow', place(new THREE.SphereGeometry(0.06, 10, 6), -10.75, 1.96, -1.9, 0, 0, 0, 1, 0.5, 1), '#ff9a4a');
  B.add('glow', place(new THREE.SphereGeometry(0.06, 10, 6), -10.75, 1.96, -1.1, 0, 0, 0, 1, 0.5, 1), '#ff9a4a');
  // 작은 종(벽)
  B.add('brass', place(lathe([[0, 0], [0.06, 0], [0.05, 0.03], [0.03, 0.08], [0.008, 0.1], [0, 0.1]], 16), -10.88, 1.55, -0.32), '#c9a24f');
  B.add('brass', place(RB(0.12, 0.02, 0.03, 0.008, 1), -10.93, 1.66, -0.32), '#b8924a'); // 종 받침 팔(창틀 기둥에서)
  B.add('brass', place(new THREE.SphereGeometry(0.014, 8, 6), -10.88, 1.54, -0.32), '#8a6a2a'); // 추
  const ct = buildCashTable('C2', T, MAT);
  const grp = B.build(MAT, { noCast: ['glow'] });
  grp.add(ct.group);
  return { group: grp, id: 'DT' };
}
// 드라이브 스루 짓기 전: 셔터 내린 창
export function buildDriveSite(T, MAT) {
  const B = new Builder();
  for (let k = 0; k < 12; k++) B.add('steel', boxAt(-11.2, -11.05, 0.95 + k * 0.11, 0.95 + k * 0.11 + 0.1, -2.6, -0.4, 0.03, 2), '#aeb4b9');
  B.add('steel', boxAt(-11.22, -11.03, 2.25, 2.4, -2.62, -0.38, 0.03, 2), '#8f969c');
  return B.build(MAT);
}
export { boxAt, worldUV, cyl };
void tint; void roundCyl; void prep;
