// One deterministic, tileable mask shared by the carriageway, markings and
// facades. Mipmaps keep the fissures stable in distant broadcast views.
import * as T from 'three'

import {mobile,lean} from './quality.mjs'
let shared
export function weatherMask(){
 if(shared)return shared
 const size=lean?256:mobile?384:1024
 let seed=2181
 const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
 const sheet=document.createElement('canvas')
 sheet.width=sheet.height=size
 const g=sheet.getContext('2d',{willReadFrequently:true})
 g.fillStyle='black';g.fillRect(0,0,size,size)
 g.lineJoin=g.lineCap='round'
 // Split each segment along its normal. Narrower offshoots leave a chipped
 // shoulder beside the fracture. Stamp boundary crossings on both sides.
 const paths=[]
 function fault(x,y,angle,length,width,depth){
  const points=[[x,y]]
  function split(a,b,c,d,n){
   if(!n){points.push([c,d]);return}
   const f=.32+rand()*.36,offset=(rand()-.5)*.45
   const u=a+(c-a)*f-(d-b)*offset,v=b+(d-b)*f+(c-a)*offset
   split(a,b,u,v,n-1);split(u,v,c,d,n-1)
  }
  const u=x+Math.cos(angle)*length,v=y+Math.sin(angle)*length
  split(x,y,u,v,depth+4)
  const path=new Path2D()
  for(const dx of [-size,0,size])for(const dy of [-size,0,size]){
   if(Math.min(x,u)+dx>size+length*.5||Math.max(x,u)+dx< -length*.5||
      Math.min(y,v)+dy>size+length*.5||Math.max(y,v)+dy< -length*.5)continue
   path.moveTo(x+dx,y+dy)
   for(const [a,b] of points)path.lineTo(a+dx,b+dy)
  }
  paths.push([path,width])
  if(depth)for(let i=0;i<3;i++){
   const [a,b]=points[Math.floor((.14+i*.28+rand()*.22)*points.length)]
   fault(a,b,angle+(rand()<.5?-1:1)*(.47+rand()*.96),length*(.16+rand()*.36),width*.51,depth-1)
  }
 }
 for(let i=0;i<13;i++)fault(rand()*size,rand()*size,rand()*Math.PI*2,(94+rand()*310)*size/1024,(1+rand()*2.1)*size/1024,2)
 for(const [colour,scale,off] of [['#470000',5.8,0],['#008000',1.8,1.15],['#ff0000',1,0]]){
  g.strokeStyle=colour
  for(const [path,width] of paths){
   g.lineWidth=width*scale;g.setTransform(1,0,0,1,width*off,0)
   g.stroke(path)
  }
 }
 const pixels=g.getImageData(0,0,size,size).data
 // Add periodic value noise in blue and aggregate granularity in alpha.
 // Sampling these at different physical scales breaks the repeat of the tile.
 for(const [steps,weight] of [[4,88],[9,62],[21,44],[55,30],[151,24]]){
  const grid=Float32Array.from({length:steps*steps},rand)
  for(let y=0;y<size;y++){
   const row=y*steps/size,r=Math.floor(row),r0=r*steps,r1=(r+1)%steps*steps
   const t=row-r,ty=t*t*(3-2*t)
   for(let x=0,i=(y*size)*4+2;x<size;x++,i+=4){
    const column=x*steps/size,a=Math.floor(column),b=(a+1)%steps
    const s=column-a,tx=s*s*(3-2*s)
    const low=grid[r0+a]*(1-tx)+grid[r0+b]*tx
    const high=grid[r1+a]*(1-tx)+grid[r1+b]*tx
    pixels[i]+=weight*(low+(high-low)*ty)
   }
  }
 }
 for(let i=3;i<pixels.length;i+=4)pixels[i]=rand()*255
 const map=new T.DataTexture(new Uint8Array(pixels.buffer),size,size)
 map.wrapS=map.wrapT=T.RepeatWrapping
 map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter
 map.generateMipmaps=true;map.anisotropy=mobile?1:4;map.needsUpdate=true
 if(mobile)sheet.width=sheet.height=1
 shared={value:map}
 return shared
}

// World coordinates keep a continuous fracture across a stripe, the tar
// beneath it and the kerb. Only road paint is shed in the worn patches.
const streetWear=`
 vec4 weather=texture2D(wearMap,surface.xz*.047);
 vec4 drifts=texture2D(wearMap,mat2(.013,-.008,.008,.013)*surface.xz);
 float dust=smoothstep(.43,.67,drifts.b*.55+weather.b*.45);
 float sand=weather.a-.5;
 float splitLine=max(weather.r,drifts.r*.63);
 float lip=max(weather.g,drifts.g*.55);
 #ifdef ROAD_PAINT
  if(surface.y<.046){
   float flecks=texture2D(wearMap,surface.xz*.63).b;
   float worn=smoothstep(.47,.59,weather.b*.38+flecks*.62+.36*sand+dust*.06);
   diffuseColor.rgb=mix(diffuseColor.rgb*.50,vec3(.033,.031,.03),worn);
  }
 #endif
 diffuseColor.rgb*=.76+weather.b*.39+.19*sand;
 diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.205,.166,.127)*(.88+.58*sand),
                      clamp(dust*(.52+.36*sand)+lip*.49,0.,1.));
 diffuseColor.rgb*=1.-splitLine*(.80+.34*sand);
`


export function weatherFloor(shader){
 shader.uniforms.wearMap=weatherMask()
 shader.vertexShader='varying vec3 surface;\n'+shader.vertexShader.replace('#include <project_vertex>',`
  #include <project_vertex>
  surface=transformed;
  #ifdef USE_INSTANCING
   surface=(instanceMatrix*vec4(surface,1.)).xyz;
  #endif`)
 shader.fragmentShader='varying vec3 surface; uniform sampler2D wearMap;\n'+shader.fragmentShader
  .replace('#include <color_fragment>', '#include <color_fragment>\n'+streetWear)
}
