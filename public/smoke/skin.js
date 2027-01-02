// One surface for all seats, drawn in millimetres in the rest pose of hand.glb.
// The original vertex coordinates follow the release morph without sliding.
import { BufferAttribute, CanvasTexture } from 'three';

export function handSurface(model) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 1024;
  const g = canvas.getContext('2d');
  g.fillStyle='#dedede';
  g.fillRect(0,0,canvas.width,canvas.height);
  const s = canvas.width / 144;
  g.setTransform(s,0,0,-s,72*s,204*s);
  g.lineCap='round';
  g.lineJoin='round';
  let seed=93;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const stroke=(line,width,color)=>{
    g.lineWidth=width;
    g.strokeStyle=color;
    g.stroke(line);
  };
  const patch=(x,y,w,h,color)=>{
    g.save();
    g.translate(x,y);
    g.scale(w,h);
    const shade=g.createRadialGradient(0,0,0,0,0,1);
    shade.addColorStop(0,color);
    shade.addColorStop(1,'rgba(222,222,222,0)');
    g.fillStyle=shade;
    g.fillRect(-1,-1,2,2);
    g.restore();
  };
  // Broad highlights beside the extensor tendons. The low-frequency variation
  // survives mipmapping when the camera pulls back to include the second row.
  for (const [x,y] of [[-27,94],[-7,98],[13,94],[31,84]]) {
    const ridge = new Path2D();
    ridge.moveTo(x*.29,-21);
    ridge.bezierCurveTo(x*.42,24,x*.7,y*.72,x,y);
    stroke(ridge,5,'#fff4eb1d');
    stroke(ridge,2,'#fff4eb20');
    patch(x,y+2,12,15,'#ffa68980');
    patch(x,y-1,7,7,'#fff3ed94');
  }
  const veins = [
    'M-20 -17 Q-19 3 -15 10 T-12 22 C-14 33 -9 37 -15 47 S-16 65 -19 78',
    'M-12 24 C-7 38 9 36 6 52 Q5 61 3 65 L2 81',
    'M25 -11 C21 12 11 22 16 36 S16 56 23 71',
    'M6 52 Q9 49 17 47',
  ];
  for(const d of veins) {
    const path = new Path2D(d);
    stroke(path,4.5,'#5d9fa511');
    stroke(path,2.5,'#79adb626');
    stroke(path,1.1,'#8bb3af19');
  }
  // Curved folds cross each knuckle separately. The two bent fingertips are
  // farther from the camera, so their folds turn away earlier.
  for(const [x,y,w] of [[-31,130,7],[-29,154,5],[-6,137,8],[-7,161,6],[15,125,7],[33,111,6]]) {
    patch(x,y,9,9,'#ffa0878f');
    for(let k=-2;k<=2;k++) {
      const line=new Path2D();
      const h=y+1.12*k+rand()*.45;
      const r=w*(.65+rand()*.35);
      line.moveTo(x-r,h+.45);
      line.bezierCurveTo(x-r*.6,h-rand()*1.8,x+r*.3,h+rand()*.36,x+r,h+.42);
      stroke(line,.68,'#a16a5521');
      stroke(line,.32,k===0?'#66312a72':'#79473749');
    }
  }
  for(let i=0;i<190;i++) {
    const x=rand()*91-44, y=rand()*211-29;
    patch(x,y,1+rand()*4,2+rand()*6,rand()>.52?'#ffa89120':'#fff7f333');
  }
  const pixels=g.getImageData(0,0,canvas.width,canvas.height);
  for(let k=0;k<pixels.data.length;k+=4) {
    const grain=(rand()+rand()-1)*37;
    for(let j=k;j<k+3;j++)pixels.data[j]+=grain;
  }
  g.putImageData(pixels,0,0);
  const surface = new CanvasTexture(canvas);
  surface.anisotropy = 4;
  model.traverse(m=>{
    if(!m.isMesh || m.name.startsWith('nail'))return;
    const p=m.geometry.attributes.position;
    const uv=new BufferAttribute(new Float32Array(p.count*2),2);
    for(let i=0;i<p.count;i++) {
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
      uv.setXY(i,.5+(x+z*.13)/.144,(y+.084)/.288);
    }
    m.geometry.setAttribute('uv',uv);
  });
  return surface;
}
