import { t } from '/common/i18n.js';
import { CATEGORIES } from './words.mjs';
import { SKETCHES } from './sketches.mjs';
import { createPracticePad } from './practice-pad.js';
import { paintStrokes, PAPER } from './strokes.mjs';

const icons = {
  draw:'<path d="M16 69l5-20L65 5l15 15-44 44z" fill="#ffda59"/><path d="M21 49l15 15m21-51 15 15M29 54l35-35"/><path d="M16 69C-5 80 55 64 76 73" stroke="#fffdf6"/>',
  guess:'<circle cx="35" cy="32" r="25" fill="#8df2d9"/><path d="M53 50l23 23" stroke="#fffdf6" stroke-width="10"/><path d="M27 25c1-10 18-9 17 0-1 6-9 5-9 11m0 8v1"/>'
};
const node = (tag,cls,text) => {
  const e=document.createElement(tag);
  if(cls) e.className=cls;
  if(text!=null) e.textContent=text;
  return e;
};
function canvas(strokes,size=800) {
  const cv=node('canvas','pr-sheet');
  cv.width=cv.height=size;
  if(strokes) paintStrokes(cv.getContext('2d'),strokes,size,PAPER);
  return cv;
}
export function thumbnail(strokes) {
  return canvas(strokes,400).toDataURL('image/jpeg',.88);
}
function picture(item) {
  if(item.sketch) return canvas(SKETCHES[item.sketch],480);
  const img=node('img','pr-sheet');
  img.alt=item.word;
  img.src=item.picture;
  return img;
}

// Reveal points in pen order. The last third of the timer leaves the full
// sketch in view, even on a device that dropped frames while drawing.
function reveal(canvas, strokes) {
  const count=strokes.reduce((sum,s)=>sum+s.p.length/2,0);
  let last=-1;
  return progress=>{
    const n=Math.min(count,Math.ceil(count*(.03+progress*1.5)));
    if(last===n) return;
    last=n;
    let budget=n;
    const shown=[];
    for(const stroke of strokes) {
      if(!budget) break;
      const take=Math.min(stroke.p.length/2,budget);
      shown.push(take===stroke.p.length/2?stroke:{...stroke,p:stroke.p.slice(0,take*2)});
      budget-=take;
    }
    paintStrokes(canvas.getContext('2d'),shown,canvas.width,PAPER);
  };
}

