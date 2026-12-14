import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createArena,SPEED} from '../public/seoul/arena.mjs'

const plan=JSON.parse(readFileSync(new URL('../public/seoul/plan.json', import.meta.url)))
const levels=['easy','normal','hard']
const seats=Array.from({length:13},(_,i)=>i+1)
const read=game=>game.snapshot({includeCover:false})

test('광화문 AI 기본값과 잘못된 선택은 보통으로 통일한다',()=>{
  const create=difficulty=>createArena(plan,[1],{difficulty,seed:125})
  const normal=create('normal')
  normal.step(5)
  const expected=read(normal)
  assert.equal(expected.difficulty,'normal')
  for(const value of [undefined,null,'expert','constructor',['hard']]){
    const game=create(value)
    game.step(5)
    assert.deepEqual(read(game),expected)
  }
})

test('난이도가 바뀌어도 같은 배치와 능력치에서 시작하며 이동과 회전 제한을 지킨다',()=>{
  const rounds=levels.map(difficulty=>createArena(plan,[1],{difficulty,seed:34}))
  const initial=read(rounds[0])
  for(const [index,game] of rounds.entries()){
    let prev=read(game)
    assert.deepEqual(prev,{...initial,difficulty:levels[index]})
    const dt=1/30
    for(let i=0;i<180;i++){
      game.step(dt)
      const s=read(game)
      for(const [j,p] of s.players.entries()){
        const q=prev.players[j]
        if(!p.bot||p.car||q.car||!p.alive)continue
        const d=p.a-q.a
        assert.ok(Math.abs(Math.atan2(Math.sin(d),Math.cos(d)))<=1.46*dt+.0002)
        assert.ok(p.speed<=SPEED.run+.01)
      }
      prev=s
    }
  }
})

test('쉬움보다 보통, 보통보다 어려움에서 먼저 이동하고 주변 회복팩을 챙긴다',()=>{
  const arrival=levels.map(difficulty=>{
    const game=createArena(plan,seats,{difficulty,seed:25,
      starts:[[27,515,0],...Array(12),[36,132,0]],pickups:[{type:'heal',x:36,z:126}]})
    for(let i=0;i<120;i++){
      game.step(1/30)
      const s=read(game)
      if(s.players.at(-1).heals)return s.time
    }
    assert.fail('회복팩을 찾지 못한 AI '+difficulty)
  })
  assert.ok(arrival[0]>arrival[1]&&arrival[1]>arrival[2])
})

test('서로 마주 본 두 AI가 실제로 행동하는 시점이 난이도에 따라 달라진다',()=>{
  const first=levels.map(difficulty=>{
    const game=createArena(plan,seats.slice(0,12),{difficulty,seed:1,
      starts:[[27,515,0],...Array(11),[36,126,Math.PI],[36,132,0]],
      pickups:[126,132].map(z=>({type:'pulse',x:36,z}))})
    for(let i=0;i<260;i++){
      game.step(.1)
      const s=read(game)
      if(s.effects.some(e=>e.type==='pulse'))return s.time
    }
    assert.fail('AI가 반응하지 않음 '+difficulty)
  })
  assert.ok(first[0]>first[1]&&first[1]>first[2])
})

test('어려움에서도 멀리 떨어진 참가자의 좌표를 바꾸면 AI가 따라가지 않는다',()=>{
  const make=x=>createArena(plan,seats,{difficulty:'hard',seed:25,starts:[[x,585,0]],pickups:[]})
  const a=make(20),b=make(56)
  for(let i=0;i<20;i++){
    a.step(1);b.step(1)
    assert.deepEqual(read(a).players.at(-1),read(b).players.at(-1))
  }
})
