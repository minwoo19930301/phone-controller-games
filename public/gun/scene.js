// 좀비 건 아케이드 장면: 렌더러·안개·조명, 카메라(1인칭, 레일 위), 파티클(피·불꽃), 바닥/벽에 남는 얼룩.
// 구역마다 안개 색과 조명 분위기가 카메라 위치에 따라 부드럽게 바뀝니다.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { muzzleGain } from './feedback.mjs';
import { makeWorld, STAGE_Z, splatTexture, makeZombie, makeMedkit, warmZombies, setZombieIdle, zombieLodStats } from './models.js';

export { STAGE_Z };

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// 구역별 분위기(구역 이름 순서: 거리, 쇼핑몰, 주차장)
const MOODS = [
  { fog: '#354c54', dens: 0.029, hemiSky: '#a6c8d8', hemiGround: '#393127', hemi: 0.65, moon: 0.85, spot: 5.7, exp: 1.12, env: 0.14 },
  { fog: '#263935', dens: 0.036, hemiSky: '#9fc4bd', hemiGround: '#382f29', hemi: 0.49, moon: 0.0, spot: 6.5, exp: 1.09, env: 0.19 },
  { fog: '#453831', dens: 0.037, hemiSky: '#9daeb7', hemiGround: '#352519', hemi: 0.45, moon: 0.0, spot: 6.5, exp: 1.05, env: 0.14 }
];
const _c1 = new THREE.Color();
const _c2 = new THREE.Color();

// 점 하나짜리 파티클 묶음(색·크기·투명도가 입자마다 다름)
function makeParticles(max, additive) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(max * 3);
  const col = new Float32Array(max * 4);
  const size = new Float32Array(max);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('pcol', new THREE.BufferAttribute(col, 4));
  geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { uScale: { value: 600 } },
    vertexShader: `
      attribute vec4 pcol; attribute float size; varying vec4 vC; uniform float uScale;
      void main() {
        vC = pcol;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = size * uScale / max(0.1, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec4 vC;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        if (d > 1.0) discard;
        float a = smoothstep(1.0, 0.35, d) * vC.a;
        gl_FragColor = vec4(vC.rgb, a);
      }`
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  const vel = new Float32Array(max * 3);
  const life = new Float32Array(max);
  const maxLife = new Float32Array(max);
  const grav = new Float32Array(max);
  const base = new Float32Array(max * 3);
  const sz0 = new Float32Array(max);
  let head = 0;
  const _col = new THREE.Color();
  return {
    points, mat,
    emit(p, n, o = {}) {
      const c1 = new THREE.Color(o.color || '#ffffff');
      const c2 = new THREE.Color(o.color2 || o.color || '#ffffff');
      for (let k = 0; k < n; k++) {
        const i = head;
        head = (head + 1) % max;
        pos[i * 3] = p.x;
        pos[i * 3 + 1] = p.y;
        pos[i * 3 + 2] = p.z;
        // 방향 + 퍼짐
        let dx = Math.random() * 2 - 1;
        let dy = Math.random() * 2 - 1;
        let dz = Math.random() * 2 - 1;
        const l = Math.hypot(dx, dy, dz) || 1;
        dx /= l; dy /= l; dz /= l;
        if (o.dir) {
          const cone = o.cone ?? 0.6;
          dx = o.dir.x + dx * cone;
          dy = o.dir.y + dy * cone;
          dz = o.dir.z + dz * cone;
        }
        const sp = (o.speed || 3) * (0.4 + Math.random() * 0.8);
        vel[i * 3] = dx * sp;
        vel[i * 3 + 1] = dy * sp + (o.up || 0);
        vel[i * 3 + 2] = dz * sp;
        life[i] = maxLife[i] = (o.life || 0.6) * (0.6 + Math.random() * 0.7);
        grav[i] = o.gravity ?? 6;
        sz0[i] = (o.size || 0.06) * (0.6 + Math.random() * 0.8);
        _col.copy(c1).lerp(c2, Math.random()).multiplyScalar(o.hot || 1);
        base[i * 3] = _col.r; base[i * 3 + 1] = _col.g; base[i * 3 + 2] = _col.b;
      }
    },
    update(dt) {
      for (let i = 0; i < max; i++) {
        if (life[i] <= 0) {
          size[i] = 0;
          col[i * 4 + 3] = 0;
          continue;
        }
        life[i] -= dt;
        vel[i * 3 + 1] -= grav[i] * dt;
        pos[i * 3] += vel[i * 3] * dt;
        pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
        pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        if (pos[i * 3 + 1] < 0.03) {
          pos[i * 3 + 1] = 0.03;
          vel[i * 3 + 1] *= -0.2;
          vel[i * 3] *= 0.6;
          vel[i * 3 + 2] *= 0.6;
        }
        const u = clamp(life[i] / maxLife[i], 0, 1);
        col[i * 4] = base[i * 3];
        col[i * 4 + 1] = base[i * 3 + 1];
        col[i * 4 + 2] = base[i * 3 + 2];
        col[i * 4 + 3] = Math.min(1, u * 1.6);
        size[i] = sz0[i] * (additive ? u : 0.5 + 0.5 * u);
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.pcol.needsUpdate = true;
      geo.attributes.size.needsUpdate = true;
    }
  };
}

