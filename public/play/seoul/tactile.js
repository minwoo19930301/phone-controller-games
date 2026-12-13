import {$} from '/seoul/shell.js'
import {haptics} from '/common/haptics.js'

// Keep the live toolbar compact. The help panel has room for a full test and
// explanation without taking space from the aiming controls.
export function setupTouchFeedback(notice){
 const test=document.createElement('section')
 test.id='vibrationCheck'
 test.innerHTML='<span role="status"></span>'
 const status=test.querySelector('span')
 $('manual').querySelector('h2').after(test)
 const describe=text=>{status.textContent=text}
 if(haptics.capability==='switch'){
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
   notice(input.checked?haptics.testMessage('switch'):'조준 스위치 햅틱 꺼짐')
  }
  addEventListener('storage',sync)
  $('tools').prepend(toggle)
  const control=haptics.mountToggle(null)
  test.prepend(control)
  describe('조준 스위치를 직접 눌러 햅틱을 확인하세요. 발사와 피격은 자동 진동 대신 소리와 화면으로 알려드려요.')
 }else if(haptics.canVibrate){
  const toggle=haptics.mountToggle(null,{preview:false})
  $('tools').prepend(toggle)
  const button=document.createElement('button')
  button.type='button'
  button.textContent='진동 테스트'
  test.prepend(button)
  const check=()=>haptics.testMessage(haptics.testVibration())
  button.onclick=()=>describe(check())
  toggle.addEventListener('click',()=>{
   const text=haptics.enabled?check():'진동이 꺼져 있어요. 오른쪽 위에서 다시 켤 수 있어요.'
   describe(text);notice(text)
  })
  describe('테스트를 누른 뒤 이 휴대폰에 진동이 두 번 오는지 확인해 보세요.')
 }else{
  $('tools').prepend(haptics.mountToggle(null))
  describe(haptics.testMessage('unsupported'))
 }
 return pattern=>{
  if(pattern&&haptics.canVibrate)haptics.buzz(pattern,{noFlash:true,noTone:true})
 }
}
