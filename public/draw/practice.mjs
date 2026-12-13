// The display owns the clock, the current page and the answer. Slot zero
// means the display itself is the drawing surface, including on a lone phone.
import { pickChoices, guessScore } from './logic.mjs';
import { wordsOf } from './words.mjs';
import { newDrawing, applyStroke, applyUndo, applyClear } from './strokes.mjs';

const edits = { stroke: applyStroke, undo: applyUndo, clear: applyClear };
export function createPractice({slot, cat, lang, seconds, sketches, rng = Math.random, image = () => ''}) {
  const pool = wordsOf(cat);
  const riddles = pool.filter(w => Object.hasOwn(sketches,w.ko));
  const label = w => w[lang] || w.ko;
  const used = new Set();
  let rev = 0, step = 'menu', mode = '', round = 0, total = 0;
  let choices = [], answer, drawing, deadline = 0, duration = 0, history = [];
  const timeLeft = now => Math.max(0, deadline-now);
  function enter(stage, now, sec = 0) {
    rev++;
    step = stage;
    duration = sec*1000;
    deadline = now+duration;
  }
  function prompts(now) {
    choices = pickChoices(pool, used, 3, rng);
    for(const item of choices) used.add(item.ko);
    enter('pick', now);
  }
  function next(now) {
    round++;
    if(mode === 'draw') return prompts(now);
    answer = pickChoices(riddles,used,1,rng)[0];
    used.add(answer.ko);
    choices = pickChoices(pool.filter(w=>w.ko!==answer.ko),new Set(),3,rng);
    choices.splice(Math.floor(rng()*4),0,answer);
    enter('guess',now,20);
  }
  function complete(now, selection) {
    if(step === 'draw') {
      history.push({word:label(answer), picture:image(drawing.strokes), drawn:drawing.strokes.some(s=>s.p.length && !s.e)});
    } else {
      const correct = choices[selection] === answer;
      const points = correct ? guessScore({left:timeLeft(now),total:duration}) : 0;
      history.push({word:label(answer), sketch:answer.ko, correct, points, selection});
    }
    enter('review',now);
  }
  function tick(now) {
    if(!duration || now<deadline) return false;
    complete(now,-1);
    return true;
  }
  function action(sender, event, data, now) {
    if(sender!==slot || !data || data.rev!==rev || !Number.isFinite(now)) return false;
    if(tick(now)) return true;
    if(event!=='pick') {
      if(step==='draw' && Object.hasOwn(edits,event) && edits[event](drawing,data)) return 'paint';
      return false;
    }
    const {cmd,i} = data;
    if(cmd==='exit') return 'exit';
    if(cmd==='menu') enter('menu',now);
    else if((step==='menu'||step==='album') && (cmd==='draw'||(cmd==='guess' && riddles.length))) {
      mode = cmd;
      round = 0;
      history = [];
      used.clear();
      total = mode==='draw'?3:Math.min(5,riddles.length);
      next(now);
    } else if(step==='pick' && cmd==='shuffle') prompts(now);
    else if((step==='pick'||step==='guess') && cmd==='choose' && Number.isInteger(i) && i>=0 && i<choices.length) {
      if(step==='guess') complete(now,i);
      else {
        answer = choices[i];
        drawing = newDrawing(rev+1);
        enter('draw',now,seconds);
      }
    } else if(step==='draw' && cmd==='done') complete(now,-1);
    else if(step==='review' && cmd==='next') {
      if(round>=total) enter('album',now);
      else next(now);
    } else return false;
    return true;
  }
  function snapshot(now) {
    const out = {rev,slot,step,mode,cat,round,total,seconds,duration,left:timeLeft(now),
      score:history.reduce((s,h)=>s+(h.points||0),0), correct:history.filter(h=>h.correct).length};
    if(step==='pick'||step==='guess') out.choices=choices.map(label);
    if(step==='guess') out.sketch=answer.ko;
    if(step==='draw') out.word=label(answer);
    if(step==='review') out.item=history.at(-1);
    if(step==='album') out.items=history;
    return out;
  }
  return {slot,tick,action,snapshot,get drawing(){ return drawing; }};
}
