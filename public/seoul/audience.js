import {$} from './shell.js'
import {say,tint} from './hud.js'
import {seatCode,seatName,seatLabel} from './names.mjs'

// Build the directory only while someone is choosing a camera. Retain the
// same buttons while HP and respawn timers change so focus and scroll survive.
export function createAudience(phone,choose){
 const menu=$('seatMenu'),list=$('seatList'),teams=$('seatTeams')
 const count=$('chooseSeat'),watch=$('watchSeat'),zoom=$('expandQR')
 const entries=new Map()
 let state,focus,source,team='',lastPaint=0,enabled
 function close(){
  menu.hidden=true
  source?.setAttribute('aria-expanded','false')
 }
 function paint(){
  if(menu.hidden)return
  teams.hidden=!state.teams
  if(!state.teams)team=''
  for(const b of teams.children)b.setAttribute('aria-pressed',String(team===b.dataset.side))
  const players=state.players.slice().sort((a,b)=>a.slot-b.slot)
  const present=new Set(players.map(p=>p.slot))
  for(const [slot,entry] of entries){
   if(present.has(slot))continue
   entry.button.remove();entries.delete(slot)
  }
  for(const [index,p] of players.entries()){
   let entry=entries.get(p.slot)
   if(!entry){
    const button=document.createElement('button')
    button.type='button';button.dataset.slot=p.slot
    const seat=document.createElement('b'),text=document.createElement('span'),hp=document.createElement('small')
    button.append(seat,text,hp)
    button.onclick=()=>{close();choose(p.slot)}
    list.insertBefore(button,list.children[index]||null)
    entry={button,seat,text,hp}
    entries.set(p.slot,entry)
   }
   const {button,seat,text,hp}=entry
   const hidden=!!team&&p.team!==team
   if(button.hidden!==hidden)button.hidden=hidden
   if(hidden)continue
   const status=p.alive?p.hp+' HP':p.respawnAt?'부활 '+Math.max(1,Math.ceil(p.respawnAt-state.time))+'초':'탈락'
   const user=seatName(p.slot)
   const current=p.slot===focus
   const title=seatLabel(p)+' · '+status
   if(entry.current!==current){
    entry.current=current
    button.setAttribute('aria-current',String(current))
   }
   if(entry.title===title)continue
   say(seat,seatCode(p))
   say(text,p.bot?'AI':user===p.slot+'P'?'':user)
   say(hp,status)
   button.disabled=!p.alive
   button.style.setProperty('--seat',tint(p))
   entry.title=button.title=title
  }
  lastPaint=performance.now()
 }
 function toggle(trigger){
  if(!menu.hidden){close();return}
  if(!state||trigger.disabled)return
  source=trigger;team=''
  source.setAttribute('aria-expanded','true')
  menu.hidden=false;paint()
  list.scrollTop=0
  const active=entries.get(focus)?.button
  if(active&&!active.disabled)active.scrollIntoView({block:'nearest',inline:'nearest'})
  $('seatClose').focus({preventScroll:true})
 }
 function expand(yes){
  if(!zoom)return
  zoom.setAttribute('aria-pressed',String(yes))
  zoom.title=yes?'참가 QR 작게 보기':'참가 QR 크게 보기'
  zoom.setAttribute('aria-label',zoom.title)
  $('joinLive').classList.toggle('enlarged',yes)
 }
 function reset(){close();expand(false);state=null}
 function shrink(){expand(false)}
 if(zoom)zoom.onclick=()=>expand(zoom.getAttribute('aria-pressed')!=='true')
 count.onclick=()=>toggle(count)
 watch.onclick=()=>toggle(watch)
 $('seatClose').onclick=()=>{close();source?.focus({preventScroll:true})}
 for(const b of teams.children)b.onclick=()=>{team=b.dataset.side;paint();list.scrollTop=0}
 $('trackView').onclick=()=>choose(Number($('tracked').dataset.slot))
 document.addEventListener('pointerdown',e=>{
  if(!menu.hidden&&!menu.contains(e.target)&&!source.contains(e.target))close()
  if(zoom&&zoom.getAttribute('aria-pressed')==='true'&&!zoom.contains(e.target))expand(false)
 },true)
 document.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return
  if(menu.hidden&&zoom?.getAttribute('aria-pressed')!=='true')return
  // Escape dismisses the picker or QR first. Keep the room exit dialog closed.
  e.preventDefault();e.stopPropagation()
  if(!menu.hidden){close();source?.focus({preventScroll:true})}
  expand(false)
 })
 function update(s,mode,watching,current){
  state=s
  focus=mode==='follow'||mode==='director'?current:0
  const canWatch=s.phase==='playing'&&s.players.length>1&&(watching||!phone&&!s.keyboard)
  if(enabled!==canWatch){
   enabled=canWatch
   count.disabled=!canWatch
   count.title=canWatch?'선수 시점 고르기':''
   watch.disabled=!canWatch
   $('cycle').hidden=!canWatch
  }
  if(!menu.hidden){
   if(!canWatch)close()
   else if(performance.now()-lastPaint>=200)paint()
  }
 }
 return {update,reset,close,shrink}
}
