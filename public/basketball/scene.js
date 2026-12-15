import * as T from 'three';
import { makeHuman, makeCrowd } from '/common/human.js';
import { HOOP, RIM, clamp } from './sim.mjs';
const PI = Math.PI, TAU = PI * 2;
const colors = ['#0477c5','#ec4124'];
const trim = ['#56dfff','#ffaf52'];
const vec=(x,y,z)=>new T.Vector3(x,y,z);
function texture(w,h,draw) {
  const c=document.createElement('canvas'); c.width=w;c.height=h;
  draw(c.getContext('2d'),w,h);
  const map = new T.CanvasTexture(c);
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=8;
  return map;
}
function hardwood(low) {
  const k=low?64:96;
  return texture(32*k,19*k,ctx=>{
    let seed=37;
    const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
    ctx.scale(k,k); ctx.translate(16,9.5);
    const rect=(x,y,w,h,c)=>{ctx.fillStyle=c;ctx.fillRect(x,y,w,h);};
    const txt=(label,x,z,size,col)=>{ctx.fillStyle=col;ctx.font='900 '+size+'px Anton, sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(label,x,z);};
    function line(start,end) {ctx.beginPath();ctx.moveTo(...start);ctx.lineTo(...end);ctx.stroke();}
    function circle(x,y,r,start=0,end=TAU,fill='') {
      ctx.beginPath();ctx.arc(x,y,r,start,end);
      if(fill){ctx.fillStyle=fill;ctx.fill();}
      ctx.stroke();
    }
    rect(-16,-9.5,32,19,'#0b223c');
    rect(-14,-7.5,28,15,'#b47648');
    ctx.save();ctx.beginPath();ctx.rect(-14,-7.5,28,15);ctx.clip();
    for(let y=-7.5;y<7.5;y+=.15) {
      for(let x=-17+rand();x<14;) {
        const w=1.2+rand()*2.35;
        rect(x,y,w-.006,.146,'hsl('+(30+rand()*6)+'deg '+(54+rand()*19)+'% '+(61+rand()*15)+'%)');
        for(let j=0;j<10;j++)rect(x+.14*rand(),y+rand()*.144,w*.8*rand(),.005+rand()*.01,rand()>.6?'#fff1c735':'#86482323');
        x+=w;
      }
    }
    ctx.restore();
    ctx.strokeStyle='#fff5d8';ctx.lineWidth=.052;ctx.strokeRect(-14,-7.5,28,15);
    line([0,-7.5],[0,7.5]);
    for(const s of [-1,1]) {
      const i=s>0?0:1;
      ctx.save();ctx.rotate(s>0?0:PI);
      rect(8.2,-2.45,5.8,4.9,i?'#ab3325ef':'#104675ef');
      rect(13.76,-2.45,.23,4.9,trim[i]);
      ctx.strokeRect(8.2,-2.45,5.8,4.9);
      circle(8.2,0,1.8);
      circle(HOOP,0,1.25,PI/2,PI*1.5);
      for(const j of [-1,1]) {
        for(const x of [9.3,10.22,11.15,12.1])line([x,j*2.45],[x,j*2.66]);
        const a=Math.asin(6.6/6.75);
        line([14,j*6.6],[HOOP-Math.cos(a)*6.75,j*6.6]);
        line([5.67,j*7.5],[5.67,j*7.2]);
      }
      const a=Math.asin(6.6/6.75);
      circle(HOOP,0,6.75,PI-a,PI+a);
      ctx.save();ctx.translate(14.98,0);ctx.rotate(-PI/2);
      txt('M E T R O    A R E N A',0,0,.73,'#cee1f5');
      ctx.restore();
      txt('5  ON  5',4.5,5.65,.46,'#795038b0');
      rect(0,7.88,13.9,.075,trim[i]);
      ctx.restore();
    }
    ctx.strokeStyle='#0b2340';ctx.lineWidth=.055;
    circle(0,0,2.06);
    ctx.strokeStyle='#fff8e9';ctx.lineWidth=.07;
    circle(0,0,1.89,0,TAU,'#102640');
    ctx.save();ctx.transform(1,0,-.2,1,0,0);
    for(let j=0;j<3;j++)rect(-1.52+j*.23,-.5+j*.42,2.62,.28,j===1?'#fff8e9':trim[j/2]);
    txt('M E T R O',0,1,.32,'#fff8e9');ctx.restore();
    txt('M E T R O     •     B A S K E T B A L L',0,8.57,.54,'#dcefff');
    for(let i=0;i<8;i++) {
      const x=(i-3.5)*3.7;
      ctx.save();ctx.translate(x,-6);ctx.scale(1,3);
      const shine=ctx.createRadialGradient(0,0,0,0,0,2.5);
      shine.addColorStop(0,'#fffad337');shine.addColorStop(1,'#fffad300');
      rect(-2.5,-2.5,5,5,shine);ctx.restore();
    }
  });
}
function ballMap() {
  return texture(512,256,(c,w,h)=>{
    c.fillStyle='#ed671d';c.fillRect(0,0,w,h);
    for(let x=1;x<w;x+=4)for(let y=1;y<h;y+=4){c.fillStyle='#81301255';c.fillRect(x,y,2,2);}
    c.strokeStyle='#291814';c.lineWidth=5;
    for(let j=0;j<=4;j++) {
      c.beginPath();
      for(let y=0;y<=h;y++)c.lineTo(128*j+(j%2===0?0:56*Math.sin(y/h*TAU)),y);
      c.stroke();
    }
    c.fillStyle='#281911';c.fillRect(0,125,w,5);
  });
}
export function makeCourt(canvas,{low=false}={}) {
  const renderer=new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});
  renderer.setPixelRatio(low?1:Math.min(devicePixelRatio,1.6));
  renderer.shadowMap.enabled=!low;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.06;
  const scene=new T.Scene(),cam=new T.PerspectiveCamera(38,1,.1,95);
  scene.background=new T.Color('#0b1323');scene.fog=new T.FogExp2('#0c1934',.009);
  const std=(c,extra)=>new T.MeshStandardMaterial({color:c,...extra});
  const flat=c=>new T.MeshBasicMaterial({color:c,toneMapped:false});
  const mesh=(geometry,material,x=0,y=0,z=0)=>{
    const m=new T.Mesh(geometry,material);scene.add(m);m.position.set(x,y,z);return m;
  };
  const box=(x,y,z,w,h,d,mat)=>mesh(new T.BoxGeometry(w,h,d),mat,x,y,z);
  const rail=(a,b,r,mat)=>{
    const axis=b.clone().sub(a);
    const m=mesh(new T.CylinderGeometry(r,r,axis.length(),10),mat);
    m.position.copy(a).lerp(b,.5);
    m.quaternion.setFromUnitVectors(vec(0,1,0),axis.normalize());
  };
  const floor=mesh(new T.PlaneGeometry(32,19),std('#ffffff',{map:hardwood(low),roughness:.37,metalness:.025}));
  floor.rotation.x=-PI/2;floor.receiveShadow=true;
  const blue=std('#162944'),metal=std('#536579',{metalness:.45}),white=std('#f7f7f4');
  const led=flat('#67d7ff'),orange=flat('#ff5727');
  const glass=std('#99d7f6',{transparent:true,opacity:.21,roughness:.1,depthWrite:false});
  for(const s of [-1,1]) {
    box(15.03*s,.85,0,1.14,1.7,1.28,blue).castShadow=true;
    box(15.03*s,.92,0,1.19,.19,1.3,flat(trim[s>0?0:1]));
    rail(vec(15*s,1.7,0),vec(14*s,3.52,0),.13,metal);
    rail(vec(15*s,1.25,0),vec(12.93*s,3.23,0),.09,metal);
    box(13.63*s,3.46,0,1.55,.18,.22,blue);
    box(12.82*s,3.47,0,.045,1.08,1.87,glass);
    for(const j of [-1,1]) {
      box(12.8*s,3.47,.94*j,.09,1.14,.06,white);
      box(12.8*s,3.47+.55*j,0,.09,.07,1.92,white);
      box(12.77*s,3.31,.33*j,.035,.49,.036,white);
      box(12.77*s,3.31+.225*j,0,.035,.036,.66,white);
    }
    box(12.74*s,RIM,0,.18,.06,.22,orange);
    const rim=mesh(new T.TorusGeometry(.266,.027,8,36),orange,s*HOOP,RIM,0);
    rim.rotation.x=PI/2;
    const net = [];
    const knot=(j,l)=>[s*HOOP+(.25-l*.013)*Math.cos(j*TAU/12),RIM-l*.076,(.25-l*.013)*Math.sin(j*TAU/12)];
    for(let j=0;j<12;j++)for(let l=0;l<6;l++)for(const d of [-.5,.5]) {
      const a=j+l*.5;
      net.push(...knot(a,l),...knot(a+d,l+1));
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(net,3));
    scene.add(new T.LineSegments(g,new T.LineBasicMaterial({color:0xffffff})));
  }
  const ad = texture(2048,64,c=>{
    for(let i=0;i<8;i++) {
      c.fillStyle=['#06377a','#0c142c','#d45625','#0c142c'][i%4];c.fillRect(i*256,0,256,64);
      c.fillStyle=i%2?'#92e5fd':'#fefefe';c.font='32px Anton, sans-serif';c.textAlign='center';
      c.fillText(i%2?'M E T R O':'●   5   ON   5',128+i*256,47);
    }
  });
  const seats=[];
  for(let row=0;row<(low?4:8);row++) {
    const y=row*.53;
    box(0,y-.03,-10.4-row,35,.8,1.02,blue);
    for(let i=-22;i<=22;i++)if(i%8!==0)seats.push({x:i*.74,y:y+.31,z:-10.05-row,yaw:0});
    for(const s of [-1,1]){
      box((16.62+row)*s,y-.03,-.96,1.02,.8,19,blue);
      for(let j=-12;j<12;j++)if(j%7)seats.push({x:s*(16.4+row),y:y+.31,z:.74*j,yaw:-s*PI/2});
    }
  }
  const chairs=new T.InstancedMesh(new T.BoxGeometry(.58,.085,.44),std('#2d547a'),seats.length);
  const frame=new T.Object3D();
  seats.forEach(({x,y,z,yaw},i)=>{
    frame.position.set(x,y+.39,z);frame.rotation.y=yaw;frame.updateMatrix();
    chairs.setMatrixAt(i,frame.matrix);
  });
  scene.add(chairs);
  const crowd=makeCrowd({positions:seats,seated:true,seed:93,variants:low?4:8,colours:['#163695','#3a8dcc','#da5734','#2c4a70','#f3eee5','#0f263f','#c15033','#28333e']});
  scene.add(crowd.root);
  box(0,.47,-9.25,32,.96,.36,blue);
  mesh(new T.PlaneGeometry(32,.78),new T.MeshBasicMaterial({map:ad}),0,.54,-9.05);
  box(0,.99,-9.2,32,.043,.33,led);
  for(const s of [-1,1]) {
    box(16*s,.37,0,.1,.77,19,blue);
    box(16*s,.78,0,.15,.037,19,led);
  }
  scene.add(new T.HemisphereLight('#f7fbff','#cab59e',1.36));
  const key=new T.DirectionalLight('#fff2de',2.12);
  key.position.set(-8,20,6);key.castShadow=true;
  Object.assign(key.shadow.camera,{left:-18,right:18,top:15,bottom:-15,near:1,far:52});
  key.shadow.mapSize.set(2048,2048);key.shadow.normalBias=.018;key.shadow.bias=-.00022;
  scene.add(key);
  const fill = new T.DirectionalLight('#87b5ff',1.14);fill.position.set(4,4,-7);scene.add(fill);

  const ball=mesh(new T.SphereGeometry(.188,28,20),std('#ffffff',{map:ballMap(),roughness:.81}));
  ball.castShadow=true;
  const shadow=mesh(new T.CircleGeometry(.23,24),new T.MeshBasicMaterial({color:'#382112',transparent:true,opacity:.42,depthWrite:false}));
  shadow.rotation.x=-PI/2;
  const actors=Array.from({length:10},(_,id)=>{
    const team=id>=5?1:0, n=id%5;
    const human=makeHuman({
      tier:'mid',seed:719+id*21,build:{age:'adult',height:[1.83,1.88,1.93,2,2.08][n],bodyType:'athletic'},
      skin:['#c97e56','#e4ad85','#7b4630','#b37854','#efbb93','#824e37','#c68357','#efc098','#9c5d3b','#ce956e'][id],
      hair:{style:['short','curly','ponytail','short','bun','short','short','curly','short','short'][id],color:id===4?'#77442d':'#231a1b'},
      outfit:{top:{type:'jersey',color:colors[team]},bottom:{type:'shorts',color:colors[team]},accent:'#ffffff',shoes:'sneakers',socks:'#fffdf6',number:n+1},
      face:{expression:'focused'},pose:'idle'
    });
    human.root.traverse(o=>{if(o.isMesh){o.castShadow=true;o.frustumCulled=false;}});
    scene.add(human.root);
    const disc=mesh(new T.RingGeometry(.52,.61,40),flat(trim[team]));
    disc.rotation.x=-PI/2;
    const tag=new T.Sprite(new T.SpriteMaterial({depthTest:false,depthWrite:false,transparent:true}));
    tag.renderOrder=5;tag.scale.set(1.22,.69,1);scene.add(tag);
    return {human,disc,tag,slot:null,yaw:team?-PI/2:PI/2,phase:0,targets:{L:vec(),R:vec()},arms:''};
  });
  function mark(a,p) {
    a.tag.material.map?.dispose();
    a.slot=p.slot;
    a.tag.visible=!!p.slot&&!p.cpu;
    if(!a.tag.visible)return;
    a.tag.material.map=texture(128,72,c=>{
      c.fillStyle=colors[p.team];c.strokeStyle='#ffffff';c.lineWidth=5;
      c.beginPath();c.roundRect(6,4,116,53,16);c.fill();c.stroke();
      c.fillStyle='#ffffff';c.font='42px Anton, sans-serif';c.textAlign='center';c.fillText(p.slot+'P',64,49);
      c.beginPath();c.moveTo(53,58);c.lineTo(64,70);c.lineTo(75,58);c.fill();
    });
    a.tag.material.needsUpdate=true;
  }
  let follow=0,zoom=1,depth=0;
  function resize(){renderer.setSize(innerWidth,innerHeight,false);cam.aspect=innerWidth/innerHeight;cam.updateProjectionMatrix();}
  resize();window.addEventListener('resize',resize);
  function draw(S,dt,mode='play') {
    const b=S.ball, owner=S.players[b.owner];
    ball.position.set(b.x,b.y,b.z);ball.rotation.z-=dt*(owner?7:12);ball.rotation.x+=dt*2;
    shadow.position.set(b.x,.013,b.z);shadow.material.opacity=clamp(.54-b.y*.082,.1,.52);
    for(const p of S.players) {
      const a=actors[p.id], h=a.human, r=h.root;
      const sp=Math.hypot(p.vx,p.vz);
      a.yaw+=Math.atan2(Math.sin(p.yaw-a.yaw),Math.cos(p.yaw-a.yaw))*(1-Math.exp(-dt*15));
      r.rotation.y=a.yaw;
      const up=.46*Math.sin(p.jump*PI/.6);
      r.position.set(p.x,up,p.z);
      a.phase=(a.phase+dt*(sp<2?.78:1.07+.095*sp))%1;
      h.pose(S.note==='score'&&p.team!==S.team?'cheer':sp>2?'run':sp>.25?'walk':'idle',undefined,{speed:sp,gaitPhase:a.phase});
      const both=p.shoot>0||p.guard>0||p.pass>0;
      const arms=both?'LR':owner===p?'R':'';
      for(const limb of ['R','L']) {
        if(arms.includes(limb)) {
          const side=limb==='R'?-1:1, high=p.shoot>0||p.guard>0;
          const target=a.targets[limb];
          if(!both)target.set(b.x,.91+b.y*.35,b.z);
          else target.set(p.x+Math.sin(a.yaw)*.54+Math.cos(a.yaw)*side*.22,(high?2.29:1.38)+up,p.z+Math.cos(a.yaw)*.54-Math.sin(a.yaw)*side*.22);
          h.ik('arm'+limb,target);
        } else if(a.arms.includes(limb))h.ik('arm'+limb,null);
      }
      a.arms=arms;h.update(dt);
      if(a.slot!==p.slot || a.tag.visible!==(!!p.slot&&!p.cpu))mark(a,p);
      a.tag.position.set(p.x,2.5+up,p.z);
      a.disc.position.set(p.x,.028,p.z);
      a.disc.visible=owner===p||!p.cpu||b.flight?.to===p.id;
      a.disc.material.color.set(owner===p?'#ffe76b':trim[p.team]);
      a.disc.scale.setScalar(owner===p?1.26:1);
    }
    crowd.update(dt*(S.note==='score'?2:1));
    const lobby=mode==='lobby',focus=mode==='close';
    const k=1-Math.exp(-dt*2.8);
    follow+=((lobby?0:b.x*(focus ? .81 : .08))-follow)*k;
    depth+=((focus?b.z*.52:b.z*.1)-depth)*k;
    zoom+=((lobby?1.08:focus ? .48 : 1.05)-zoom)*k;
    const d=Math.max(1,(focus?1.63:1.68)/cam.aspect)*zoom;
    cam.position.set(follow,(focus?14.8:18.8)*d,23.5*d+depth);
    cam.lookAt(follow,0,depth-.3);
    renderer.render(scene,cam);
  }
  return {draw,stats:()=>({calls:renderer.info.render.calls,tris:renderer.info.render.triangles})};
}
