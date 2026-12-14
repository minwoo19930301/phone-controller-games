// Small screens paint lettering straight into capped backing stores. Keep all
// drawing commands in the original artwork's coordinate system.
import * as T from 'three'
import {mobile,lean} from './quality.mjs'

export function drawing(w,h,limit=lean?256:384){
 const canvas=document.createElement('canvas')
 const ratio=mobile?Math.min(1,limit/Math.max(w,h)):1
 canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio)
 const g=canvas.getContext('2d')
 if(ratio!==1)g.scale(canvas.width/w,canvas.height/h)
 return g
}

// Pack static sign planes into one texture and one indexed draw. Both city
// facades and street furniture can use the same path for repeated signs.
export function signBatch(root){
 const spans=[],tiles=new Map(),limit=lean?768:1024
 function add(map,matrix){
  const image=map.image
  if(!tiles.has(image))tiles.set(image,{image,w:image.width,h:image.height})
  spans.push({tile:tiles.get(image),matrix})
 }
 function finish(){
  if(!spans.length)return
  const rows=[...tiles.values()].sort((a,b)=>b.h-a.h)
  let x=0,y=0,height=0,width=0
  for(const t of rows){
   if(x+t.w+4>limit){x=0;y=height}
   t.x=x+2;t.y=y+2;x+=t.w+4
   width=Math.max(width,x);height=Math.max(height,y+t.h+4)
  }
  const g=drawing(width,height,Infinity)
  for(const t of rows){
   g.drawImage(t.image,t.x,t.y)
   // These scratch images are never sent to WebGL.
   t.image.width=t.image.height=1
  }
  const p=new T.Vector3(),position=[],uv=[],index=[]
  for(const {tile:t,matrix} of spans){
   const i=position.length/3
   for(const [u,v] of [[0,0],[1,0],[1,1],[0,1]]){
    p.set(u-.5,v-.5,0).applyMatrix4(matrix).toArray(position,position.length)
    uv.push((t.x+.5+u*(t.w-1))/width,1-(t.y+.5+(1-v)*(t.h-1))/height)
   }
   index.push(i,i+1,i+2,i,i+2,i+3)
  }
  const geom=new T.BufferGeometry(),map=new T.CanvasTexture(g.canvas)
  geom.setAttribute('position',new T.Float32BufferAttribute(position,3))
  geom.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geom.setIndex(index);geom.computeVertexNormals()
  map.colorSpace=T.SRGBColorSpace
  const mesh=new T.Mesh(geom,new T.MeshLambertMaterial({map,emissiveMap:map,emissive:0xffffff,emissiveIntensity:.21}))
  root.add(mesh)
 }
 return {add,finish}
}

// A wall's UV units remain one window bay by one storey. Windows, chipped
// panels and evening interior lights share one pass and the road noise tile.
export function phoneWalls(night,wear){
 const m=new T.MeshLambertMaterial({side:T.DoubleSide})
 m.onBeforeCompile=sh=>{
  sh.uniforms.wearMap=wear;sh.uniforms.night=night
  sh.vertexShader='varying vec2 bay; varying vec3 cityPos;\n'+sh.vertexShader.replace('#include <begin_vertex>',`
   #include <begin_vertex>
   bay=uv;cityPos=position;
  `)
  sh.fragmentShader='varying vec2 bay; varying vec3 cityPos; uniform float night; uniform sampler2D wearMap;\n'+sh.fragmentShader
   .replace('#include <color_fragment>',`
    #include <color_fragment>
    vec2 cell=fract(bay),edge=min(cell,1.-cell),aa=clamp(fwidth(bay),vec2(.002),vec2(.17));
    vec2 frame=smoothstep(vec2(.061,.132)-aa,vec2(.061,.132)+aa,edge);
    float pane=frame.x*frame.y*smoothstep(.015-aa.x,.015+aa.x,abs(cell.x-.5));
    vec3 hash=fract(floor(bay).xyx*vec3(.1031,.103,.0973));
    hash+=dot(hash,hash.yzx+33.33);
    float seed=fract((hash.x+hash.y)*hash.z);
    vec2 wallUV=vec2(cityPos.x+cityPos.z,cityPos.y);
    vec4 stain=texture2D(wearMap,wallUV*vec2(.03,.019));
    float burn=smoothstep(.53,.76,stain.b+.15*(seed-.5));
    vec3 glass=vec3(.065,.119,.174)*(.54+.56*seed+.26*cell.y);
    diffuseColor.rgb=mix(diffuseColor.rgb,glass,pane)*(1.-.84*burn-.12*stain.r);
   `)
   .replace('#include <emissivemap_fragment>',`
    float room=step(.58,seed)*(.24+.22*cell.y);
    vec3 warm=mix(vec3(1.,.52,.21),vec3(.44,.68,.92),step(.82,seed));
    totalEmissiveRadiance+=pane*(1.-burn)*mix(glass*.34,warm*room,night);
   `)
 }
 return m
}

// One shared, crossed tree silhouette. The original placement, height and
// species-specific proportions are retained without loading four extra maps.
export function phoneGrove(parent,trees){
 const positions=[],uv=[],indices=[]
 for(const angle of [0,Math.PI/2]){
  const i=positions.length/3
  for(const [u,v] of [[0,0],[1,0],[1,1],[0,1]]){
   positions.push((u-.5)*Math.cos(angle),v-.02,(u-.5)*Math.sin(angle))
   uv.push(u,v)
  }
  indices.push(i,i+1,i+2,i,i+2,i+3)
 }
 const g=new T.BufferGeometry()
 g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
 g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 g.setIndex(indices)
 const map=new T.TextureLoader().load('/seoul/mobile/oak.webp')
 map.colorSpace=T.SRGBColorSpace
 const m=new T.MeshBasicMaterial({map,alphaTest:.29,side:T.DoubleSide})
 const mesh=new T.InstancedMesh(g,m,trees.length),o=new T.Object3D(),c=new T.Color()
 trees.forEach(({x,z,h,kind,r,tint},i)=>{
  const w=h*({oak:1.02,canopy:1.35,redpine:.72,pine:.48,gorse:1.47}[kind])
  o.position.set(x,kind==='gorse'?-h*.39:0,z);o.rotation.y=r
  o.scale.set(w*(.9+.21*tint),h,w);o.updateMatrix()
  mesh.setMatrixAt(i,o.matrix)
  mesh.setColorAt(i,c.setRGB(1.12-.32*tint,1,.84+.32*tint).multiplyScalar(1.22+tint*.96))
 })
 parent.add(mesh)
 return m
}
