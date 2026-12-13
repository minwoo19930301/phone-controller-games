import {$} from '/seoul/shell.js'
import {haptics} from '/common/haptics.js'

// Safari has no general vibration API. Use a real, directly operated switch
// for toggles, and describe its limits without claiming a motor was detected.
export function setupTouchFeedback(notice){
 const native=haptics.mode==='ios'&&'switch' in document.createElement('input')
 const canBuzz=haptics.canVibrate
 const test=document.createElement('section')
 test.id='vibrationCheck'
 test.innerHTML='<button type="button">진동 테스트</button><span role="status"></span>'
 const status=test.querySelector('span'),tryButton=test.querySelector('button')
 $('manual').querySelector('h2').after(test)
 const describe=text=>{status.textContent=text}
 if(native){
  const toggle=document.createElement('label')
  toggle.className='native-feedback'
  toggle.innerHTML='햅틱 <input type="checkbox" switch>'
  const input=toggle.querySelector('input')
  const aim=document.createElement('label')
  aim.id='aim'
  aim.className='aim-switch'
  aim.innerHTML='<input type="checkbox" switch aria-label="조준"><span>조준</span>'
  $('aim').replaceWith(aim)
  const sync=()=>{
   input.checked=haptics.enabled
   aim.querySelector('input').toggleAttribute('switch',haptics.enabled)
  }
  sync()
  input.onchange=()=>{
   haptics.setEnabled(input.checked)
   sync()
   notice(input.checked?'조준 스위치 햅틱 켜짐 · 자동 진동은 지원되지 않아요':'조준 스위치 햅틱 꺼짐')
  }
  addEventListener('storage',sync)
  $('tools').prepend(toggle)
  tryButton.hidden=true
  describe('이 브라우저에서는 조준 스위치를 직접 누를 때만 햅틱을 지원해요. 발사와 피해는 소리와 화면으로 알려드려요.')
 }else if(canBuzz){
  const toggle=haptics.mountToggle(null,{preview:false})
  $('tools').prepend(toggle)
  let outcome=''
  haptics.onEvent(e=>{outcome=e.did})
  const check=()=>{
   if(!haptics.enabled)return '진동이 꺼져 있어요. 오른쪽 위에서 켜 주세요.'
   haptics.buzz([120,75,120],{noFlash:true,noTone:true})
   if(outcome==='blocked'||outcome==='unsupported')return '브라우저에서 진동을 허용하지 않았어요. 다른 브라우저에서 열어 보세요.'
   return '두 번 울리지 않으면 기기의 진동 설정을 확인해 주세요.'
  }
  tryButton.onclick=()=>describe(check())
  toggle.addEventListener('click',()=>{const text=check();describe(text);notice(text)})
  describe('이 휴대폰에서 진동이 두 번 오는지 확인해 보세요.')
 }else{
  tryButton.hidden=true
  describe('이 브라우저에서는 자동 진동을 쓸 수 없어요. 소리와 화면으로 알려드려요.')
 }
 return pattern=>{
  if(!pattern)return
  if(canBuzz)haptics.buzz(pattern,{noFlash:true,noTone:true})
 }
}
