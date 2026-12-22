// 뽑기 기계 재질: 봉제(sheen), 유광 플라스틱(clearcoat), 크롬, 펠트 바닥, 유리.
import * as T from 'three'
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js'

export function environment(renderer){
 const room=new RoomEnvironment(),pmrem=new T.PMREMGenerator(renderer)
 const map=pmrem.fromScene(room,.03).texture
 pmrem.dispose();room.dispose()
 return map
}
function canvas(w,h,draw){
 const c=document.createElement('canvas')
 c.width=w;c.height=h;draw(c.getContext('2d'),w,h)
 return new T.CanvasTexture(c)
}
// 잔털 요철: 무작위 높이를 흐린 뒤 기울기를 노멀 맵으로 바꿉니다.
function fuzz(size=256){
 let seed=7
 const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
 let h=Float32Array.from({length:size*size},rand)
 const at=(a,x,y)=>a[((y+size)%size)*size+(x+size)%size]
 h=h.map((v,i)=>{const x=i%size,y=i/size|0;return (v*2+at(h,x+1,y)+at(h,x,y+1)+at(h,x+1,y+1))/5})
 const t=canvas(size,size,c=>{
  const img=c.createImageData(size,size)
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
   const i=(y*size+x)*4
   img.data[i]=128+(at(h,x-1,y)-at(h,x+1,y))*220
   img.data[i+1]=128+(at(h,x,y+1)-at(h,x,y-1))*220
   img.data[i+2]=255;img.data[i+3]=255
  }
  c.putImageData(img,0,0)
 })
 t.wrapS=t.wrapT=T.RepeatWrapping
 return t
}
export function finish(){
 const plush=new T.MeshPhysicalMaterial({roughness:.96,sheen:1,sheenRoughness:.32,sheenColor:0xffffff,
  normalMap:fuzz(),normalScale:new T.Vector2(1.4,1.4)})
 plush.normalMap.repeat.set(2,1)
 // 보풀 빛은 인형 색을 따라가야 색이 바래지 않습니다.
 plush.onBeforeCompile=s=>{
  s.fragmentShader=s.fragmentShader.replace('#include <lights_physical_fragment>',
   '#include <lights_physical_fragment>\nmaterial.sheenColor*=diffuseColor.rgb*.9+.22;')
 }
 const plastic=new T.MeshPhysicalMaterial({roughness:.42,clearcoat:1,clearcoatRoughness:.07})
 const chrome=new T.MeshStandardMaterial({metalness:1,roughness:.13})
 const felt=new T.MeshPhysicalMaterial({roughness:1,sheen:.5,sheenRoughness:.6,sheenColor:0xb9a0ff,normalMap:fuzz()})
 felt.normalMap.repeat.set(14,7)
 const streaks=canvas(256,256,(c,w,h)=>{
  c.fillStyle='#000';c.fillRect(0,0,w,h)
  for(const [x,width,alpha] of [[20,44,.55],[80,9,.4],[170,26,.28]]){
   c.fillStyle=`rgba(210,240,255,${alpha})`
   c.beginPath();c.moveTo(x+70,0);c.lineTo(x+70+width,0);c.lineTo(x+width,h);c.lineTo(x,h);c.fill()
  }
 })
 streaks.colorSpace=T.SRGBColorSpace
 // transmission 대신 가산 합성: 유리 뒤는 그대로 두고 반사광만 얹습니다.
 const glass=new T.MeshStandardMaterial({color:0x000000,roughness:.04,transparent:true,depthWrite:false,
  blending:T.AdditiveBlending,emissive:0x9fd8ff,emissiveMap:streaks,emissiveIntensity:.55})
 return {plush,plastic,chrome,felt,glass}
}
