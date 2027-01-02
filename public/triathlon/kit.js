// 선수별 배번과 원단 무늬를 리그의 바인드 좌표에 입혀 자세가 바뀌어도 옷과 함께 움직입니다.
import * as THREE from 'three';

function raceBib(number) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 176;
  const g = c.getContext('2d');
  g.fillStyle = '#f6f6ea'; g.fillRect(0,0,256,176);
  g.fillStyle = '#1a3143'; g.fillRect(0,0,256,37);
  g.textAlign = 'center';
  g.fillStyle = '#d1fc39'; g.font = '24px Anton'; g.fillText('ALPINE TRI',128,29);
  g.fillStyle = '#0b1724'; g.font = '118px Anton';
  g.fillText(String(number).padStart(2, '0'),128,160);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

// 공용 얼굴의 입술색이 붉어서 남자 선수는 립스틱처럼 보입니다. 피부색 쪽으로 눌러 줍니다.
function naturalLips(h) {
  if (['bun','ponytail','long'].includes(h.spec.hairStyle)) return;
  const head = h.socket('head').getObjectByName('Blender portrait');
  const m = head?.children[0]?.material;
  if (!m) return;
  const base = m.onBeforeCompile;
  m.onBeforeCompile = (sh, renderer) => {
    base(sh, renderer);
    sh.uniforms.lipSkin = { value: new THREE.Color(h.spec.skin) };
    sh.fragmentShader = 'uniform vec3 lipSkin;\n' + sh.fragmentShader.replace('if(id==4.||id==5.){',
      'if(id==3.)diffuseColor.rgb=mix(diffuseColor.rgb,lipSkin*vec3(.86,.7,.66),.6);\n      if(id==4.||id==5.){');
  };
  m.customProgramCacheKey = () => 'tri-face';
}

