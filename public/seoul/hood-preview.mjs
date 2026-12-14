// Direction taps are resolved on the server, which accepts shared characters.
// Acknowledgements and GLB loads can finish several frames apart. Keep only
// the final acknowledged choice, and commit its labels and mesh together.
export function hoodPreview(){
 let requested=null,shown=null,outstanding=0,dirty=false
 return {
  reset(){
   requested=shown=null;outstanding=0;dirty=false
  },
  leave(){
   shown=null;outstanding=0;dirty=requested!==null
  },
  step(){outstanding++},
  acknowledge(index){
   // Even a return to the visible hood cancels a pending preload.
   requested=index;dirty=true
   if(outstanding)outstanding--
  },
  update(present){
   if(outstanding||!dirty||!present(requested))return false
   shown=requested;dirty=false
   return true
  },
  get requested(){return requested},
  get shown(){return shown},
  get choosing(){return outstanding>0},
  get waiting(){return outstanding>0||dirty||shown===null}
 }
}
