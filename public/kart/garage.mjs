// The number used on the radio is the player's seat. The suit and body
// trim identify the kart, independently of the driver's colour.
export const KARTS=[
 {id:'vector',name:'벡터',type:'균형형',accent:'#c3e6ff',power:1,grip:1,top:1},
 {id:'bolt',name:'볼트',type:'가속형',accent:'#ffb83f',power:1.18,grip:.98,top:.95},
 {id:'iris',name:'아이리스',type:'코너형',accent:'#54f0c2',power:.95,grip:1.15,top:.98},
 {id:'nova',name:'노바',type:'속도형',accent:'#d5a7ff',power:.91,grip:.96,top:1.065}
]
export const VIEWS=['3인칭','차체 위','1인칭']
export function selection(input){
 return {kart:KARTS.find(k=>k.id===input?.kart)?.id||KARTS[0].id,
   view:Number.isInteger(input?.view)&&VIEWS[input.view]?input.view:0}
}
export const spec=id=>KARTS.find(k=>k.id===id)||KARTS[0]

export function garage(el,t,onChange){
 let choice=selection(),locked=false
 const karts=document.createElement('div'),views=document.createElement('div')
 for(const [group,list,key] of [[karts,KARTS,'kart'],[views,VIEWS,'view']]){
  group.setAttribute('role','group')
  group.setAttribute('aria-label',t(key==='kart'?'카트 선택':'시점 전환'))
  for(const [i,item] of list.entries()){
   const button=document.createElement('button')
   button.type='button'
   if(key==='kart'){
    button.style.setProperty('--paint',item.accent)
    button.innerHTML='<svg viewBox="0 0 58 24" aria-hidden="true"><path fill="currentColor" d="M2 5V2h11l3 5 11 1 6 5 17 1 7 4v2H4l-2-3 4-5V6Z"/><path fill="#031524" d="m18 11 8-1 6 5h-9Z"/><g fill="#07131c" stroke="#a6bccd" stroke-width="1.5"><circle cx="12" cy="17" r="6"/><circle cx="45" cy="17" r="5.5"/></g></svg>'
    const title=document.createElement('strong'),hint=document.createElement('small')
    title.textContent=t(item.name);hint.textContent=t(item.type);button.append(title,hint)
   }else button.textContent=t(item)
   button.onclick=()=>{
    if(locked)return
    choice={...choice,[key]:key==='kart'?item.id:i}
    paint()
    onChange(choice)
   }
   group.append(button)
  }
  el.append(group)
 }
 function paint(){
  for(const [i,b] of [...karts.children].entries())b.setAttribute('aria-pressed',String(choice.kart===KARTS[i].id))
  for(const [i,b] of [...views.children].entries())b.setAttribute('aria-pressed',String(choice.view===i))
 }
 paint()
 return {
  set(value){choice=selection(value);paint()},
  lock(value){
   if(locked===value)return
   locked=value
   for(const b of el.querySelectorAll('button'))b.disabled=value
  },
  get value(){return choice}
 }
}
