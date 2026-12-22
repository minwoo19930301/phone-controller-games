// 뽑기 기계의 규칙만 모은 파일입니다. 화면도 물리 엔진도 모릅니다(node 테스트가 그대로 읽습니다).
export const BOX={w:12,d:6.4,wall:.78,trough:1.45,rail:3.95}
export const CHUTE_Z=BOX.d/2+BOX.trough*.52
export const durations=[60,90,120]
export const clamp=(n,a,b)=>Math.max(a,Math.min(b,n))

// 인형 종류. parts 는 물리 모양(b=공, r=둥근 상자)이고 화면의 인형도 같은 크기로 그립니다.
// w 는 뽑는 비중, d 는 밀도(머리가 무거우면 잘 굴러요), f 는 마찰.
export const toys=[
 {id:'bun',name:'딸기 토끼',body:'#ff8db4',detail:'#fff0db',points:100,w:17,f:1,parts:[{b:.39,y:0,d:1.1},{b:.29,y:.40,d:.8}]},
 {id:'bear',name:'쿠키 곰',body:'#cf8748',detail:'#ffdda2',points:100,w:17,f:1.1,parts:[{b:.42,y:0,d:1.2},{b:.30,y:.43,d:1}]},
 {id:'duck',name:'레몬 오리',body:'#ffc928',detail:'#ff7f30',points:100,w:17,f:.85,parts:[{b:.38,y:0,d:.75},{b:.26,y:.37,d:.9}]},
 {id:'kitty',name:'포도 고양이',body:'#9d8bf4',detail:'#f9ebff',points:100,w:17,f:1,parts:[{r:[.36,.33,.33],round:.16,y:0,d:.95}]},
 {id:'frog',name:'멜론 쿠션',body:'#4fd394',detail:'#eaffc4',points:100,w:17,f:1.15,parts:[{r:[.45,.24,.40],round:.15,y:0,d:.85}]},
 {id:'panda',name:'왕 판다',body:'#eef8ff',detail:'#30456e',points:200,w:10,f:1,parts:[{b:.49,y:0,d:1.15},{b:.35,y:.49,d:1}]},
 {id:'star',name:'왕관 곰',body:'#ffa812',detail:'#fff4b8',points:300,w:5,f:.72,parts:[{b:.41,y:0,d:1.05},{b:.31,y:.42,d:1.5}]},
]

// 난이도. grip 은 바닥에서 조일 때의 힘(갈퀴 토크), weak 는 올라가며 남는 힘의 비율,
// relax 는 그때 갈퀴가 벌어지는 각도, strong 은 가끔 끝까지 힘이 안 풀리는 판의 확률, swing 은 줄 흔들림의 크기.
export const levels={
 easy:{id:'easy',name:'쉬움',grip:21,weak:.36,relax:.6,strong:.11,swing:.55},
 normal:{id:'normal',name:'보통',grip:18,weak:.275,relax:.705,strong:.065,swing:.8},
 hard:{id:'hard',name:'어려움',grip:15,weak:.245,relax:.755,strong:.04,swing:1},
}

// 갈퀴 각도(라디안). 음수는 벌림, 양수는 오므림.
export const OPEN=-.5,SHUT=.62
export const timing={close:.75,hold:.22,fade:.75,release:.75,openAt:.12}
export const speeds={aim:3.6,down:3.3,up:2.3,travel:2.7,back:5.4}

// 한 번의 뽑기에 쓸 힘을 정합니다. 같은 난수면 같은 결과입니다.
export function planGrip(level,rand){
 const strong=rand()<level.strong
 return {strong,full:level.grip*(.9+rand()*.2),weak:strong?1:clamp(level.weak+(rand()-.5)*.2,.15,.9),wobble:rand()*6.283}
}
// 힘이 빠지면 갈퀴가 실제로 조금 벌어집니다. 끝까지 안 풀리는 판은 그대로입니다.
export function angleAt(plan,phase,t,relax){
 if(plan.strong||(phase!=='up'&&phase!=='travel'))return SHUT
 const k=phase==='travel'?1:clamp((t-.12)/timing.fade,0,1)
 return SHUT-relax*k
}
// phase 와 그 안에서 지난 시간(초)에 따른 갈퀴 힘.
export function gripAt(plan,phase,t){
 if(phase==='close'||phase==='hold')return plan.full
 if(phase==='up'){const k=clamp((t-.12)/timing.fade,0,1);return plan.full*(1-(1-plan.weak)*k)}
 if(phase==='travel')return plan.full*plan.weak*(plan.strong?1:1-.1*Math.max(0,Math.sin(t*9+plan.wobble)))
 return 0
}

// 투출구: 낮은 벽을 넘어 앞 통로 아래로 떨어져야만 내 것이 됩니다.
export const inTrough=(z)=>z>BOX.d/2
export const fellThrough=(y,z)=>y<-1.1&&inTrough(z)
// 마지막으로 건드린 사람이 너무 오래 전이면 아무의 것도 아닙니다.
export const CREDIT=9
export const creditFor=(prize,now)=>prize.by&&now-prize.byAt<=CREDIT?prize.by:0

// 아깝게 놓친 순간을 가립니다. travelled 는 투출구까지 간 비율(0~1), z 는 인형이 떨어진 앞뒤 위치.
export function slipKind(phase,travelled,z){
 if(z>BOX.d/2-1.35||(phase==='travel'&&travelled>.55))return 'close'
 return 'slip'
}

export function random(seed){
 let s=(seed>>>0)||1
 return ()=>{s=(s+0x6d2b79f5)>>>0;let t=Math.imul(s^(s>>>15),1|s);t^=t+Math.imul(t^(t>>>7),61|t);return ((t^(t>>>14))>>>0)/4294967296}
}

// 줄에 매달린 집게의 흔들림. 레일 가속도의 반대로 밀리고 용수철처럼 돌아옵니다.
export function swingStep(s,v,accel,dt,scale){
 const w=5.4,zeta=.11
 v+=(-accel*scale*.55-w*w*s-2*zeta*w*v)*dt
 s=clamp(s+v*dt,-.55,.55)
 return [s,v]
}
