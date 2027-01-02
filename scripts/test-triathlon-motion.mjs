import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BackSide, Group, Mesh, Raycaster, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { advanceSwim, swimPose, runPose, stride, transitionLead } from '../public/triathlon/motion.mjs';
import { layoutLabels, layoutDots } from '../public/triathlon/labels.mjs';

// 브라우저의 import map을 로컬 three 설치 경로로 바꿔 같은 IK 리그와 말 클립을 검사합니다.
async function loadModule(file) {
  const resolve = path => new URL('../node_modules/three/'+path,import.meta.url).href;
  const src = readFileSync(new URL('../public/'+file,import.meta.url),'utf8')
    .replaceAll("from 'three'", "from '"+resolve('build/three.module.js')+"'")
    .replaceAll("from 'three/addons/", "from '"+resolve('examples/jsm/'));
  return import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'));
}
const { makeHuman } = await loadModule('common/human.js');
const { loadHorse } = await loadModule('triathlon/horse.js');
const { capShell, swimThumbPose } = await loadModule('triathlon/kit.js');

test('수영모가 두 얼굴 모델의 이마와 관자놀이 꼭짓점을 모두 덮습니다', async t=>{
  const glb = readFileSync(new URL('../public/common/portraits.glb',import.meta.url));
  const {scene} = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset,glb.byteOffset+glb.length),'');
  const cap = new Mesh(capShell());
  t.after(()=>{ cap.geometry.dispose(); cap.material.dispose(); });
  cap.material.side = BackSide;
  const ray = new Raycaster();
  for (const name of ['PortraitMLite','PortraitFLite']) {
    const position = scene.getObjectByName(name).geometry.attributes.position;
    let tested = 0;
    for (let i=0; i<position.count; i++) {
      const p = new Vector3().fromBufferAttribute(position,i);
      if (p.y<.025+.35*p.z) continue;
      ray.set(p,p.clone().normalize());
      const hit = ray.intersectObject(cap)[0];
      assert.ok(hit?.distance>.001, name+' 머리가 수영모를 뚫습니다');
      tested++;
    }
    assert.ok(tested>100);
  }
});

test('자유형은 한 번에 한 팔씩 젓고 같은 팔이 돌아오기까지 여섯 번 번갈아 발을 찹니다', t=>{
  const h = makeHuman({tier:'mid',seed:2,build:{age:'adult',height:1.74}});
  t.after(()=>h.dispose());
  const st = { phase:0, effort:1, kick:0, target:0, strokes:0, period:.8 };
  const pos = bone => h.bones[bone].getWorldPosition(new Vector3());
  const samplePose = (p,rig)=>swimPose(p,rig,st);
  const thumbs = { L:swimThumbPose(h,'L'), R:swimThumbPose(h,'R') };
  let last, lastKick, count = 0, highElbow = false, under = false, breath = false;
  for (let i=0; i<=192; i++) {
    const second = i>96;
    if (i) advanceSwim(st,{ strokes:second ? 2 : 1, lastStroke:second ? .8 : 0, v:2.2 },1/120,true);
    if (i===96) assert.ok(Math.abs(st.phase-.5)<1e-6);
    h.pose('idle',i/120,{samplePose});
    for (const sd of ['L','R']) {
      h.bones['thumb1'+sd].quaternion.copy(thumbs[sd]);
      const gap = pos('thumb3'+sd).distanceTo(pos('index1'+sd));
      assert.ok(gap>.022 && gap<.045, '엄지가 검지 옆을 벗어납니다');
    }
    const wrist = pos('handL'), elbow = pos('foreL');
    assert.ok(Math.hypot(...h.params.arms.L.wrist)<1.015);
    if (last) assert.ok(wrist.distanceTo(last)<.05,'손목이 한 프레임 사이에 튑니다');
    if (elbow.z<wrist.z-.14 && wrist.z<-.04) highElbow=true;
    if (wrist.z>.37) under=true;
    if (h.params.lookDir[0]<-.94) breath=true;
    const kick = pos('footL').z-pos('footR').z;
    if (Math.abs(kick)>.15 && Math.sign(kick)!==lastKick) {
      count++;
      lastKick=Math.sign(kick);
    }
    last=wrist;
  }
  assert.equal(count,6);
  assert.ok(highElbow && under && breath);
  assert.ok(Math.abs(st.phase-1)<1e-6);
  advanceSwim(st,{ strokes:0, lastStroke:-9, v:0 },1/60,false);
  assert.equal(st.phase,0);
});

