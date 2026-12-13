import {$} from '/seoul/shell.js'

// The static phone page owns the first paint and recovery control, even if
// the game bundle never arrives. The display keeps its lobby progress bar.
export function loadingScreen(){
 const overlay=$('entry')
 let done=false
 function progress(percent,label,detail){
  $('load').querySelector('progress').value=percent/100
  $('loadLabel').textContent=label+' · '+percent+'%'
  if(!overlay||done)return
  if($('entryStatus').textContent!==label)$('entryStatus').textContent=label
  $('entryDetail').textContent=detail
  $('entryPercent').textContent=percent+'%'
  $('entryTrack').setAttribute('aria-valuenow',percent)
  $('entryFill').style.transform='scaleX('+percent/100+')'
 }
 function suspend(stop){
  if(!overlay||done)return
  overlay.hidden=true
  if(stop)overlay.stop()
 }
 function resume(){
  if(overlay&&!done)overlay.hidden=false
 }
 function finish(){
  if(!overlay||done)return
  progress(100,'준비 완료','경기장에 입장합니다.')
  done=true
  overlay.stop()
  requestAnimationFrame(()=>{
   overlay.classList.add('done')
   setTimeout(()=>overlay.remove(),300)
  })
 }
 return {progress,resume,suspend,finish,get active(){return !!overlay&&!done}}
}
