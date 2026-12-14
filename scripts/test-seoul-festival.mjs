import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createArena} from '../public/seoul/arena.mjs'
import {ITEMS,showsOnMap} from '../public/seoul/powers.mjs'
import {cityEvents,EVENTS,drawDeck} from '../public/seoul/city-events.mjs'
import {Driver,dist} from '../public/seoul/drive.mjs'

const plan=JSON.parse(readFileSync(new URL('../public/seoul/plan.json',import.meta.url)))
const pick=(type,x=36,z=132)=>({x,z,type})
const match=(key,extra=[],options={})=>{
  const g=createArena(plan,[1,2],{bots:false,seed:25,starts:[[36,132,0],[36,125,Math.PI]],
    pickups:[...(key?[pick(key)]:[]),...extra],...options})
  g.step(.1)
  return g
}
const state=g=>g.snapshot({includeCover:false})
const actor=(g,i=1)=>state(g).players[i-1]
const use=(g,i=1)=>g.action(i,'power')
function run(g,input,n=1,i=1){
  for(let j=0;j<n;j++){g.input(i,input);g.step(.32)}
  g.input(i,{})
}

test('직접 지정한 과거 아이템 24종이 모두 빈 슬롯에 들어오고 유효한 발동 한 번에만 소비된다',()=>{
  for(const id of Object.keys(ITEMS)){
    const g=match(id)
    assert.equal(actor(g).item,id)
    if(id==='rewind')g.step(5.1)
    assert.equal(use(g),undefined,id)
    assert.equal(actor(g).item,null,id)
    assert.deepEqual(state(g).effects.filter(e=>e.type==='power').map(e=>e.ability),[id])
    if(id!=='recall')use(g)
    assert.equal(state(g).effects.filter(e=>e.type==='power').length,1,id)
  }
})
test('분신은 세 방향으로 움직이고 점수판·승패 계산에서 빠진다',()=>{
  const g=match('clone')
  use(g);g.step(.5)
  assert.equal(state(g).decoys.length,3)
  assert.equal(new Set(state(g).decoys.map(d=>d.a)).size,3)
  assert.equal(state(g).players.length,2)
  assert.ok(state(g).decoys.every(q=>dist(q,actor(g))>2.5&&q.avatar===actor(g).avatar))
  g.step(7);assert.equal(state(g).decoys.length,0)
})
test('상자는 속도를 줄이고 숨는다. 공개 표식이 있으면 지도에는 보인다',()=>{
  const g=match('box')
  use(g);run(g,{x:1,run:true})
  assert.equal(actor(g).disguise,'box')
  assert.ok(actor(g).speed<=1.6)
  assert.ok(!showsOnMap(actor(g,2),actor(g),[]))
  assert.ok(showsOnMap(actor(g,2),{...actor(g),marked:2},[]))
})
test('자리 교환은 정면에서만 되고 대상이 없으면 아이템을 보존한다',()=>{
  const g=match('swap')
  g.input(1,{yaw:Math.PI})
  assert.ok(use(g))
  assert.equal(actor(g).item,'swap')
  g.input(1,{yaw:0});use(g)
  assert.deepEqual(state(g).players.map(q=>q.z),[125,132])
  const team=createArena(plan,[1,2,3],{teams:true,bots:false,starts:[[36,132,0],[60,306,0],[36,125,Math.PI]],pickups:[pick('chicken')]})
  team.step(.1);assert.ok(use(team));assert.equal(actor(team).item,'chicken')
})
test('되감기는 본인의 5초 전 위치와 체력을 복원하되 아이템을 복제하지 않는다',()=>{
  const g=match('rewind',[pick('prism',36,125)])
  assert.ok(use(g))
  g.step(.6);g.input(2,{fire:true});g.step(.1);g.input(2,{})
  assert.equal(actor(g).hp,4)
  run(g,{x:1},2);g.step(3.9)
  assert.ok(actor(g).x>38)
  use(g)
  assert.deepEqual([actor(g).x,actor(g).hp,actor(g).item],[36,5,null])
})
test('반사 방패와 바꿔치기의 방어 처리에 무한 반사가 없다',()=>{
  for(const id of ['reflect','log']){
    const g=match(id,[pick('prism',36,125),pick('reflect',36,125)])
    use(g);use(g,2)
    run(g,{fire:true},1,2)
    assert.equal(actor(g).hp,5)
    if(id==='reflect')assert.equal(actor(g,2).hp,4)
    else{
      assert.ok(state(g).fields.some(v=>v.type==='log'))
      assert.ok(Math.abs(actor(g).x-36)>=2)
      assert.ok(!actor(g).mods.log)
    }
  }
})
test('임시 장벽은 시야와 통행을 막고 12초 뒤에 사라진다',()=>{
  const g=match('wall',[pick('prism',36,125)])
  use(g);run(g,{fire:true},1,2)
  assert.equal(actor(g).hp,5)
  run(g,{y:1,run:true},3)
  assert.ok(actor(g).z>129)
  g.step(11);run(g,{y:1,run:true},1)
  assert.ok(actor(g).z<129)
})
test('닭과 비눗방울은 기술을 일시 봉쇄하고 벌떼는 상대에게만 붙는다',()=>{
  for(const id of ['chicken','bubble','bees']){
    const g=match(id,[],{avatars:[7,8]})
    use(g)
    assert.ok(!actor(g).mods[id]&&actor(g,2).mods[id]>0)
    if(id!=='bees'){
      g.action(2,'skill');assert.equal(actor(g,2).cooldown,0)
      run(g,{x:1,run:true},1,2)
      assert.equal(actor(g,2).x!==36,id==='chicken')
    }
    g.step(5.1)
    assert.ok(!actor(g,2).mods[id])
    g.action(2,'skill');assert.ok(actor(g,2).cooldown>0)
  }
})
test('다른 사람의 차원문 진입과 귀환 장치 재입력 및 만료',()=>{
  const g=match('portal')
  use(g);const [a,b]=state(g).fields
  assert.equal(a.pair,b.id);assert.equal(b.pair,a.id)
  run(g,{x:1,run:true},2)
  run(g,{y:1,run:true},3,2)
  assert.ok(dist(actor(g,2),b)<4)
  g.step(.3);assert.ok(dist(actor(g,2),b)<4)
  for(const wait of [2,10]){
    const h=match('recall');use(h);run(h,{x:1,run:true},2);h.step(wait);use(h)
    assert.equal(actor(h).x===36,wait===2)
    assert.equal(actor(h).buff,null)
  }
})
test('택시는 다른 차를 덮어쓰지 않고 이동 후 정차하여 탑승 가능하다',()=>{
  const g=match('taxi')
  const n=state(g).cars.length
  use(g);const car=state(g).cars.at(-1)
  assert.equal(car.id,n+1);assert.ok(car.taxi&&car.speed>0)
  g.step(2.5)
  const arrived=state(g).cars.at(-1)
  assert.ok(arrived.speed===0&&dist(arrived,actor(g))<4.5)
  g.action(1,'car');assert.equal(actor(g).car,car.id)
})
test('가짜 보급품은 소유자를 무시하고 서버만 정체를 안다',()=>{
  const g=match('trap');use(g)
  const item=state(g).loot[0]
  assert.deepEqual(Object.keys(item).sort(),['id','type','x','y','z'])
  g.action(1,'take');assert.ok(!actor(g).marked)
  run(g,{y:1},2,2)
  assert.ok(actor(g,2).marked>4&&actor(g,2).heals===0)
  g.step(5.1);assert.equal(actor(g,2).marked,0)
})
test('소인화로 주차된 차 아래를 지나가며 거대화는 가림막을 밀어낸다',()=>{
  const tiny=match('tiny',[],{starts:[[36,124,0],[36,102,0]],pickups:[pick('tiny',36,124)]})
  use(tiny);run(tiny,{run:true,y:1},5)
  assert.ok(actor(tiny).z<116)
  const giant=match('giant',[],{starts:[[32.8,128,0],[40,130,0]],pickups:[pick('giant',32.8,128)]})
  use(giant);run(giant,{y:1},3)
  assert.equal(actor(giant).size,3)
  assert.ok(state(giant).movedCover.some(b=>b.z<124))
})
test('럭키박스는 서로 양립하는 두 효과를 주며 같은 시드는 같은 조합을 준다',()=>{
  const sets=new Set()
  for(let n=0;n<60;n++){
    const g=match('lucky',[],{seed:n*470391})
    use(g)
    const combo=Object.keys(actor(g).mods)
    assert.equal(combo.length,2);assert.ok(!combo.includes('tiny')||!combo.includes('giant'))
    sets.add(combo.join('/'))
  }
  assert.ok(sets.size>10)
})
test('도시 이벤트는 60초마다 한 번씩 20초간 진행되고 마지막 폭격 때는 멎는다',()=>{
  assert.deepEqual(Object.keys(EVENTS).sort(),['blessing','bounty','bus','festival','flood','moon','rain'])
  const draw=drawDeck(Object.keys(EVENTS),1)
  assert.deepEqual(Object.keys(EVENTS).map(draw).sort(),Object.keys(EVENTS).sort())
  const city=cityEvents({players:[],starts:[],seed:1}),seen=[]
  for(let at=20;at<=200;at+=60){
    assert.equal(city.upcoming(at-6),null)
    const {id}=city.upcoming(at-5)
    city.tick(at);assert.equal(city.current.id,id)
    city.tick(at+19.95);assert.equal(city.current.id,id)
    city.tick(at+20);assert.equal(city.current,null);seen.push(id)
  }
  assert.equal(new Set(seen).size,4)
  for(const time of [255,260,280,300]){
    city.tick(time)
    assert.equal(city.current,null)
    assert.equal(city.upcoming(time),null)
  }
})
test('풍선 보급·달 점프·현상금·침수·폭주 버스에 실제 경기 상태가 반응한다',()=>{
  const seeds={festival:0,moon:3584,bounty:256,flood:1280,bus:1536}
  for(const [id,seed] of Object.entries(seeds)){
    const first=id==='flood'?[37.5,370,0]:id==='bus'?[30,108,0]:[36,132,0]
    const g=match(null,[],{seed,starts:[first,[36,125,0]]})
    g.action(1,'jump');assert.equal(actor(g).air,'jump')
    g.step(20);assert.equal(state(g).event.id,id)
    if(id==='festival'){
      const drops=state(g).loot
      assert.equal(drops.length,2)
      assert.ok(drops.every(i=>i.type==='heal'&&i.dropAt>25&&i.unlock===i.dropAt))
    }
    if(id==='moon'){g.action(1,'jump');g.step(.85);assert.ok(actor(g).y>7)}
    if(id==='bounty')assert.ok(actor(g).marked>19)
    if(id==='flood'||id==='bus'){g.step(6.2);assert.equal(actor(g).hp,4)}
  }
})
test('가호는 동상 근처에서만 회복시키고 폭우는 차량의 제동 거리를 늘린다',()=>{
  const g=match(null,[pick('prism',19,547)],{seed:512,starts:[[19,554,0],[19,547,Math.PI]]})
  run(g,{fire:true},1,2);assert.equal(actor(g).hp,4)
  g.step(20);assert.equal(actor(g).hp,5)
  function stop(wet){
    const d=new Driver(1,{hit:()=>false,area:()=>({road:true})})
    d.speed=18
    for(let i=0;i<30;i++)d.step(1/30,{brake:true,wet})
    return d.speed
  }
  assert.ok(stop(true)>stop(false))
})
test('차원문을 포개도 출구에서 벗어나기 전에는 연속 이동이 생기지 않는다',()=>{
  const g=createArena(plan,[1],{bots:false,seed:0,starts:[[31,184,0]],pickups:[pick('portal',31,184),pick('portal',31,185)]})
  g.step(.1);use(g);g.step(.1);use(g);g.step(.6)
  assert.equal(state(g).fields.length,4)
  assert.ok(actor(g).z>180)
  assert.equal(state(g).effects.filter(e=>e.type==='power').length,0)
  run(g,{y:1,run:true},3)
  assert.ok(actor(g).z<180)
})
test('엘리베이터에 타면 거대화가 풀리고 차량에서 내린 뒤에도 되감기를 쓸 수 있다',()=>{
  const h=match('giant',[],{starts:[[-58.2,155,Math.PI/2,11.2],[36,125,0]],pickups:[{...pick('giant',-58.2,155),y:11.2}]})
  use(h);assert.equal(actor(h).size,3)
  h.action(1,'lift');h.step(2)
  assert.equal(actor(h).size,1)
  run(h,{y:1});assert.ok(actor(h).x> -58.2)
  const g=match('rewind',[],{starts:[[36,123,0],[36,110,0]],pickups:[pick('rewind',36,123)]})
  g.action(1,'car');assert.equal(actor(g).car,1)
  g.step(7);g.action(1,'car');g.step(.1)
  assert.equal(use(g),undefined)
  assert.equal(actor(g).item,null)
  assert.equal(actor(g).car,null)
})
test('소인만 들어갈 수 있는 틈으로는 자리 교환을 거부하고 아이템을 보존한다',()=>{
  const g=match(null,[],{starts:[[-43.4,151.9,Math.PI/2],[-46.4,151.9,Math.PI/2]],
    pickups:[pick('tiny',-43.4,151.9),pick('swap',-46.4,151.9)]})
  use(g);run(g,{y:1,run:true},4)
  assert.ok(actor(g).x> -42.75)
  assert.ok(use(g,2))
  assert.equal(actor(g,2).item,'swap')
  assert.equal(actor(g,2).x,-46.4)
})