test('조깅과 전력 질주에서 지면에 닿은 발볼, 팔꿈치 각도와 골반 움직임을 유지합니다', t=>{
  const h = makeHuman({tier:'mid',seed:2,build:{age:'adult',height:1.74}});
  t.after(()=>h.dispose());
  const pos = bone => h.bones[bone].getWorldPosition(new Vector3());
  for (const speed of [1.6,3.5,5.8,7,8.5]) {
    const step = stride(speed);
    const st = { runPhase:0, step };
    const samplePose = (p,rig)=>runPose(p,rig,st);
    let previous, contact = 0, hip, air = 0;
    for (let i=0; i<120; i++) {
      st.runPhase = i/120;
      h.root.position.z = step.distance*st.runPhase;
      h.pose('run',st.runPhase,{samplePose,instant:true});
      const { L, R } = h.params.feet;
      const toe = pos('toeL'), elbow = pos('foreL');
      const angle = pos('armL').sub(elbow).angleTo(pos('handL').sub(elbow))*180/Math.PI;
      assert.ok(angle>74 && angle<112);
      const knee = pos('shinL');
      const bend = pos('thighL').sub(knee).angleTo(pos('footL').sub(knee))*180/Math.PI;
      assert.ok(bend>39 && bend<163);
      if (L.lift>0 && R.lift>0) air++;
      if (L.lift===0 && L.pitch>=0) {
        if (previous) {
          assert.ok(previous.distanceTo(toe)<.001,'접지 중 발볼이 미끄러집니다');
          contact++;
        }
        previous=toe;
      }
      const y = pos('hips').y;
      if (hip) assert.ok(Math.abs(hip-y)<.009,'골반이 갑자기 내려갑니다');
      hip=y;
    }
    assert.ok(air>0 && contact>8);
  }
});

test('실제 말 모델은 질주 중 네 발이 교대로 접지하고 도약 후 다시 땅에 닿습니다', async t=>{
  const glb = readFileSync(new URL('../public/triathlon/assets/horse.glb',import.meta.url));
  if (!globalThis.ProgressEvent) {
    globalThis.ProgressEvent = class extends Event {};
    t.after(()=>{delete globalThis.ProgressEvent;});
  }
  const pack = await loadHorse('data:model/gltf-binary;base64,'+glb.toString('base64'));
  const horse = pack.make(1,'#4488ff');
  t.after(()=>horse.dispose());
  const path = new Group();
  path.add(horse.root);
  const dt = 1/120, speed = 7;
  const strikes = [0,0,0,0], previous = [];
  let planted = 0, slip = 0, suspended = 0;
  for (let frame=0; frame<480; frame++) {
    path.position.z += speed*dt;
    horse.update(dt,speed,-1);
    if (frame<120) continue;
    const floor = Math.min(...horse.hooves.map(h=>h.point.y));
    assert.ok(floor>.005 && floor<.25);
    if (floor>.08) suspended++;
    horse.hooves.forEach(({point,landed},i)=>{
      if (landed) strikes[i]++;
      if (point.y<.035 && previous[i]?.y<.035) {
        slip += Math.abs(point.z-previous[i].z);
        planted++;
      }
      previous[i]=point.clone();
    });
  }
  assert.ok(strikes.every(n=>n>=5 && n<=8));
  assert.ok(suspended>40 && planted>180);
  assert.ok(slip/planted < speed*dt*.1);
  let clearance = 0;
  for (let frame=0; frame<=102; frame++) {
    path.position.z += speed*dt;
    horse.update(dt,speed,frame*dt);
    clearance = Math.max(clearance,Math.min(...horse.hooves.map(h=>h.point.y)));
  }
  assert.ok(clearance>1 && clearance<1.36);
  assert.ok(horse.hooves.some(h=>h.point.y<.045));
});

test('갈아타기 직후 천천히 출발해도 뒤로 밀리지 않습니다', ()=>{
  for (const lead of [8,4]) {
    let previous = lead;
    for (let i=1; i<=600; i++) {
      const distance = i/10;
      const visual = distance+transitionLead(distance,lead);
      assert.ok(visual>previous);
      previous = visual;
    }
    assert.equal(previous,60);
  }
});

test('열 명이 같은 위치에 몰려도 큰 화면 이름과 지도 배번이 겹치지 않습니다', ()=>{
  const tags = Array.from({length:10},(_,i)=>({ x:672+i*3, y:371+i*2, w:95, h:27 }));
  layoutLabels(tags,{ x:0, y:0, w:1280, h:720 });
  for (let i=0; i<tags.length; i++) for (const other of tags.slice(i+1)) {
    const tag = tags[i];
    assert.ok(Math.abs(tag.cx-other.cx)>=95 || Math.abs(tag.bottom-other.bottom)>=27);
  }
  for (const x of [0,447,940]) {
    const dots = Array.from({length:10},()=>({x}));
    layoutDots(dots,940);
    assert.ok(dots[0].cx>=0 && dots.at(-1).cx<=940);
    assert.ok(dots.every((d,i)=>!i || d.cx-dots[i-1].cx>=22));
  }
});
