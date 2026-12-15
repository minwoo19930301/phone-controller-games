// The catcher looks toward centre. Screen-right is first base (negative world X).
const $=id=>document.getElementById(id);
export function teamPad(socket,send) {
  let state={},slot=0,role='',pointer=null,stick=null,timer=0,pass=0;
  const pad=$('fieldPad'),knob=$('fieldKnob');
  function transmit(){
    if(stick&&socket.connected)socket.volatile.emit('c2d',{event:'field_move',data:stick});
  }
  function stop(){
    if(pointer===null)return;
    pointer=null; stick={x:0,z:0}; transmit();stick=null;
    knob.style.transform='none';clearInterval(timer);
  }
  function move(e){
    if(e.pointerId!==pointer)return;
    const r=pad.getBoundingClientRect(),x=e.clientX-r.x-r.width/2,y=e.clientY-r.y-r.height/2;
    const radius=r.width*.32,k=1/Math.max(radius,Math.hypot(x,y));
    stick={x:-x*k,z:-y*k};
    knob.style.transform='translate('+x*k*radius+'px,'+y*k*radius+'px)';
  }
  pad.onpointerdown=e=>{
    if(pointer!==null||role!=='field')return;
    e.preventDefault();pointer=e.pointerId;
    pad.setPointerCapture(pointer);move(e);transmit();
    timer=setInterval(transmit,66);
  };
  pad.onpointermove=move;
  pad.onpointerup=pad.onpointercancel=pad.onlostpointercapture=stop;
  window.addEventListener('blur',stop);
  const passes=[...document.querySelectorAll('[data-base]')];
  for(const button of passes)button.onclick=()=>{
    if(state.sub!=='hit'||role!=='field')return;
    pass=Number(button.dataset.base);
    send('field_pass',{n:state.n,base:pass});
    for(const b of passes)b.classList.toggle('chosen',b===button);
  };
  $('btnSteal').onclick=()=>send('steal',{n:state.n});
  $('btnBunt').onclick=()=>send('bunt',{n:state.n});
  const canvas=$('fieldMap'),g=canvas.getContext('2d');
  const pos=(x,z)=>[300-x*3.05,386-z*3.05];
  function disk(x,z,r,color){
    g.beginPath();g.arc(...pos(x,z),r,0,Math.PI*2);g.fillStyle=color;g.fill();
  }
  socket.on('field_frame',frame=>{
    if(role!=='field'||!state.team)return;
    g.clearRect(0,0,600,420);
    g.beginPath();g.moveTo(300,386);g.arc(300,386,347,-3*Math.PI/4,-Math.PI/4);
    g.closePath();g.fillStyle='#144f43';g.fill();g.strokeStyle='#b5eedf';g.lineWidth=2;g.stroke();
    g.beginPath();g.moveTo(300,386);g.arc(300,386,141,-3*Math.PI/4,-Math.PI/4);g.closePath();
    g.fillStyle='#b47d50';g.fill();
    const bases=[[0,0],[-19.4,19.4],[0,38.8],[19.4,19.4]];
    g.beginPath();
    for(const b of bases)g.lineTo(...pos(...b));
    g.closePath();g.fillStyle='#316b48';g.fill();g.strokeStyle='#fff';g.stroke();
    bases.forEach(([x,z],i)=>disk(x,z,8,state.bases?.[i-1]?'#ffd952':'white'));
    if(frame.target)disk(...frame.target,17,'#ffc85399');
    for(const [id,x,z] of frame.field){
      disk(x,z,id===slot?22:16,id===slot?'#ffd453':'#113050');
      g.font='bold 17px sans-serif';g.textAlign='center';g.textBaseline='middle';
      g.fillStyle=id===slot?'#142638':'white';
      g.fillText(id===slot?'나':id>100?'AI':id+'P',...pos(x,z));
    }
    if(frame.ball){const [x,,z]=frame.ball;disk(x,z,10,'#071729');disk(x,z,7,'white');}
    $('fieldCue').textContent=frame.holder===slot?'포구! 송구할 곳을 선택하세요':frame.pass?'송구 중':frame.target?'노란 낙하지점으로 이동 · 미리 송구 선택 가능':'이동하면 가까운 공을 자동으로 잡아요';
  });
  return function update(s,id,r){
    if(s.n!==state.n||r!==role) {pass=0;for(const b of passes)b.classList.remove('chosen');}
    state=s;slot=id;role=r;
    if(role!=='field')stop();
    const active=s.phase==='playing'&&!!s.team;
    $('teamBar').hidden=!active;
    $('teamButtons').hidden=!active||!['bat','runner'].includes(r);
    if(!active)return;
    const t=s.team,side=t.sides.findIndex(row=>row.includes(id));
    const label=t.slots.find(([n])=>n===slot)?.[1]||({bat:'타자',pitch:'투수',runner:(s.bases.indexOf(id)+1)+'루 주자'})[r]||(id===t.batNext?'다음 타자':'대기');
    $('teamBar').textContent=(side===0?'블루':side===1?'레드':'관전')+' · '+label+'　'+t.runs.join(' : ')+'　'+s.inning+'회'+(t.attack?'말':'초');
    $('teamBar').style.color=side===0?'#78cdff':'#ff8e84';
    $('fieldTitle').textContent=label;
    const waiting=!['await','pitch'].includes(s.sub);
    $('btnBunt').hidden=r!=='bat';
    $('btnBunt').disabled=waiting;
    $('btnBunt').textContent=t.bunt?'번트 취소':'번트';
    $('btnBunt').classList.toggle('chosen',t.bunt);
    const from=[2,1].find(i=>s.bases[i-1]&&!s.bases[i]&&(r==='bat'||id===s.bases[i-1]));
    $('btnSteal').disabled=waiting||!from;
    $('btnSteal').textContent=t.steal?'도루 취소':from?(from+1)+'루 도루':'도루';
    $('btnSteal').classList.toggle('chosen',!!t.steal);
    for (const b of passes)b.disabled=s.sub!=='hit';
  };
}