// Beyond the mall entrance a single painted layer carries the distant
// rooftops. It fades out before the camera gets close to the buildings.
function skyline() {
  const canvas = document.createElement('canvas');
  canvas.width = 1536;
  canvas.height = 768;
  const ctx=canvas.getContext('2d');
  let seed=47301;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
  const sky=ctx.createLinearGradient(0,0,0,canvas.height);
  sky.addColorStop(0,'#102330');
  sky.addColorStop(.58,'#36505a');
  sky.addColorStop(1,'#6d7a79');
  ctx.fillStyle=sky;
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.save();
  ctx.scale(1,.39);
  for (let i=0;i<160;i++) {
    const x=random()*canvas.width, y=random()*canvas.height*2, r=36+random()*236;
    const cloud=ctx.createRadialGradient(x,y,0,x,y,r);
    cloud.addColorStop(0,i%2?'#0b111a2b':'#b6c0b316');
    cloud.addColorStop(1,'#222b3100');
    ctx.fillStyle=cloud;
    ctx.fillRect(x-r,y-r,2*r,2*r);
  }
  ctx.restore();
  for (let layer=0;layer<2;layer++) {
    for (let x=-20; x<canvas.width;) {
      const w=42+random()*113,top=canvas.height-107-random()*(layer?150:295);
      ctx.fillStyle=layer?'#263941':'#344950';
      ctx.fillRect(x,top,w,canvas.height-top);
      ctx.fillRect(x+.15*w,top-12,.42*w,13);
      ctx.fillRect(x+.24*w,top-38,2,40);
      ctx.fillStyle='#ea9474';
      ctx.fillRect(x+.24*w,top-40,3,3);
      for (let row=top+10;row<canvas.height;row+=13) {
        for (let col=x+4;col<x+w-8;col+=9) {
          ctx.fillStyle=random()<.096?'#e5c28d81':'#11263775';
          ctx.fillRect(col,row,6,6);
        }
      }
      x+=w+random()*33;
    }
  }
  const haze=ctx.createLinearGradient(0,325,0,610);
  haze.addColorStop(0,'#354c5400');haze.addColorStop(1,MOODS[0].fog);
  ctx.fillStyle=haze;ctx.fillRect(0,0,canvas.width,canvas.height);
  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace;
  const backdrop=new THREE.Mesh(new THREE.PlaneGeometry(172,86),
    new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false,toneMapped:false,fog:false}));
  backdrop.position.set(0,43,STAGE_Z[1]-4);
  backdrop.renderOrder=-1;
  return backdrop;
}

