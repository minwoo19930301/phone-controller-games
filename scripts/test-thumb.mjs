import test from 'node:test'
import assert from 'node:assert/strict'
import {thumb} from '../public/play/seoul/motion.mjs'

test('스틱 중심의 미세한 움직임은 무시하고 세 단계로 이동한다',()=>{
 assert.deepEqual(thumb(.05,.07),{x:0,y:0,dx:0,dy:0,pace:0})
 assert.equal(thumb(.24,0).pace,1)
 assert.equal(thumb(0,-.54).pace,2)
 assert.equal(thumb(-1,1).pace,3)
 assert.equal(thumb(.34,0,2).pace,2)
 assert.equal(thumb(.34,0,1).pace,1)
 assert.equal(thumb(.68,0,3).pace,3)
 assert.equal(thumb(.68,0,2).pace,2)
})
test('손가락이 경계를 넘어도 이동 속도는 일정하고 차량은 비례 조작이 가능하다',()=>{
 const a=thumb(8,-6)
 assert.deepEqual([a.x,a.y,a.dx,a.dy],[.8,-.6,.8,-.6])
 const b=thumb(.4,0,0,true)
 assert.ok(b.x>.2&&b.x<.4)
 assert.equal(b.y,0)
 assert.equal(thumb(0,0,3).pace,0)
})
