import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {SKILLS,canSpot,showsOnMap,seesThrough} from '../public/seoul/powers.mjs'
import {createArena,GEAR} from '../public/seoul/arena.mjs'
import {BUILDINGS} from '../public/seoul/levels.mjs'

const catalog=readFileSync(new URL('../public/seoul/avatars/catalog.js',import.meta.url),'utf8')
const avatars=JSON.parse(catalog.slice(catalog.indexOf('['),catalog.lastIndexOf(']')+1))
const plan=JSON.parse(readFileSync(new URL('../public/seoul/plan.json',import.meta.url)))
const pick=(type,x=36,z=132)=>({type,x,z})
const index=id=>SKILLS.findIndex(s=>s.id===id)
const match=(first,second,opts={})=>createArena(plan,[1,2],{bots:false,seed:25,
  starts:[[36,132,0],[36,127,Math.PI]],pickups:[],avatars:[index(first),index(second)],...opts})
const state=g=>g.snapshot({includeCover:false})
const player=(g,n=1)=>state(g).players.find(p=>p.slot===n)

test('각 후드와 능력의 순서가 같고 같은 버튼을 연타해도 한 번만 발동한다',()=>{
  assert.deepEqual(SKILLS.map(s=>s.id),avatars.map(a=>a.slug))
  assert.equal(new Set(SKILLS.map(s=>s.name)).size,14)
  for(const [i,s] of SKILLS.entries()){
    const g=match(s.id,'tiger',s.id==='bear'?{starts:[[36,123,0],[36,127,Math.PI]]}:{})
    if(s.id==='panda')g.action(2,'skill')
    for(let n=0;n<8;n++)g.action(1,'skill')
    const p=player(g)
    assert.equal(p.avatar,i)
    assert.equal(p.cooldown,s.cooldown,s.id)
    assert.equal(p.skillLeft,s.duration)
    const effects=state(g).effects.filter(e=>e.type==='skill'&&e.slot===1)
    assert.deepEqual(effects.map(e=>e.ability),[s.id])
    g.step(s.cooldown-.05)
    g.action(1,'skill')
    assert.equal(player(g).cooldown,.05)
    g.step(.05)
    assert.equal(player(g).cooldown,0)
    if(!['panda','rabbit','monkey'].includes(s.id)){
      g.action(1,'skill')
      assert.equal(player(g).cooldown,s.cooldown,s.id)
    }
  }
})

test('세 단계와 추가 보급에서 장비와 힐팩만 나오고 별도 특수 아이템을 쓸 수 없다',()=>{
  for(let seed=0;seed<16;seed++){
    const g=createArena(plan,[1],{seed,bots:false})
    const check=stage=>{
      const s=state(g)
      assert.equal(s.stage,stage)
      assert.ok(s.loot.some(i=>i.type==='heal'))
      for(const i of s.loot){
        if(i.type==='heal')continue
        assert.ok(Object.hasOwn(GEAR,i.type),i.type)
        assert.ok(i.ammo>0&&i.reserve>0)
      }
      assert.ok(s.players.every(p=>!p.item&&!p.bonusLife))
      assert.equal(g.action(1,'power'),undefined)
      assert.ok(!state(g).effects.some(e=>e.type==='power'))
    }
    check(1);g.step(54.9);check(1)
    g.step(.1);check(2);g.step(45.1);check(3)
    assert.ok(state(g).strikes.length)
    g.step(10);check(3)
  }
})

test('부엉이 시야는 정면·거리·시간으로 제한되고 은신은 탐지 지도에만 드러난다',()=>{
  const g=match('owl','fox',{pickups:[pick('scan')]})
  g.step(.1);g.action(1,'skill')
  const p=player(g),q=player(g,2)
  assert.ok(seesThrough(p,q))
  assert.ok(!seesThrough(p,{...q,z:150})&&!seesThrough(p,{...q,z:80}))
  g.action(2,'skill')
  const hidden=player(g,2)
  assert.ok(!seesThrough(p,hidden)&&!showsOnMap(p,hidden,state(g).smokes))
  g.action(1,'power')
  assert.equal(player(g).radar,110)
  assert.ok(showsOnMap(player(g),hidden,state(g).smokes))
  assert.ok(!canSpot(player(g),hidden,state(g).smokes))
  g.step(6.1)
  assert.ok(!player(g).sight&&!player(g,2).cloaked)
  assert.equal(state(g).smokes.length,0)
  g.step(3)
  assert.equal(player(g).radar,0)
})

test('특수 아이템은 장비와 별개로 들고 사용한다. 은신 중 공격하면 해제된다',()=>{
  const g=match('dog','panda',{pickups:[pick('cloak'),pick('prism')]})
  g.step(.12)
  assert.deepEqual([player(g).item,player(g).gear],['cloak','prism'])
  g.action(1,'power')
  assert.ok(player(g).cloaked&&!player(g).item)
  g.input(1,{fire:true})
  g.step(.06)
  assert.equal(player(g).cloaked,false)
  g.action(2,'skill')
  assert.equal(player(g,2).hp,3)
  g.action(1,'skill')
  assert.equal(player(g).radar,85)
})