// One camera-facing quad batch for the lamps. Keep their glow behind the
// scenery and attenuate it with distance, without a full-screen bloom pass.
function streetGlow(sources) {
  const vertices = [], uv = [], colors = [], angles = [], indices = [];
  for (const light of sources) {
    const street = light.z > STAGE_Z[1] + 6;
    const fire = light.y < 2;
    const width = fire ? 2.6 : street ? 3.8 : 4.1;
    const height = fire ? 2.9 : street ? 5.2 : 2.1;
    const base = vertices.length / 3;
    const col = new THREE.Color(light.color);
    for (const [u,v] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
      vertices.push(light.x, fire ? 1.28 : light.y + .51, light.z);
      uv.push(u,v);
      colors.push(col.r,col.g,col.b);
      angles.push(width,height,fire ? .26 : .19,light.flicker);
    }
    indices.push(base,base+1,base+2,base,base+2,base+3);
  }
  const geo = new THREE.BufferGeometry();
  for (const [name,data,n] of [['position',vertices,3],['uv',uv,2],['tint',colors,3],['scale',angles,4]]) {
    geo.setAttribute(name,new THREE.Float32BufferAttribute(data,n));
  }
  geo.setIndex(indices);
  const material = new THREE.ShaderMaterial({
    transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,
    uniforms:{time:{value:0}},
    vertexShader:`
      attribute vec3 tint; attribute vec4 scale; uniform float time;
      varying vec3 light; varying vec2 pt;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        float dim=(1.-smoothstep(10.,42.,-p.z))*smoothstep(1.,4.,-p.z);
        float shimmer=1.+scale.w*.4*sin(14.*time+position.z);
        light=tint*dim*shimmer*scale.z;
        pt=uv; p.xy+=uv*scale.xy;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying vec3 light; varying vec2 pt;
      void main(){
        float d=length(pt);
        float cone=1.-smoothstep(.01,.14+.34*max(0.,-pt.y),abs(pt.x));
        float fog=cone*smoothstep(.0,.12,-pt.y)*(1.-smoothstep(.0,.94,-pt.y));
        float glare=exp(-5.*d)+1.7*exp(-22.*d);
        gl_FragColor=vec4(light*(glare+.23*fog),1.);
      }`
  });
  return new THREE.Mesh(geo,material);
}

