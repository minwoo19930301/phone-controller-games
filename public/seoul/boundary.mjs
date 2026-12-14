import * as T from 'three'
import {BOUNDS} from './arena.mjs'

export const WALL_RANGE=18
const {minX,maxX,minZ,maxZ}=BOUNDS
export const edgeDistance=p=>Math.min(p.x-minX,maxX-p.x,p.z-minZ,maxZ-p.z)

// The four inward faces share one draw. Fade out the distant sections as
// well as the top. When a chase camera crosses the edge behind its player,
// back-face culling keeps the player's view free of the red wash.
export function buildBoundary(root){
 const positions=[],indices=[]
 const corners=[[minX,minZ],[maxX,minZ],[maxX,maxZ],[minX,maxZ]]
 for(let i=0;i<4;i++){
  const [x,z]=corners[i],[u,v]=corners[(i+1)%4],j=i*4
  positions.push(x,-1,z,u,-1,v,u,26,v,x,26,z)
  indices.push(j,j+1,j+2,j,j+2,j+3)
 }
 const geometry=new T.BufferGeometry()
 geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
 geometry.setIndex(indices)
 const focus=new T.Vector3()
 const material=new T.ShaderMaterial({
  transparent:true,depthWrite:false,toneMapped:false,
  uniforms:{focus:{value:focus},reach:{value:WALL_RANGE}},
  vertexShader:`
   varying vec3 pos;
   void main(){
    pos=position;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
   }`,
  fragmentShader:`
   varying vec3 pos;
   uniform vec3 focus;
   uniform float reach;
   void main(){
    float fade=1.-smoothstep(3.,reach,distance(pos.xz,focus.xz));
    fade*=1.-smoothstep(3.,10.,pos.y-focus.y);
    if(fade<.01)discard;
    vec2 uv=vec2(pos.x+pos.z,pos.y)*.65;
    vec2 line=abs(fract(uv+.5)-.5)/max(fwidth(uv),vec2(.001));
    float grid=1.-smoothstep(.1,1.5,min(line.x,line.y));
    float band=1.-smoothstep(.082,.108,abs(pos.y-1.27));
    float dash=step(.44,fract((uv.x+uv.y)*2.5));
    float base=1.-smoothstep(.12,.22,pos.y);
    float bright=max(base,band*(.55+.45*dash));
    gl_FragColor=vec4(1.,.012+.12*bright,.029+.063*bright,fade*(.28+.29*grid+.48*bright));
    #include <colorspace_fragment>
   }`
 })
 const mesh=new T.Mesh(geometry,material)
 mesh.name='경기장 경계';mesh.visible=false;root.add(mesh)
 return {mesh,update(p){
  mesh.visible=!!p?.alive&&edgeDistance(p)<WALL_RANGE
  if(mesh.visible)focus.set(p.x,p.y||0,p.z)
 }}
}
