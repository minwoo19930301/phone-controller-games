// One renderer for both the live catch card and the field guide.
// A shallow orthographic tank keeps the tips of even the tallest fins visible.
import * as T from 'three';
import {makeFish} from './fish.js';

function tank() {
  const canvas = document.createElement('canvas');
  const W=canvas.width=1024, H=canvas.height=768;
  const ctx=canvas.getContext('2d');
  const gr=ctx.createRadialGradient(570,-75,80,520,45,780);
  gr.addColorStop(0,'#357887');
  gr.addColorStop(.44,'#134853');
  gr.addColorStop(.75,'#082b36');
  gr.addColorStop(1,'#051720');
  ctx.fillStyle=gr; ctx.fillRect(0,0,W,H);
  let seed=127;
  const random=()=> (seed=seed*16807%2147483647)/2147483647;
  ctx.save();
  ctx.globalCompositeOperation='screen';
  ctx.filter='blur(10px)';
  for(let i=0;i<26;i++){
    const x=random()*W, w=5+random()*58, drift=(x-890)*.4;
    const ray=ctx.createLinearGradient(x,0,x+drift,H);
    ray.addColorStop(0,'rgba(128,231,239,'+(.02+.075*random())+')');
    ray.addColorStop(.8,'rgba(50,161,187,0)');
    ctx.fillStyle=ray;
    ctx.beginPath();ctx.moveTo(x,-30);ctx.lineTo(x+w,-30);
    ctx.lineTo(x+drift+w*2,H);ctx.lineTo(x+drift,H);ctx.fill();
  }
  ctx.restore();
  for(let i=0;i<480;i++){
    const x=random()*W, y=random()*H, r=.3+random()**6*2.4;
    ctx.fillStyle='rgba(171,247,255,'+(.03+random()**2*.23)+')';
    ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fill();
  }
  const t=new T.CanvasTexture(canvas);
  t.colorSpace=T.SRGBColorSpace;
  return t;
}

export function createShowcase(renderer,env) {
  const scene=new T.Scene(), pivot=new T.Group();
  const camera=new T.OrthographicCamera(-1,1,.5,-.5,.01,12);
  camera.position.set(0,10,3);
  pivot.position.y=10;
  scene.environment=env;
  scene.environmentIntensity=.7;
  scene.background=tank();
  const key=new T.DirectionalLight('#fff4e7',3.2);
  key.position.set(2.5,4,3);
  const rim=new T.DirectionalLight('#92e5ff',3.4);
  rim.position.set(-2,2,-3);
  const fill=new T.DirectionalLight('#a1d5e8',1.1);
  fill.position.set(-1,-2,2);
  scene.add(pivot,key,rim,fill,new T.HemisphereLight('#d8ecff','#34585e',.68));
  const size=new T.Vector3();
  let fish, start;
  function set(info) {
    if(fish && fish.name===info?.species) return;
    fish?.userData.dispose();
    fish=null;
    if(!info) return;
    fish=makeFish(info.species,true);
    fish.userData.bounds.getCenter(fish.position).negate();
    fish.userData.bounds.getSize(size);
    pivot.add(fish);
    start=performance.now();
  }
  function draw(now,rect) {
    if(!fish||rect.w<1||rect.h<1)return;
    const time=Math.max(0,(now-start)*.001), aspect=rect.w/rect.h, book=rect.book;
    const h=Math.max(size.x/(aspect*(book ? .81 : .89)),size.y/(book ? .53 : .83),size.z*.94);
    camera.left=-aspect*h/2;camera.right=-camera.left;
    camera.top=h/2;camera.bottom=-camera.top;
    camera.updateProjectionMatrix();
    pivot.position.y=10+Math.sin(time*1.6)*.012-h*(book ? .012 : 0);
    const yaw=book?rect.yaw: -.18, pitch=book?rect.pitch:0;
    pivot.rotation.set(pitch,yaw+Math.sin(time*.83)*(book ? .11 : .27),.025*Math.sin(time*1.27),'YXZ');
    const u=fish.userData.uniforms;
    u.uTime.value=time*(book ? 4.3 : 6.1);
    u.uAmp.value=book ? .032 : .042;
    u.uCurl.value=book?0:Math.sin(time*22)*.19*Math.max(0,1-time*1.7);
    const y=innerHeight-rect.y-rect.h;
    renderer.setScissorTest(true);
    renderer.setScissor(rect.x,y,rect.w,rect.h);
    renderer.setViewport(rect.x,y,rect.w,rect.h);
    renderer.render(scene,camera);
    renderer.setScissorTest(false);
    renderer.setViewport(0,0,innerWidth,innerHeight);
  }
  return {set,draw};
}