export function practiceView(root,{submit,display=false}) {
  let key='', pad, frame=0, expiry=0, mirror=null;
  const clear=()=>{
    cancelAnimationFrame(frame);
    pad?.destroy();
    pad=null; mirror=null;
    root.replaceChildren();
  };
  function close(){
    if(!key) return;
    key=''; clear(); root.hidden=true;
  }
  function show(s, slot) {
    if(!s) return close();
    expiry=performance.now()+s.left;
    const nextKey=s.session+'-'+s.rev+'-'+slot;
    if(nextKey===key)return;
    key=nextKey;
    clear();
    const owner=s.slot===slot, spectator=!owner&&!display;
    root.hidden=false;
    root.dataset.step=s.step;
    const bar=node('div','pr-top');
    const body=node('div','pr-body');
    const foot=node('div','pr-bottom');
    const badge=node('div','pr-badge',t('혼자 연습'));
    const category=CATEGORIES.find(c=>c.id===s.cat);
    const label=node('div','pr-label',t(category?.label || '모든 주제'));
    const timer=node('b','pr-seconds');
    const button=(text,cmd,style='pr-btn',i)=>{
      const b=node('button',style,text);
      b.type='button';
      b.disabled=!owner && !(display&&cmd==='exit');
      b.addEventListener('click',()=>submit('pick',{session:s.session,rev:s.rev,cmd,i}));
      return b;
    };
    const prompt=(a,b)=>{
      const box=node('div','pr-heading');
      box.append(node('h2','',a));
      if(b)box.append(node('p','',b));
      return box;
    };
    if(s.step!=='menu') label.textContent=t(s.mode==='guess'?'그림 맞히기':'그리기')+'  '+s.round+' / '+s.total;
    bar.append(badge,label);
    if(s.duration) bar.append(timer);
    if(!spectator) bar.append(button(t('나가기'),'exit','pr-exit'));
    root.append(bar,body,foot);
    let drawFrame;
    if(spectator){
      body.append(prompt(t('친구가 연습 중이에요'),t('연습이 끝나면 같이 할 수 있어요.')));
      return;
    }
    if(s.step==='menu') {
      body.append(prompt(t('어떤 연습을 할까요?'),owner?t('한 가지를 골라 시작하세요.'):t('폰에서 연습을 골라 주세요.')));
      const modes=node('div','pr-modes');
      for(const mode of ['draw','guess']){
        const b=button('',mode,'pr-mode');
        b.innerHTML='<svg viewBox="0 0 86 82" aria-hidden="true" fill="none" stroke="#102d32" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round">'+icons[mode]+'</svg>';
        const copy=node('span');
        copy.append(node('strong','',t(mode==='draw'?'그리기':'그림 맞히기')),
          node('small','',mode==='draw'?t('그림 3장 · 한 장에 {sec}초',{sec:s.seconds}):t('그림 퀴즈 5개 · 한 문제에 20초')));
        b.append(copy);
        modes.append(b);
      }
      body.append(modes);
    } else if(s.step==='pick') {
      body.append(prompt(t('그릴 제시어를 골라요'),owner?t('고르면 바로 시간이 시작돼요.'):t('폰에서 제시어를 골라 주세요.')));
      const choices=node('div','pr-choices');
      s.choices.forEach((w,i)=>choices.append(button(w,'choose','pr-choice',i)));
      body.append(choices);
      if(owner) body.append(button(t('다른 제시어 보기'),'shuffle','pr-link'));
    } else if(s.step==='draw') {
      label.textContent=s.round+' / '+s.total;
      const word=node('strong','pr-topic',s.word);
      const region=node('div','pr-padbox');
      body.append(word,region);
      if(owner){
        pad=createPracticePad(region,(ev,d)=>submit(ev,{...d,session:s.session,rev:s.rev}));
        pad.setDrawing({r:s.rev,strokes:[]});
        foot.append(button(t('그림 완성'),'done'));
      } else {
        mirror=canvas([]);
        region.append(mirror);
        foot.append(node('span','',t('폰으로 그린 그림이 여기에 보여요.')));
      }
    } else if(s.step==='guess') {
      const region=node('div','pr-page');
      const cv=canvas([]);
      region.append(cv);
      const answers=node('div','pr-options');
      const qs=node('div','pr-choices');
      s.choices.forEach((w,i)=>qs.append(button(w,'choose','pr-choice',i)));
      answers.append(prompt(t('무엇을 그리고 있을까요?')),qs,node('span','pr-counter',t('정답 {n}개 · {pts}점',{n:s.correct,pts:s.score})));
      body.append(region,answers);
      drawFrame=reveal(cv,SKETCHES[s.sketch]);
    } else if(s.step==='review'){
      const {item}=s, quiz=s.mode==='guess';
      const title=quiz ? (item.correct?t('정답!'):item.selection===-1?t('시간이 다 됐어요'):t('아쉬워요!')) : t(item.drawn?'내가 그린 그림':'건너뛴 그림');
      const region=node('div','pr-page');
      region.append(picture(item));
      body.append(prompt(title),region,node('strong','pr-topic',item.word+(item.points?'  +'+item.points:'')));
      if(owner) foot.append(button(t(s.round===s.total?'결과 보기':'다음 문제'),'next'));
    } else if(s.step==='album'){
      const quiz=s.mode==='guess';
      body.append(prompt(quiz?t('정답 {n}개 · {pts}점',{n:s.correct,pts:s.score}):t('나의 그림 모음')));
      const cards=node('div','pr-cards');
      for(const item of s.items){
        const card=node('div','pr-card');
        card.append(picture(item),node('strong','',(quiz?(item.correct?'✓ ':'× '):'')+item.word));
        cards.append(card);
      }
      body.append(cards);
      if(owner)foot.append(button(t('연습 선택'),'menu','pr-exit'),button(t('한 번 더'),s.mode));
    }
    if(s.duration) {
      const animate=()=>{
        const left=Math.max(0,expiry-performance.now());
        const sec=String(Math.ceil(left/1000));
        if(timer.textContent!==sec)timer.textContent=sec;
        timer.classList.toggle('pr-low',left<=5000);
        drawFrame?.(1-left/s.duration);
        if(left>0)frame=requestAnimationFrame(animate);
      };
      animate();
    }
  }
  return {show,close,restore:d=>pad?.setDrawing(d),paint:d=>{
    if(mirror)paintStrokes(mirror.getContext('2d'),d.strokes,mirror.width,PAPER);
  }};
}
