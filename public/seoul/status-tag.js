import * as T from 'three'

// One canvas per entity, reused by all cameras. Never upload a new texture
// just because the player or camera moved.
export function statusTag(label,color,maxHP=100){
 const canvas=document.createElement('canvas')
 canvas.width=288;canvas.height=104
 const ctx=canvas.getContext('2d')
 const map=new T.CanvasTexture(canvas)
 map.colorSpace=T.SRGBColorSpace
 const sprite=new T.Sprite(new T.SpriteMaterial({map,fog:false,depthWrite:false,toneMapped:false}))
 let last
 sprite.setHP=(hp,nextLabel=label,nextColor=color)=>{
  if(hp===last&&label===nextLabel&&color===nextColor)return
  label=nextLabel;color=nextColor;last=hp
  ctx.clearRect(0,0,288,104)
  ctx.fillStyle='#071013ed'
  ctx.beginPath();ctx.roundRect(0,0,288,104,16);ctx.fill()
  ctx.font='900 47px sans-serif';ctx.textBaseline='middle'
  ctx.textAlign='left'
  ctx.fillStyle=color;ctx.fillText(label,14,40,108)
  // Some of the 50 player colors are dark. Lighten the glyphs while
  // retaining the original hue on the plate and locator.
  ctx.fillStyle='#ffffff63';ctx.fillText(label,14,40,108)
  ctx.textAlign='right';ctx.fillStyle='white';ctx.fillText(hp+' HP',274,40,151)
  ctx.fillStyle='#445157';ctx.fillRect(15,75,258,14)
  const ratio=hp/maxHP
  ctx.fillStyle=ratio<=.34?'#ff6b52':ratio<=.67?'#ffc454':color
  ctx.fillRect(15,75,258*ratio,14)
  if(maxHP<=10){
   ctx.fillStyle='#071013'
   for(let i=1;i<maxHP;i++)ctx.fillRect(15+Math.round(258*i/maxHP)-3,75,6,14)
  }
  map.needsUpdate=true
 }
 return sprite
}
