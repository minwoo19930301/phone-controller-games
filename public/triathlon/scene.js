// 중계 카메라: 무리를 따라가는 큰 화면 + 흩어지면 작은 화면(최대 2개), 결승 사진.
import * as THREE from 'three';
import { createWorld } from './world.js';
import { createFx } from './fx.js';
import { createRacerView } from './racer.js';
import { loadCast } from '/common/cast.js';
import { loadHorse } from './horse.js';
import { place, COURSE } from './course.js';

const clamp = THREE.MathUtils.clamp;

export async function createScene(canvas, { low = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !low, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, low ? 1 : 1.6));
  renderer.shadowMap.enabled = !low;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = .96;
  const scene = new THREE.Scene();
  const world = createWorld(scene);
  const fx = createFx(scene);
  const [horses] = await Promise.all([loadHorse(), low ? null : loadCast()]);
  const views = new Map(); // slot -> racer view
  const size = () => { renderer.setSize(innerWidth, innerHeight, false); };
  size();
  addEventListener('resize', size);

  const mkCam = () => ({ cam: new THREE.PerspectiveCamera(36, 16 / 9, 0.3, 900), pos: new THREE.Vector3(), look: new THREE.Vector3(), prev: new THREE.Vector3(), init: false });
  const cams = [mkCam(), mkCam(), mkCam()];
  let shots = [], followed = new Set(), held = 0;
  const fit = { z: 1, x: 0, y: 0 }; // 큰 화면 맞춤: 확대율과 밀기(px)
  const tmp = new THREE.Vector3();

  function sync(infos, lanes) {
    for (const [slot, v] of views) {
      const i = infos.find((x) => x.slot === slot);
      if (!i || i.color !== v.info.color) { v.dispose(); views.delete(slot); }
    }
    for (const info of infos) if (!views.has(info.slot)) views.set(info.slot, createRacerView(scene, info, horses, fx, low));
    for (const [slot, v] of views) { v.lane = lanes.get(slot) ?? v.lane; v.info = infos.find((x) => x.slot === slot); }
  }

  // 무리 나누기
  function clusters(list) {
    const sorted = [...list].sort((a, b) => b.s - a.s);
    const out = [];
    for (const r of sorted) {
      const c = out[out.length - 1];
      const tail = c && c.list[c.list.length - 1];
      // 같이 있던 무리는 조금 더 벌어져야 나눕니다(화면이 왔다 갔다 하지 않게)
      const same = tail && tail.pack != null && tail.pack === r.pack;
      if (c && tail.s - r.s < (same ? 13 : 9) && c.list[0].s - r.s < (same ? 19 : 15)) c.list.push(r);
      else out.push({ list: [r] });
    }
    out.forEach((g, i) => g.list.forEach((v) => { v.pack = i; }));
    return out;
  }
  function frame(cam, group, dt, aspect, mode, cut = false) {
    const list = group.list;
    let smin = 1e9, smax = -1e9, lmin = 1e9, lmax = -1e9, riding = 0, swim = 0;
    for (const v of list) {
      smin = Math.min(smin, v.s); smax = Math.max(smax, v.s);
      lmin = Math.min(lmin, v.lat); lmax = Math.max(lmax, v.lat);
      if (v.shown === 'horse') riding++;
      if (v.shown === 'swim') swim++;
    }
    const sMid = (smin + smax) / 2 + 0.6, lMid = (lmin + lmax) / 2;
    const spread = Math.max((smax - smin) * 0.85, (lmax - lmin) * 0.78);
    let d = clamp((riding ? 7.2 : swim ? 4.9 : 5.25) + spread * (riding ? 0.86 : 0.8), 5.6, 36);
    const inset = mode === 'inset';
    if (inset) d = Math.max(6,d*.92,(smax-smin)*.5+9);
    if (mode === 'demo') d *= 1.13;
    const look = place(sMid, lMid, new THREE.Vector3());
    look.y = riding ? 1.5 : swim ? 0.1 : 1.05;
    // 결승이 가까우면 선 앞에서 맞이합니다
    const finishing = smax > COURSE - 18 && smin < COURSE + 2;
    // 카메라는 길 바로 옆까지만 나갑니다(관중석·나무 속으로 들어가지 않게). 모자란 거리는 앞쪽으로 뺍니다
    const tight = clamp((list.length-4)/5,0,1)*(1-THREE.MathUtils.smoothstep(smax-smin,2,10));
    const out = Math.min(d * (inset ? .47 : finishing ? .45 : .76-.27*tight), Math.max(2, (swim ? 60 : 14.6) - lMid));
    const ahead = Math.sqrt(Math.max(1, (d * 0.98) ** 2 - out ** 2));
    const pos = place(sMid + ahead, lMid + out, new THREE.Vector3());
    pos.y = (swim ? 0.7 + d * 0.18 : riding ? 1.45 + d * 0.115 : 1.15 + d * 0.135) + .057*tight*d;
    // 무리가 움직인 만큼은 바로 따라가고(뒤처지지 않게), 나머지만 부드럽게
    if (cam.init) {
      const step = look.clone().sub(cam.prev);
      if (step.length() < 1.5) { cam.pos.add(step); cam.look.add(step); }
    }
    cam.prev.copy(look);
    const snap = !cam.init || (cut && cam.look.distanceTo(look) > 9) || cam.pos.distanceTo(pos) > (mode === 'inset' ? 14 : 60);
    const k = snap ? 1 : 1 - Math.exp(-3.2 * dt);
    cam.pos.lerp(pos, k);
    cam.look.lerp(look, snap ? 1 : 1 - Math.exp(-5 * dt));
    cam.init = true;
    cam.cam.position.copy(cam.pos);
    cam.cam.clearViewOffset();
    cam.cam.aspect = aspect;
    cam.cam.fov = aspect < 1.3 ? 44 : 36;
    cam.cam.updateProjectionMatrix();
    cam.cam.lookAt(cam.look);
    cam.span = d;
  }

  // 작은 화면 하나에 여러 무리를 합친 경우까지 가장 가까운 발과 먼
  // 선수의 이름이 잘리지 않게 실제 투영 범위에서 화각과 중심을 구합니다.
  function fitInset(c, list, w, h) {
    c.updateMatrixWorld();
    let x0=Infinity, x1=-Infinity, y0=Infinity, y1=-Infinity;
    for (const v of list) for (const point of [v.pos,v.head]) {
      tmp.copy(point).project(c);
      if (tmp.z>1) continue;
      x0=Math.min(x0,tmp.x); x1=Math.max(x1,tmp.x);
      y0=Math.min(y0,tmp.y); y1=Math.max(y1,tmp.y);
    }
    if (x0>x1) return;
    const z = Math.min(1.17,1.64/Math.max(.01,x1-x0),1.36/Math.max(.01,y1-y0));
    c.fov = Math.atan(Math.tan(c.fov*Math.PI/360)/z)*360/Math.PI;
    c.setViewOffset(w,h,w*z*(x0+x1)*.25,-h*(.058+z*(y0+y1)*.25),w,h);
  }

  // 무리 전원이 화면 안(작은 화면이 있으면 그 왼쪽)에 들어오게 당기고 밉니다
  function fitMain(cam, list, dt, W, H, insetW, cut) {
    const c = cam.cam;
    c.clearViewOffset();
    c.updateMatrixWorld();
    let a = 1e9, b = -1e9, foot = 1e9, high = -1e9;
    for (const v of list) {
      tmp.copy(v.pos).setY(v.pos.y + 1).project(c);
      if (tmp.z > 1) continue;
      a = Math.min(a, tmp.x); b = Math.max(b, tmp.x);
      foot = Math.min(foot, tmp.copy(v.pos).project(c).y);
      high = Math.max(high, tmp.copy(v.head).project(c).y);
    }
    if (a > b) return;
    const edge = list.some(v => v.shown === 'swim' || v.shown === 'horse') ? 0.115 : 0.075;
    const L = W * edge, R = W * (1 - edge) - insetW, half = W / 2;
    const z = clamp((R - L) / Math.max(1, (b - a) * half + W * 0.05), 0.55, 1.12);
    const x = ((a + b) / 2) * z * half + half - (L + R) / 2;
    // 무리를 세로 가운데 조금 아래에 둡니다. 앞줄 선수의 발은 아래 지도에 걸리지 않게
    const py = (n) => (0.5 - n * z * 0.5) * H;
    const y = Math.min(Math.max((py(foot) + py(high)) / 2 - H * 0.56, py(foot) - (H - 90)), py(high) - 96); // 뒷줄 이름은 위쪽 시계 아래로
    const now = cut || !fit.z;
    fit.z += (z - fit.z) * (now ? 1 : 1 - Math.exp(-(z < fit.z ? 6 : 1.6) * dt));
    fit.x += (x - fit.x) * (now ? 1 : 1 - Math.exp(-5 * dt));
    fit.y += (y - fit.y) * (now ? 1 : 1 - Math.exp(-5 * dt));
    c.fov = (Math.atan(Math.tan((c.fov * Math.PI) / 360) / fit.z) * 360) / Math.PI;
    c.setViewOffset(W, H, fit.x, fit.y, W, H); // 투영 행렬도 여기서 새로 만듭니다
  }

  return {
    renderer, scene, views, fx, sync,
    // list: [{slot, r}], 규칙 상태를 읽어 몸을 움직입니다
    update(dt, time, race, { paused = false } = {}) {
      for (const [slot, v] of views) {
        const r = race.racers.get(slot);
        if (r) v.update(paused ? 0 : dt, r, time, race);
      }
      fx.update(dt);
    },
    render(dt, time, { focusSlot = null, humans = new Set(), demo = false } = {}) {
      const list = [...views.values()];
      if (!list.length) return [];
      let groups = clusters(list);
      // 큰 화면: 사람이 가장 많은 무리. 선두 무리에는 덤을 줘서 비슷하면 선두를 봅니다
      const score = (g) => (humans.size ? g.list.filter((v) => humans.has(v.info.slot)).length : g.list.length) + (g === groups[0] && (!humans.size || g.list.some((v) => humans.has(v.info.slot))) ? 1.5 : 0);
      let best = groups[0];
      for (const g of groups) if (score(g) > score(best)) best = g;
      // 보던 무리를 계속 봅니다. 더 큰 무리가 생겨도 3초는 머문 뒤에 끊어서 넘어갑니다
      const kept = groups.map((g) => [g, g.list.filter((v) => followed.has(v.info.slot)).length]).sort((a, b) => b[1] - a[1])[0];
      let main = kept && kept[1] ? kept[0] : best;
      held += dt;
      if (main !== best && (score(main) === 0 || main.list.every((v) => v.shown === 'done') || (held > 3 && score(best) > score(main)))) main = best;
      if (focusSlot != null) main = groups.find((g) => g.list.some((v) => v.info.slot === focusSlot)) || main;
      const cut = !main.list.some((v) => followed.has(v.info.slot));
      if (cut) held = 0;
      followed = new Set(main.list.map((v) => v.info.slot));
      let others = groups.filter((g) => g !== main && g.list.some((v) => v.shown !== 'done' && (!humans.size || humans.has(v.info.slot))));
      if (!humans.size) others = others.slice(0, 1);
      if (demo || focusSlot != null) others = []; // 결승 순간은 한 화면으로 크게
      // 작은 화면이 2개를 넘으면 가까운 것끼리 합칩니다
      while (others.length > 2) {
        let bi = 0, bd = 1e9;
        for (let i=0; i+1<others.length; i++) {
          const a = others[i].list, b = others[i+1].list;
          const gap = a.at(-1).s-b[0].s;
          const span = a[0].s-b.at(-1).s;
          const d = .65*gap+.35*span;
          if (d<bd) { bd=d; bi=i; }
        }
        others.splice(bi, 2, { list: [...others[bi].list, ...others[bi + 1].list] });
      }
      const W = innerWidth, H = innerHeight;
      world.update(time, dt, list);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, W, H);
      const iw = Math.round(Math.min(W * 0.27, 460)), ih = Math.round(iw * 0.6);
      frame(cams[0], main, dt, W / H, demo ? 'demo' : 'main', cut);
      // 대기실에서는 왼쪽 글 옆으로 선수들을 밉니다
      if (demo) cams[0].cam.setViewOffset(W, H, -W * 0.124, -H * 0.025, W, H);
      else fitMain(cams[0], main.list, dt, W, H, others.length ? iw : 0, cut);
      world.aim(cams[0].look, cams[0].span, cams[0].cam);
      renderer.shadowMap.autoUpdate = true;
      renderer.render(scene, cams[0].cam);
      shots = [{ rect: { x: 0, y: 0, w: W, h: H }, cam: cams[0].cam, list: main.list, main: true }];
      renderer.shadowMap.autoUpdate = false;
      others.forEach((g, i) => {
        const x = W - iw - 16, y = H - 92 - ih - i * (ih + 12); // 화면 위에서 잰 자리
        frame(cams[i + 1], g, dt, iw / ih, 'inset');
        fitInset(cams[i+1].cam,g.list,iw,ih);
        world.aim(cams[0].look, cams[0].span, cams[i + 1].cam);
        renderer.setScissorTest(true);
        renderer.setViewport(x, H - y - ih, iw, ih);
        renderer.setScissor(x, H - y - ih, iw, ih);
        renderer.render(scene, cams[i + 1].cam);
        shots.push({ rect: { x, y, w: iw, h: ih }, cam: cams[i + 1].cam, list: g.list, main: false });
      });
      renderer.setScissorTest(false);
      return shots;
    },
    // 월드 점 → 화면 좌표(어느 화면 칸인지 rect 기준)
    project(shot, p) {
      tmp.copy(p).project(shot.cam);
      if (tmp.z > 1 || Math.abs(tmp.x) > 1.02 || Math.abs(tmp.y) > 1.02) return null;
      return { x: shot.rect.x + (tmp.x * 0.5 + 0.5) * shot.rect.w, y: shot.rect.y + (-tmp.y * 0.5 + 0.5) * shot.rect.h };
    },
    // 결승선 옆에서 찍는 사진(dataURL)
    photo(lat = 0) {
      const cam = new THREE.PerspectiveCamera(24, 2.4, 0.5, 600);
      const at = place(COURSE - 0.6, lat, new THREE.Vector3());
      cam.fov = 14;
      cam.updateProjectionMatrix();
      cam.position.copy(place(COURSE + 1.5, lat > 0 ? lat - 15 : lat + 15, new THREE.Vector3())).setY(2.4);
      cam.lookAt(at.x, 1.0, at.z);
      const W = innerWidth, H = innerHeight;
      const h = Math.min(H, Math.round(W / 2.4)), w = Math.round(h * 2.4);
      world.aim(at, 22, cam);
      renderer.shadowMap.autoUpdate = true;
      world.finishArch.visible = false;
      renderer.setScissorTest(true);
      renderer.setViewport(0, 0, w, h);
      renderer.setScissor(0, 0, w, h);
      renderer.render(scene, cam);
      const c = document.createElement('canvas');
      c.width = 1200; c.height = 500;
      const pr = renderer.getPixelRatio();
      c.getContext('2d').drawImage(canvas, 0, canvas.height - h * pr, w * pr, h * pr, 0, 0, 1200, 500);
      renderer.setScissorTest(false);
      world.finishArch.visible = true;
      return c.toDataURL('image/jpeg', 0.86);
    },
    resetCameras() { cams.forEach((c) => (c.init = false)); followed.clear(); fit.z = 0; },
    dispose(slot) { views.get(slot)?.dispose(); views.delete(slot); }
  };
}