// Fine streaks stay in world space as the camera travels along the street.
// The loop runs on the GPU and ends at the mall entrance.
function drizzle() {
  const geometry = new THREE.BufferGeometry();
  const lines = [];
  for (let i=0;i<1450;i++) {
    const x=Math.random()*15-7.5, y=Math.random()*11, z=Math.random()*24;
    lines.push(x,y,z,x,y,z);
  }
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(lines,3));
  const material = new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{time:{value:0},entrance:{value:STAGE_Z[1]}},
    vertexShader:`
      uniform float time,entrance;
      varying float opacity;
      void main(){
        vec3 p=position;
        float tip=float(gl_VertexID%2);
        p.z=cameraPosition.z-mod(cameraPosition.z-p.z,24.);
        p.y=mod(p.y-time*(8.+.85*fract(p.x)),11.);
        p.x+=.12*p.y;
        p.xy+=vec2(.019,.16)*tip;
        vec4 v=modelViewMatrix*vec4(p,1.);
        opacity=(.026+.12*tip)*smoothstep(1.,4.,-v.z)*(1.-smoothstep(9.,22.,-v.z));
        opacity*=smoothstep(entrance,entrance+2.,p.z);
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader:`
      varying float opacity;
      void main(){gl_FragColor=vec4(.74,.82,.88,opacity);}`
  });
  const rain = new THREE.LineSegments(geometry,material);
  rain.frustumCulled = false;
  return rain;
}

export function createScene(cv) {
  const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: 'high-performance' });
  // 화질: ?q=low 면 픽셀 배율 1. 그 밖에는 느린 프레임이 3초 넘게 이어지면 스스로 1 로 내립니다(update 참고).
  const lowQ = new URLSearchParams(location.search).get('q') === 'low';
  const maxPr = lowQ ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(maxPr);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(MOODS[0].fog);
  scene.fog = new THREE.FogExp2(MOODS[0].fog, MOODS[0].dens);

  // 반사용 환경 지도(방 모양 빛). 밤 분위기를 지키려고 세기는 낮게, 구역마다 조금씩 다르게.
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = MOODS[0].env;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 140);
  scene.add(camera);

  // ---------- 조명 ----------
  const hemi = new THREE.HemisphereLight(MOODS[0].hemiSky, MOODS[0].hemiGround, MOODS[0].hemi);
  scene.add(hemi);
  const moon = new THREE.DirectionalLight('#c0e0ee', MOODS[0].moon);
  moon.position.set(-8, 20, -14);
  scene.add(moon);
  // 카메라에 붙은 손전등: 정면의 좀비가 어둠 속에서도 보이게
  // 손전등. 감쇠를 0.7 로 낮춰 코앞(물기 거리 1.7m)의 좀비가 하얗게 타지 않게 하고, 8m 앞 밝기는 예전(감쇠 1, 세기 14)과 같게 맞췄습니다.
  const flash = new THREE.SpotLight('#fff1d6', MOODS[0].spot, 40, 0.6, 0.65, 0.7);
  flash.position.set(0.15, -0.1, 0);
  flash.target.position.set(0, 0.1, -10);
  camera.add(flash, flash.target);
  // 총구 광원은 하나만 유지한다. 발사한 사람의 화면 아래 자리에서 비춘다.
  const muzzle = new THREE.PointLight('#ffffff', 0, 16, 2);
  const powder = new THREE.Color('#ffd698');
  camera.add(muzzle);

  const world = makeWorld();
  const backdrop = skyline();
  const halos = streetGlow(world.lights);
  const rain = lowQ ? null : drizzle();
  if (rain) scene.add(rain);
  scene.add(world.group, halos, backdrop);
  // 길가 조명은 점광원 몇 개를 돌려 씁니다(셰이더가 다시 만들어지지 않게 개수를 고정).
  const POOL = 6;
  const lightPool = [];
  for (let i = 0; i < POOL; i++) {
    const l = new THREE.PointLight('#ffffff', 0, 20, 2);
    scene.add(l);
    lightPool.push(l);
  }
  const srcs = world.lights.sort((a, b) => b.z - a.z);
  srcs.forEach((s, i) => { s.slot = i % POOL; s.cur = 0; s.ph = Math.random() * 100; });

  // ---------- 효과 ----------
  const blood = makeParticles(1400, false);
  const sparks = makeParticles(700, true);
  scene.add(blood.points, sparks.points);

  // 얼룩: 맞은 자리(쏜 사람 색)와 쓰러진 자리 바닥
  const splatTex = splatTexture();
  const splatGeo = new THREE.PlaneGeometry(1, 1);
  const splats = [];
  for (let i = 0; i < 90; i++) {
    const m = new THREE.Mesh(splatGeo, new THREE.MeshBasicMaterial({ map: splatTex, transparent: true, depthWrite: false, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.visible = false;
    scene.add(m);
    splats.push({ m, life: 0, max: 1 });
  }
  let splatHead = 0;
  function splat(pos, color, size, flat, life = 1.6) {
    const s = splats[splatHead];
    splatHead = (splatHead + 1) % splats.length;
    s.life = s.max = life;
    s.m.visible = true;
    s.m.material.color.set(color).lerp(_c2.set('#6a0a10'), 0.18);
    s.m.scale.setScalar(size);
    s.m.position.copy(pos);
    if (flat) {
      s.m.rotation.set(-Math.PI / 2, 0, Math.random() * 6.28);
      s.m.position.y = 0.035;
    } else {
      s.m.lookAt(camera.position);
      s.m.rotateZ(Math.random() * 6.28);
      s.m.position.lerp(camera.position, 0.03);
    }
  }

  const fires = world.group.userData.fireCones || [];
  const mood = { i: 0 };

  // 좀비 셰이더·얼굴 질감을 미리 만들어 첫 웨이브에서 멈칫하지 않게
  warmZombies(renderer, scene, camera);

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    blood.mat.uniforms.uScale.value = sparks.mat.uniforms.uScale.value = (h * renderer.getPixelRatio()) / (2 * Math.tan((camera.fov * Math.PI) / 360));
  }
  window.addEventListener('resize', resize);
  resize();

  let muzzleAge = Infinity;
  function muzzleFlash(color, origin) {
    const h = Math.tan(camera.fov * Math.PI / 360);
    muzzle.position.set((origin * 2 - 1) * h * camera.aspect, -h, -1);
    muzzle.color.set(color).lerp(powder, 0.76);
    muzzleAge = 0;
  }

  // 카메라 z 로 분위기를 섞습니다.
  function applyMood(z) {
    let a = 0;
    if (z > STAGE_Z[1] + 4) a = 0;
    else if (z > STAGE_Z[2] + 4) a = 1;
    else a = 2;
    mood.i = a;
    // 경계 근처에서 섞기
    const blendLen = 10;
    let m0 = MOODS[a];
    let m1 = MOODS[a];
    let t = 0;
    if (a === 0 && z < STAGE_Z[1] + blendLen) {
      m1 = MOODS[1]; t = clamp((STAGE_Z[1] + blendLen - z) / blendLen, 0, 1);
    } else if (a === 1 && z < STAGE_Z[2] + blendLen) {
      m1 = MOODS[2]; t = clamp((STAGE_Z[2] + blendLen - z) / blendLen, 0, 1);
    }
    _c1.set(m0.fog).lerp(_c2.set(m1.fog), t);
    scene.fog.color.copy(_c1);
    scene.background.copy(_c1);
    scene.fog.density = m0.dens + (m1.dens - m0.dens) * t;
    hemi.color.set(m0.hemiSky).lerp(_c2.set(m1.hemiSky), t);
    hemi.groundColor.set(m0.hemiGround).lerp(_c2.set(m1.hemiGround), t);
    hemi.intensity = m0.hemi + (m1.hemi - m0.hemi) * t;
    moon.intensity = m0.moon + (m1.moon - m0.moon) * t;
    flash.intensity = m0.spot + (m1.spot - m0.spot) * t;
    renderer.toneMappingExposure = m0.exp + (m1.exp - m0.exp) * t;
    scene.environmentIntensity = m0.env + (m1.env - m0.env) * t;
  }

  let clock = 0;
  let slowT = 0;
  function update(dt, camZ) {
    clock += dt;
    // 노트북에서 버거우면(프레임 24ms 넘게 3초) 픽셀 배율을 1 로 내려 그리는 양을 줄입니다.
    if (dt > 0.024 && dt < 0.25) slowT += dt;
    else slowT = Math.max(0, slowT - dt * 0.5);
    if (slowT > 3 && renderer.getPixelRatio() > 1) {
      renderer.setPixelRatio(1);
      resize();
      slowT = 0;
    }
    applyMood(camZ);
    backdrop.material.opacity = THREE.MathUtils.smoothstep(camZ,-52,-21);
    backdrop.visible = backdrop.material.opacity > 0;
    halos.material.uniforms.time.value = clock;
    if (rain) {
      rain.visible = camZ > STAGE_Z[1];
      rain.material.uniforms.time.value = clock;
    }
    // 길가 조명 배정
    for (const s of srcs) {
      const inRange = s.z < camZ + 8 && s.z > camZ - 46;
      const f = 1 - s.flicker * (0.5 + 0.5 * Math.sin(clock * 17 + s.ph) * Math.sin(clock * 5.3 + s.ph * 2)) * (Math.sin(clock * 3.1 + s.ph) > 0.5 ? 1 : 0.25);
      const target = inRange ? s.intensity * Math.max(0.05, f) : 0;
      s.cur += (target - s.cur) * Math.min(1, dt * 8);
      const l = lightPool[s.slot];
      if (inRange || s.cur > 0.5) {
        // 같은 슬롯을 쓰는 다른 광원이 이미 켜져 있으면 가까운 쪽이 이깁니다.
        if (!l.userData.src || l.userData.src === s || Math.abs(l.userData.src.z - camZ) > Math.abs(s.z - camZ) || l.userData.src.cur < 1) {
          l.userData.src = s;
          l.position.set(s.x, s.y, s.z);
          l.color.set(s.color);
          l.intensity = s.cur;
        }
      } else if (l.userData.src === s) {
        l.intensity = 0;
        l.userData.src = null;
      }
    }
    for (const f of fires) {
      f.scale.y = 0.55 + 0.25 * Math.sin(clock * 14 + f.position.x) + Math.random() * 0.1;
      f.scale.x = f.scale.z = 0.24 + Math.random() * 0.05;
    }
    if (muzzleAge !== Infinity) {
      muzzle.intensity = 13 * muzzleGain(muzzleAge);
      muzzleAge = muzzle.intensity > 0 ? muzzleAge + dt : Infinity;
    }
    blood.update(dt);
    sparks.update(dt);
    for (const s of splats) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.m.visible = false;
        continue;
      }
      const u = s.life / s.max;
      s.m.material.opacity = Math.min(1, u * 2.2) * 0.9;
    }
  }

  return {
    renderer, scene, camera, world, blood, sparks, splat, muzzleFlash, update, resize,
    render: () => renderer.render(scene, camera),
    makeZombie, makeMedkit,
    // 가까운 좀비용 hero 대역은 한가할 때(대기실·결과)만 만듭니다
    zombieIdle: setZombieIdle, zombieLod: zombieLodStats,
    add: (o) => scene.add(o),
    remove: (o) => scene.remove(o)
  };
}