test('연막으로 자동 포착을 막고 코끼리의 물보라로 걷어낼 수 있다',()=>{
  const g=match('tiger','elephant',{pickups:[pick('smoke'),pick('prism',36,127)]})
  g.step(.06);g.action(1,'power')
  assert.equal(state(g).smokes.length,1)
  g.input(2,{fire:true});g.step(.07);g.input(2,{})
  assert.equal(player(g).hp,3)
  g.action(2,'skill')
  assert.equal(state(g).smokes.length,0)
  assert.equal(player(g,2).shield,25)
  g.step(1.1);g.input(2,{fire:true});g.step(.07)
  assert.equal(player(g).hp,2)
})

test('추가 목숨 사용은 한 번뿐이고 기본 부활과 각각 소모된다',()=>{
  const g=match('dog','cat',{pickups:[pick('life'),pick('life',36,131),pick('prism',36,127)]})
  g.step(.15);g.action(1,'power')
  g.step(.2);g.action(1,'power')
  assert.equal(player(g).respawns,2)
  assert.ok(player(g).bonusLife&&!player(g).item)
  assert.equal(state(g).loot.filter(i=>i.type==='life').length,1)
  for(let i=0;i<3;i++){
    g.input(2,{fire:true});g.step(.07);g.input(2,{})
    if(i<2)g.step(1)
  }
  assert.ok(!player(g).alive&&player(g).respawnAt>0)
  assert.equal(player(g).respawns,1)
  g.step(5.2)
  assert.ok(player(g).alive&&player(g).bonusLife&&player(g).respawns===1)
  g.step(310)
  assert.equal(state(g).phase,'over')
})

test('고양이 질주는 아주 작은 스틱 입력을 증폭하고 멈추면 움직이지 않는다',()=>{
  const g=match('cat','penguin')
  g.action(1,'skill')
  g.step(.12);assert.equal(player(g).speed,0)
  g.input(1,{walk:true,x:.08});g.step(.3)
  assert.ok(player(g).speed>12)
  g.step(3)
  g.input(1,{walk:true,x:.08});g.step(.3)
  assert.ok(player(g).speed<1)
  g.action(2,'skill');g.input(1,{run:true,x:-1});g.step(.4)
  assert.ok(player(g).speed>7) // The ice is under the penguin, not a radial slow.
})

test('토끼는 낮은 엄폐물 위로 뛰어 착지하며 건물 외벽은 통과하지 않는다',()=>{
  const g=match('rabbit','cat',{starts:[[32.8,127.8,0],[36,109,0]]})
  g.action(1,'skill');g.step(.38)
  assert.ok(player(g).jumping&&player(g).y>2)
  g.step(.45)
  assert.equal(player(g).y,0)
  assert.ok(player(g).z<123&&!player(g).jumping)
  const b=BUILDINGS[0],h=match('rabbit','cat',{starts:[[b.x,b.z-b.d/2-1,Math.PI],[36,109,0]]})
  assert.ok(h.action(1,'skill'))
  assert.equal(player(h).cooldown,0)
})

test('호랑이는 팀원을 공격하지 않고 거북이와 플라밍고는 각자 방어한다',()=>{
  const g=createArena(plan,[1,2,3],{teams:true,bots:false,starts:[[36,132,0],[36,127,Math.PI],[37.25,127,Math.PI]],avatars:[10,1,2],pickups:[]})
  g.action(1,'skill')
  assert.equal(player(g,2).hp,2)
  assert.equal(player(g,3).hp,3)
  const h=match('turtle','tiger')
  h.action(1,'skill');h.action(2,'skill')
  assert.equal(player(h).hp,3)
  for(const animal of ['flamingo','owl']){
    const m=match('turtle',animal)
    m.action(2,'skill');m.action(1,'skill');m.step(.96)
    if(animal==='flamingo')assert.equal(player(m,2).z,127)
    else assert.ok(player(m,2).z<124)
  }
})

test('자석으로 아이템을 끌어오고 사용 중인 파워와 다음 소지품을 분리한다',()=>{
  const g=match('monkey','cat',{starts:[[36,132,0],[29,117,0]],pickups:[
    pick('magnet'),pick('scan',36,128),pick('heal',36,127),pick('shield',36,126),pick('cloak',36,125),pick('life',36,100)]})
  g.step(.1);g.action(1,'power');g.step(.85)
  assert.equal(state(g).loot.length,2)
  assert.deepEqual([player(g).item,player(g).heals,player(g).shield],['scan',1,50])
  g.step(3.2);g.action(1,'power');g.step(.12)
  g.action(1,'power')
  assert.deepEqual([player(g).buff,player(g).item],['scan','cloak'])
  g.step(9);g.action(1,'power')
  assert.ok(player(g).cloaked&&!player(g).item)
})
