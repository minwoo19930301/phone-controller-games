// Shared geometry for the village and the unoccupied lobby backdrop.
import * as THREE from 'three';

const box = new THREE.BoxGeometry();
const gable = box.clone();
const vertices = gable.attributes.position;
for (let i = 0; i < vertices.count; i++) {
  if (vertices.getY(i) > 0) vertices.setX(i, 0);
}
gable.computeVertexNormals();

function blocks(parent, material, parts, geometry = box) {
  const mesh = new THREE.InstancedMesh(geometry, material, parts.length);
  const form = new THREE.Object3D();
  parts.forEach(([x,y,z,w,h,d,tilt=0,turn=0,tint], i) => {
    form.position.set(x, y, z);
    form.scale.set(w, h, d);
    form.rotation.set(0, turn, tilt, 'YXZ');
    form.updateMatrix();
    mesh.setMatrixAt(i, form.matrix);
    if (tint !== undefined) mesh.setColorAt(i, new THREE.Color(tint));
  });
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function tiles() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const g = canvas.getContext('2d');
  g.fillStyle = '#474341';
  g.fillRect(0, 0, 512, 512);
  for (let row=0; row<9; row++) {
    const x = row*64-8;
    for (let i=-1; i<12; i++) {
      const y = (i+(row%2)*.5)*512/12;
      const shade = 179 + Math.round(27*Math.sin(i*77+row*23));
      const gradient = g.createLinearGradient(x, 0, x+62, 0);
      gradient.addColorStop(0, '#6b6663');
      gradient.addColorStop(.64, 'rgb('+shade+','+shade+','+shade+')');
      gradient.addColorStop(1, '#dfdcd6');
      g.fillStyle = gradient;
      g.beginPath();
      if (g.roundRect) g.roundRect(x, y, 62, 41, 4);
      else g.rect(x, y, 62, 41);
      g.fill();
    }
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function cottageFactory(oak, plaster) {
  const walls = new THREE.MeshStandardMaterial({ color: 0xffe4bb, ...plaster });
  const timber = new THREE.MeshStandardMaterial({ color: 0x905c43, ...oak });
  const tile = tiles();
  const beams = [
    [0,2.04,0,3.45,.17,2.91], [0,.14,0,3.18,.28,2.79],
    [0,.87,1.34,.69,1.45,.1], [0,1.65,1.37,.96,.12,.15],
    [0,3.31,0,.13,.12,3.28], [.93,3.33,-.52,.47,.13,.5],
  ];
  const glass = [[0,1.28,1.4,.19,.19,.04,Math.PI/4]];
  const roof = [];
  for(const sign of [-1,1]) {
    roof.push([sign*.9,2.62,0,2.29,.14,3.23,-sign*.635]);
    beams.push([sign*.4,.92,1.36,.11,1.53,.16], [sign*1.49,1.1,0,.13,2.09,.16]);
    glass.push([sign*1.51,1.2,-.57,.05,.68,.55], [sign*1.51,1.2,.57,.05,.68,.55]);
    for(const side of [-1,1]) {
      beams.push([sign*1.49,1.09,side*1.31,.13,2.03,.14],
                 [sign*.9,2.57,side*1.59,2.32,.14,.11,-sign*.635],
                 [sign*.48,2.42,side*1.34,.08,.8,.12],
                 [sign*1.55,1.2,side*.57,.06,.73,.045],
                 [sign*1.55,1.28,side*.57,.06,.05,.64],
                 [sign*1.54,.85,side*.57,.18,.08,.7]);
      const x = sign*.95;
      const z = side*1.37;
      glass.push([x,1.23,side*1.32,.62,.75,.06]);
      beams.push([x,1.23,z,.05,.76,.05], [x,1.32,z,.65,.05,.05],
                 [x,.85,z,.79,.09,.19], [x,1.62,z,.76,.07,.13],
                 [x-.33,1.24,z,.06,.8,.12], [x+.33,1.24,z,.06,.8,.12]);
    }
    glass.push([0,2.58,sign*1.32,.35,.35,.07,Math.PI/4]);
  }
  return function cottage(root, color) {
    const roofMat = new THREE.MeshStandardMaterial({ color, map:tile, bumpMap:tile, bumpScale:.025, roughness:.82 });
    const pane = new THREE.MeshStandardMaterial({ color:0x223438, emissive:0xffa741, emissiveIntensity:2.4 });
    blocks(root, walls, [[0,1.06,0,3,2.08,2.6],[.93,2.93,-.52,.34,.83,.36],[0,.08,1.59,1.24,.16,.53]]);
    blocks(root, walls, [[0,2.61,0,3.04,1.17,2.6]], gable);
    blocks(root, timber, beams);
    blocks(root, roofMat, roof);
    blocks(root, pane, glass).castShadow = false;
    return {roofMat, winMats:[pane]};
  };
}

export function courtyard(parent, plaster, oak) {
  const paving = [];
  for (const [radius, count] of [[1.55,30],[3.36,63],[4.28,80],[6.61,124]]) {
    for (let i=0;i<count;i++) {
      const a = 2*Math.PI*i/count;
      const tint = .62 + Math.cos(i*2.43)*.11;
      paving.push([Math.sin(a)*radius,.022,Math.cos(a)*radius,.31,.06,.16,0,a,new THREE.Color(tint,tint*.95,tint*.84)]);
    }
  }
  blocks(parent, new THREE.MeshStandardMaterial({...plaster}), paving);
  const lamps = [], posts = [];
  for(let i=0;i<10;i++){
    const a = 2*Math.PI*i/10, x=Math.sin(a)*3.8, z=Math.cos(a)*3.8;
    posts.push([x,.29,z,.13,.58,.13,0,a], [x,.6,z,.3,.07,.3,0,a], [x,.93,z,.32,.08,.32,0,a], [x,1,z,.17,.08,.17,0,a]);
    for(const d of [-.125,.125]) posts.push([x+d,.75,z,.03,.33,.03], [x,.75,z+d,.03,.33,.03]);
    lamps.push([x,.76,z,.23,.28,.23]);
  }
  blocks(parent, new THREE.MeshStandardMaterial({color:0x805544,...oak}), posts);
  const pane = new THREE.MeshStandardMaterial({color:0x8e7866, emissive:0xffbe61});
  blocks(parent, pane, lamps).castShadow=false;
  return pane;
}

// Turbulence advects up the embers, keeping the orange edge softer than the core.
export function campfire() {
  const flame = new THREE.Mesh(new THREE.PlaneGeometry(2.1,2.4),new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, uniforms:{time:{value:0}},
    vertexShader:`varying vec2 vUv;
    void main(){
      vUv = uv;
      gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
    fragmentShader:`varying vec2 vUv;
    uniform float time;
    float hash(vec2 p){ return fract(sin(dot(p,vec2(12.87,74.13)))*756.743); }
    float noise(vec2 p){
      vec2 i=floor(p), f=fract(p);
      f=f*f*(3.-2.*f);
      return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
    }
    void main(){
      float y=vUv.y;
      float x=(vUv.x-.5)*2.+.15*y*sin(9.*y-2.*time);
      vec2 p=vec2(x*5.,y*3.-time*2.8);
      float n=noise(p)*.62+noise(p*2.3)*.26+noise(p*4.)*.12;
      float f=.56-abs(x)*.96-y*.85+(n-.5)*1.07;
      vec3 col=mix(vec3(1.,.17,.012),vec3(1.,.66,.08),smoothstep(-.11,.22,f));
      col=mix(col,vec3(1.,.96,.71),smoothstep(.17,.43,f));
      gl_FragColor=vec4(col,smoothstep(-.12,.07,f)*smoothstep(0.,.12,y)*(1.-smoothstep(.72,1.,y)));
    }`
  }));
  flame.position.y=1.34;
  flame.renderOrder=2;
  return flame;
}
