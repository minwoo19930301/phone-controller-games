import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';

// The server uses CommonJS, while the display loads native ESM by import map.
const require = createRequire(import.meta.url);
const three = pathToFileURL(require.resolve('three')).href;
const url = name => new URL('../public/fishing/'+name,import.meta.url);
const esm = (file, replace = {}) => {
  let src = readFileSync(url(file+'.js'),'utf8');
  for (const [from,to] of Object.entries({three,...replace})) {
    src = src.replace("from '"+from+"'", "from '"+to+"'");
  }
  return 'data:text/javascript;base64,'+Buffer.from(src).toString('base64');
};
const {SPECIES} = await import(esm('logic'));
const skin = esm('skin');
const {LOOK} = await import(skin);
const {forms,anatomy,trunk,features} = await import(esm('anatomy',{'./skin.js':skin}));
const {fins} = await import(esm('fins'));
const ids = Object.keys(SPECIES);
const digest = buffer => createHash('sha256').update(buffer).digest('hex');

test('24종의 몸체 단면과 폰용 투명 초상이 모두 다르다',()=>{
  const profiles = new Set(), pictures = new Set();
  for (const id of ids) {
    assert.ok(LOOK[id] && forms[id],id);
    profiles.add(JSON.stringify(forms[id]));
    const img = readFileSync(url('portraits/'+id+'.webp'));
    assert.equal(img.toString('ascii',8,12),'WEBP');
    assert.equal(img.toString('ascii',12,16),'VP8X');
    assert.ok(img[20] & 16, 'no alpha for '+id);
    assert.equal(img.readUIntLE(24,3)+1,200);
    assert.equal(img.readUIntLE(27,3)+1,100);
    pictures.add(digest(img));
  }
  assert.equal(profiles.size,ids.length);
  assert.equal(pictures.size,ids.length);
});

test('두 단계 모델의 좌표·법선·면·지느러미 및 정밀도 한도를 검사한다',()=>{
  for (const id of ids) {
    const model = anatomy(id);
    const counts = [];
    for (const detail of [false,true]) {
      const fan=fins(id,model.section,detail);
      assert.ok(fan.attributes.flutter.array.some(f=>f>.5),id);
      let triangles=0;
      for (const geo of [trunk(model,detail),features(id,model,detail),fan]) {
        const {position,normal} = geo.attributes;
        assert.equal(position.count,normal.count);
        for (const attribute of Object.values(geo.attributes)) {
          assert.ok(attribute.array.every(Number.isFinite),id);
          assert.equal(attribute.count,position.count);
        }
        assert.ok(geo.index.array.every(n=>n<position.count));
        triangles+=geo.index.count/3;
        geo.dispose();
      }
      counts.push(triangles);
    }
    assert.ok(counts[0]<3600 && counts[1]<22000, id+' '+counts);
    assert.ok(counts[1]>counts[0]*3,id);
  }
});
