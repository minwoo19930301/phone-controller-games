// 폰 기울기를 집게 방향(-1~1)으로 바꾸는 순수 함수. 폰과 node 테스트가 같이 씁니다.
// deviceorientation 의 beta·gamma 로 "위쪽" 벡터를 만들고, 중앙을 맞춘 자세에서 얼마나 기울었는지 봅니다.
export const DEAD=4,FULL=20
const RD=Math.PI/180
export function upVector(beta,gamma){
 const b=beta*RD,g=gamma*RD
 return [-Math.cos(b)*Math.sin(g),Math.sin(b),Math.cos(b)*Math.cos(g)]
}
// 중앙 자세를 들고 있습니다. 화면이 돌아갔다는 알림은 폰을 아직 돌리는 중에 오므로,
// 손이 멈출 때까지 잠깐은 중앙을 계속 새로 잡고 집게는 세워 둡니다.
export const SETTLE=700
export function tracker(){
 let neutral=null,until=-1
 return {
  center(up){neutral=up},
  turned(now){until=now+SETTLE},
  read(up,now,angle){
   if(!neutral||now<until){neutral=up;return [0,0]}
   return stick(up,neutral,angle)
  }
 }
}
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
// angle 은 screen.orientation.angle. x 는 화면 오른쪽, z 는 몸쪽(+)입니다.
export function stick(now,neutral,angle=0){
 const a=angle*RD,right=[Math.cos(a),-Math.sin(a),0]
 const d=dot(right,neutral)
 let r=right.map((v,i)=>v-neutral[i]*d)
 const len=Math.hypot(...r)
 if(len<.2)return [0,0]
 r=r.map(v=>v/len)
 const u=cross(neutral,r),base=dot(now,neutral)
 const roll=-Math.atan2(dot(now,r),base)/RD // 오른쪽을 내리면 +
 const pitch=Math.atan2(dot(now,u),base)/RD // 윗부분을 앞으로 숙이면 -
 const size=Math.hypot(roll,pitch)
 if(size<=DEAD)return [0,0]
 const power=Math.min(1,(size-DEAD)/(FULL-DEAD))
 return [roll/size*power,pitch/size*power]
}
