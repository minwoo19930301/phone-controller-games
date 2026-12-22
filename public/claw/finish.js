// 뽑기 기계 재질: 봉제(sheen), 유광 플라스틱(clearcoat), 크롬, 펠트 바닥, 맑은 아크릴.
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
 const plush=new T.MeshPhysicalMaterial({vertexColors:true,roughness:.95,sheen:.75,sheenRoughness:.38,sheenColor:0xffffff,
  normalMap:fuzz(),normalScale:new T.Vector2(1.25,1.25)})
 plush.normalMap.repeat.set(2,1)
 // 보풀 빛은 인형 색을 따라가야 색이 바래지 않습니다.
 plush.onBeforeCompile=s=>{
  s.fragmentShader=s.fragmentShader.replace('#include <lights_physical_fragment>',
   '#include <lights_physical_fragment>\nmaterial.sheenColor*=diffuseColor.rgb*.85+.05;')
 }
 const gloss=new T.MeshPhysicalMaterial({vertexColors:true,roughness:.3,clearcoat:1,clearcoatRoughness:.07})
 const plastic=new T.MeshPhysicalMaterial({roughness:.42,clearcoat:1,clearcoatRoughness:.07})
 const chrome=new T.MeshStandardMaterial({metalness:1,roughness:.2})
 const felt=new T.MeshPhysicalMaterial({roughness:1,sheen:.3,sheenRoughness:.6,sheenColor:0x8f7ad8,normalMap:fuzz()})
 felt.normalMap.repeat.set(14,7)
 // 유리는 빛을 더하지 않고 아주 옅게만 색을 입혀 인형 색이 바래지 않게 합니다.
 const glass=new T.MeshStandardMaterial({color:0xbfe8ff,metalness:0,roughness:.05,transparent:true,opacity:.09,depthWrite:false})
 // 앞벽은 거의 투명하게 두고 금색 난간과 기둥으로 벽을 알립니다.
 const acrylic=new T.MeshStandardMaterial({color:0xffd6e8,roughness:.2,transparent:true,opacity:.09,depthWrite:false})
 return {plush,gloss,plastic,chrome,felt,glass,acrylic}
}