export function racingKit(h, kind, info) {
  naturalLips(h);
  const mats = Array.isArray(h.skin.material) ? h.skin.material : [h.skin.material];
  const index = mats.findIndex(m => !m.map);
  const m = mats[index].clone();
  if (Array.isArray(h.skin.material)) mats[index] = m;
  else h.skin.material = m;
  const bib = kind === 'run' ? raceBib(Math.abs(info.slot)) : null;
  m.roughness = kind === 'swim' ? .38 : .73;
  m.customProgramCacheKey = () => 'tri-kit-' + kind;
  m.onBeforeCompile = sh => {
    sh.uniforms.jersey = {value:new THREE.Color(info.color)};
    if (bib) sh.uniforms.bib = {value:bib};
    if (kind === 'swim') sh.uniforms.skinTint = { value:new THREE.Color(h.spec.skin) };
    sh.vertexShader = 'varying vec3 kitPos;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nkitPos = position;');
    if (kind === 'swim') {
      sh.vertexShader = sh.vertexShader.replace('kitPos = position;', `
        kitPos = position;
        // 수영할 때는 발끝과 뒤꿈치를 좁히고 발바닥의 아치를 드러냅니다.
        if (position.y < .105) {
          float side = sign(position.x);
          float toe = smoothstep(.112,.208,position.z);
          transformed.x -= .009*side*toe;
          transformed.y += .011*exp(-pow(abs(position.z-.025)*21.,2.))*(1.-smoothstep(.02,.1,position.y));
          transformed.z *= .91+.09*smoothstep(.055,.1,position.y);
        }`);
    }
    sh.fragmentShader = `
      varying vec3 kitPos;
      uniform vec3 jersey;
      ${kind === 'swim' ? 'uniform vec3 skinTint;' : ''}
      ${bib ? 'uniform sampler2D bib;' : ''}
    ` + sh.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec3 p = kitPos;
      vec3 navy = vec3(.006,.014,.03);
      // 공용 인물 모델의 옷 주름은 꼭짓점 밝기를 약 8% 바꿉니다.
      bool top = p.y>.85 && distance(vColor,jersey) < .09*length(jersey);
      if (top) {
        float edge = abs(p.x) + .11*(1.25-p.y);
        float side = smoothstep(.098,.146,edge);
        float trim = 1.-smoothstep(.002,.008,abs(edge-.113));
        float stripe = smoothstep(.003,.008,p.y-.96-.24*p.x);
        vec3 tint = mix(jersey*.42,jersey,stripe);
        tint = mix(tint,navy,side*.84);
        tint = mix(tint,vec3(.93,.96,.98),trim*.92);
        if (abs(p.x) > .183) {
          float band = step(.016,abs(p.y-1.29));
          tint = mix(vec3(.95),jersey,band);
        }
        float rib = sin(p.y*122.+sin(p.x*27.+p.z*12.));
        float seam = smoothstep(.0004,.003,abs(edge-.108));
        tint *= (.97+rib*.054)*(.73+.27*seam);
        diffuseColor.rgb = tint;
        ${bib ? `
        vec2 q = vec2(p.x, p.y-1.207) / vec2(.217,.158) + .5;
        if (p.z > .03 && min(q.x,q.y)>0. && max(q.x,q.y)<1.) diffuseColor.rgb = texture2D(bib,q).rgb;
        ` : ''}
      }
      ${kind === 'swim' ? `
      if (p.y < .145) {
        float sole = 1.-smoothstep(.008,.058,p.y);
        diffuseColor.rgb = skinTint * mix(vec3(1.),vec3(.97,.84,.86),sole);
      }
      ` : ''}
      ${kind === 'ride' ? `
      if (p.y < .446) {
        float shine = .82+.26*sin(p.y*97.+p.z*48.);
        diffuseColor.rgb = p.y > .417 ? vec3(.19,.077,.028) : vec3(.032,.017,.012)*shine;
      }
      ` : ''}
      ${kind === 'run' ? `
      if (p.y < .114 && p.y > .036) {
        float swoop = 1.-smoothstep(.002,.006,abs(p.y-.052-.22*p.z));
        diffuseColor.rgb = mix(mix(jersey,navy,.1),vec3(.86,.91,.96),swoop);
      }
      if (p.y < .036 && p.y > .009) diffuseColor.rgb = vec3(.95,.94,.88);
      if (p.y < .82 && p.y>.59 && abs(p.x)>.157) diffuseColor.rgb = jersey;
      ` : ''}
    `);
  };
  const dispose = h.dispose;
  h.dispose = () => { m.dispose(); bib?.dispose(); dispose(); };
}

// 수영모의 이마 쪽은 위로, 목덜미 쪽은 아래로 내리고 끝단을 안으로 접습니다.
// 머리 전체를 기울이면 관자놀이가 모자를 뚫기 때문에 테두리의 위도만 바꿉니다.
export function capShell() {
  const geo = new THREE.SphereGeometry(1,32,17,-Math.PI/2);
  const { position, uv } = geo.attributes;
  for (let i=0; i<position.count; i++) {
    const phi = (uv.getX(i)*2-.5)*Math.PI;
    const edge = uv.getY(i)===0;
    const t = Math.min(1,(1-uv.getY(i))*17/16);
    const theta = t*(Math.PI/2-.29*Math.sin(phi));
    const y = Math.cos(theta);
    const r = Math.sin(theta)*(1+.2*y*y)*(edge ? .82 : 1);
    position.setXYZ(i,-.091*r*Math.cos(phi),.011+.114*y-(edge ? .002 : 0),.107*r*Math.sin(phi)-.003);
  }
  geo.computeVertexNormals();
  return geo;
}

export function swimCap(h, info) {
  const cap = new THREE.Group();
  const portrait = h.socket('head').getObjectByName('Blender portrait');
  if (portrait) {
    cap.scale.copy(portrait.scale);
    cap.position.copy(portrait.position);
  } else cap.scale.setScalar(h.spec.S.headS);
  const c = document.createElement('canvas');
  c.width = 512; c.height = 192;
  const g = c.getContext('2d');
  g.fillStyle = info.color; g.fillRect(0,0,c.width,c.height);
  const bright = new THREE.Color(info.color).g>.48;
  g.fillStyle = bright ? '#172340' : '#fafafa';
  g.fillRect(0,164,512,4);
  g.fillRect(0,171,512,2);
  g.textAlign = 'center';
  g.font = '64px Anton';
  for (const x of [128,384]) g.fillText(String(Math.abs(info.slot)).padStart(2,'0'),x,142);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const dome = new THREE.Mesh(capShell(),new THREE.MeshStandardMaterial({ map, roughness:.37 }));
  const rubber = new THREE.MeshStandardMaterial({color:'#071322', roughness:.52});
  const strap = new THREE.Mesh(new THREE.TorusGeometry(.092,.005,6,32,2*Math.PI-1.28),rubber);
  strap.geometry.rotateZ(Math.PI/2+.64);
  strap.rotation.x = Math.PI/2;
  strap.position.set(0,.01,-.005);
  strap.scale.y = 1.17;
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(.027,.007,.009),rubber);
  bridge.position.set(0,.008,.104);
  const lensMaterial = new THREE.MeshStandardMaterial({color:'#13435b',roughness:.15,metalness:.42});
  for (const side of [-1,1]) {
    const lens = new THREE.Mesh(new THREE.SphereGeometry(.031,16,10),lensMaterial);
    lens.scale.set(1,.68,.49);
    lens.position.set(.033*side,.008,.091);
    lens.rotation.y=side*.34;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(.03,.004,6,20),rubber);
    rim.scale.y=.69;
    rim.position.copy(lens.position);
    rim.rotation.y=lens.rotation.y;
    cap.add(lens,rim);
  }
  cap.add(dome,strap,bridge);
  return cap;
}

// 공용 손의 벌어진 엄지를 검지 옆으로 모읍니다. 손목의 회전과 무관하게
// 바인드 자세의 두 마디 방향을 쓰므로 왼손과 오른손에 같은 계산을 씁니다.
export function swimThumbPose(h, sd) {
  const thumb = h.bones['thumb2'+sd].position.clone().normalize();
  const middle = h.bones['middle2'+sd].position.clone().normalize();
  const target = thumb.clone().lerp(middle,.61).normalize();
  return new THREE.Quaternion().setFromUnitVectors(thumb,target);
}

// 부드러운 접지 그림자. 동적 그림자를 끈 환경에서도 발과 지면의 거리를 읽을 수 있습니다.
const plane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
let contactMap;
export function contactShadow() {
  if (!contactMap) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    const fade = g.createRadialGradient(64,64,1,64,64,64);
    fade.addColorStop(0,'#100b0b'); fade.addColorStop(.44,'#100b0b80'); fade.addColorStop(1,'#100b0b00');
    g.fillStyle = fade; g.fillRect(0,0,128,128);
    contactMap = new THREE.CanvasTexture(c);
  }
  const m = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({map:contactMap,transparent:true,depthWrite:false}));
  m.position.y = .039;
  m.renderOrder = 2;
  return m;
}
