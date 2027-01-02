// Blender portraits, cloth accessories and the shared 56-bone human rig.
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {makeHuman as figure,rng} from './human.js'

let cast, request, micro
const styles={short:'Sweep',curly:'Curl',long:'Long',bun:'Bun',ponytail:'Tail'}
export function loadCast(){
  return request??=new GLTFLoader().loadAsync('/common/portraits.glb').then(({scene})=>{
    const pieces={}
    scene.traverse(o=>{if(o.isMesh)pieces[o.name]=o.geometry})
    if(!pieces.PortraitM||!pieces.PortraitF)throw Error('Missing portraits')
    cast=pieces
  }).catch(e=>{console.warn('Using the procedural cast',e)})
}
// Tileable pore and hair-striation maps. Mipmaps suppress grain at audience distance.
function texture(){
  if(micro)return micro
  const w=256,pixels=new Uint8Array(w*w*4),r=rng(314159)
  for(let y=0;y<w;y++)for(let x=0;x<w;x++){
    const i=4*(y*w+x)
    pixels[i]=Math.floor(r()*255)
    pixels[i+1]=Math.floor(r()*255)
    pixels[i+2]=Math.round(127+83*Math.sin(Math.PI*(x*39+2*Math.sin(y*Math.PI/128))/128)+39*Math.cos(x*Math.PI*53/128))
    pixels[i+3]=255
  }
  micro=new T.DataTexture(pixels,w,w)
  micro.minFilter=T.LinearMipmapLinearFilter
  micro.magFilter=T.LinearFilter
  micro.wrapS=micro.wrapT=T.RepeatWrapping
  micro.generateMipmaps=true
  micro.needsUpdate=true
  return micro
}
function costume(spec){
  const m=new T.MeshStandardMaterial({vertexColors:true,roughness:.76})
  const skin=new T.Color(spec.skin),hair=new T.Color(spec.hairColor)
  const cloth=new T.Color(spec.colors.top),accent=new T.Color(spec.colors.accent)
  const r=rng(spec.seed)
  const open={value:0},blink={value:0},swing={value:0},variation={value:r()*37}
  // Keep each person's proportions deterministic across LOD and reconnects.
  const identity=new T.Vector4(r()-.5,r()-.5,r()-.5,r()-.5)
  m.userData.face={open,blink,swing}
  m.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{
      skinTint:{value:skin},hairTint:{value:hair},clothTint:{value:cloth},accentTint:{value:accent},
      stubble:{value:['bun','ponytail','long'].includes(spec.hairStyle)?0:spec.ex.stubble||0},variation,open,blink,swing,fibres:{value:texture()},
      faceShape:{value:identity}
    })
    shader.vertexShader=`
      uniform vec3 skinTint,hairTint,clothTint,accentTint;
      uniform float open,blink,swing;
      uniform vec4 faceShape;
      varying float aperture;
      varying vec3 localPoint;
      varying float zone;
    `+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      zone=floor(uv.x+.5);
      localPoint=position;
      aperture=-uv.y;
      if(zone==1.||zone==3.||zone==4.||zone==5.||zone==6.||zone==7.){
        float jaw=1.-smoothstep(-.095,-.021,position.y);
        float front=smoothstep(.025,.079,position.z);
        float nose=1.-smoothstep(.008,.026,abs(position.x));
        float mid=1.-smoothstep(.015,.046,abs(position.y-.009));
        transformed.x+=position.x*jaw*faceShape.x*.32;
        transformed.x+=position.x*mid*front*faceShape.y*.16;
        transformed.z+=front*nose*(1.-smoothstep(.006,.022,abs(position.y+.025)))*faceShape.z*.009;
        transformed.y+=front*mid*(abs(position.x)-.021)*faceShape.w*.13;
        transformed.y+=front*jaw*smoothstep(.011,.027,abs(position.x))*.003;
      }
      if(zone==2.) {
        transformed.y+=smoothstep(.049,.14,position.y)*faceShape.z*.024;
        transformed.x+=smoothstep(.078,.13,position.y)*faceShape.y*.025;
        float lengthFalloff=1.-smoothstep(-.18,-.045,position.y);
        transformed.x+=lengthFalloff*swing;
        transformed.z-=lengthFalloff*abs(swing)*.48;
      }
      if(zone==1.||zone==3.)vColor.rgb*=skinTint;
      if(zone==2.)vColor.rgb*=hairTint*1.29;
      if(zone==10.)vColor.rgb*=clothTint;
      if(zone==11.)vColor.rgb*=accentTint;
      if(uv.y>0.) {
        float width=(abs(position.x)-.031)/.015;
        transformed.y-=blink*uv.y*max(0.,1.-width*width)*.009;
      }
      if(uv.y<0.)transformed.y+=uv.y*open*.0135;
    `)
    shader.fragmentShader=`
      varying vec3 localPoint;
      varying float zone;
      uniform float stubble,variation,open;
      uniform sampler2D fibres;
      varying float aperture;
    `+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec3 p=localPoint*1000.;
      float id=floor(zone+.5);
      vec2 st=(p.xy+vec2(.41,.26)*p.z+variation)/126.;
      vec3 micro=texture2D(fibres,st).rgb;
      float n=micro.r;
      if(id==1.){
        float jaw=(1.-smoothstep(-57.,-22.,p.y))*smoothstep(-5.,34.,p.z);
        float lips=1.-smoothstep(23.,34.,abs(p.x));
        float tint=jaw*(1.-lips*(1.-smoothstep(9.,16.,abs(p.y+53.))));
        diffuseColor.rgb*=1.-tint*(.26+.38*n)*stubble+(n-.5)*.065;
        float freckles=smoothstep(.83,.956,micro.g)*smoothstep(9.,24.,abs(p.x))
          *(1.-smoothstep(5.,23.,abs(p.y+13.)))*smoothstep(38.,70.,p.z);
        diffuseColor.rgb*=1.-freckles*.225;
        diffuseColor.rgb+=vec3(.018,.004,.002);
        diffuseColor.rgb*=mix(vec3(.76,.61,.53),vec3(1.),smoothstep(-97.,-72.,p.y));
      }
      if(id==6. && aperture>0. && open>.12) {
        float distance=aperture*open;
        float depth=1.-smoothstep(.11,.18,distance);
        vec3 tooth=mix(vec3(.46,.36,.31),vec3(.80,.72,.64),smoothstep(0.,.14,distance));
        tooth*=1.-.23*smoothstep(.9,1.,cos(p.x*.84));
        diffuseColor.rgb=mix(diffuseColor.rgb,tooth,depth*smoothstep(.12,.56,open));
        diffuseColor.rgb+=vec3(.098,.016,.020)*smoothstep(.4,.8,distance);
      }
      if(id==3.){
        diffuseColor.rgb*=vec3(.89,.77,.73);
      }
      if(id==4.||id==5.){
        diffuseColor.rgb*=.89;
      }
      if(id==5.){
        diffuseColor.rgb+=vec3(.004,.002,.001);
      }
      if(id==2.){
        float lines=2.*micro.b-1.;
        diffuseColor.rgb*=1.+lines*.11+(n-.5)*.22;
      }
      if(id==8.||id==10.)diffuseColor.rgb*=1.+.18*(micro.r-.5)+.09*sin((p.y+p.z)*3.4)*cos(p.x*3.4);
    `).replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      if(id==4.||id==5.)roughnessFactor=.21;
      if(id==9.)roughnessFactor=.27;
      if(id==2.)roughnessFactor=.57+n*.08;
      if(id==1.)roughnessFactor=.67+n*.11;
    `).replace('#include <metalnessmap_fragment>',`
      #include <metalnessmap_fragment>
      if(id==9.)metalnessFactor=.58;
    `)
  }
  return m
}

export function makeHuman(opts={}){
  if(!cast||opts.tier==='far'||opts.outfit?.headwear)return figure(opts)
  const formal=opts.outfit?.top?.type==='jacket'&&opts.outfit.tie!==false
  const h=figure({...opts,portrait:true,outfit:formal?{...opts.outfit,tie:false}:opts.outfit})
  const f=h.spec,r=rng(f.seed)
  const mat=costume(f),uniforms=mat.userData.face
  const hairstyle=styles[f.hairStyle]
  const female=['bun','ponytail','long'].includes(f.hairStyle)
  const scale=f.S.headS
  const head=new T.Group()
  head.name='Blender portrait'
  head.position.y=.005*scale
  head.scale.set(scale*(1.005+r()*.08),scale*(1.02+r()*.057),scale*(1+r()*.055))
  h.socket('head').add(head)
  function add(parent,name){
    const geo=cast[name+(f.tier==='mid'?'Lite':'')]||cast[name]
    if(!geo)return
    const obj=new T.Mesh(geo,mat)
    obj.name=name;obj.castShadow=true;obj.receiveShadow=f.tier==='hero'
    parent.add(obj)
    return obj
  }
  add(head,female?'PortraitF':'PortraitM')
  if(hairstyle)add(head,hairstyle)
  const wardrobe=new T.Group()
  wardrobe.scale.set(f.S.torsoT,f.S.trunkS,f.S.torsoT)
  h.bones.chest.add(wardrobe)
  if(opts.kit==='trail')add(wardrobe,'Travel')
  if(formal)add(wardrobe,'Formal')
  else if(f.topKind==='jacket')add(wardrobe,'Brooch')
  if(opts.kit==='solo')add(wardrobe,'Necklace')
  const period=3.13+r()*2.4,offset=.3+r()*2.5
  const update=h.update,dispose=h.dispose
  let time=0
  h.sing=amount=>{uniforms.open.value=Math.min(1,Math.max(0,amount))}
  h.update=(dt=0)=>{
    time+=dt
    const blink=(time+offset)%period
    const run=h.motion==='run',walk=h.motion==='walk'
    uniforms.swing.value=(run ? .031 : walk ? .018 : .004)*Math.sin(time*(run?10:walk?6:2.1)+offset)
    uniforms.blink.value=blink<.165?Math.sin(blink*Math.PI/.165):0
    return update(dt)
  }
  h.dispose=()=>{
    wardrobe.removeFromParent()
    head.removeFromParent()
    mat.dispose()
    dispose()
  }
  return h
}
