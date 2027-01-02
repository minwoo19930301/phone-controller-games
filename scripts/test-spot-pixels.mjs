// 선택 검사. @napi-rs/canvas 가 있는 node_modules 를 NODE_PATH 로 지정해 실행합니다.
// NODE_PATH=/path/to/node_modules node --test scripts/test-spot-pixels.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { drawPictures, pictureLayout } from '../public/spot/gallery.mjs';

const require = createRequire(import.meta.url);
let canvas;
try { canvas = require.resolve('@napi-rs/canvas'); } catch {}
const root = new URL('../public/spot/scenes/', import.meta.url);
const { scenes } = JSON.parse(fs.readFileSync(new URL('manifest.json', root)));

function changedPixels(a, b, w, h, d) {
  const cx = w * d.x, cy = h * d.y, rx = w * d.rx, ry = w * d.ry;
  let count = 0;
  for (let y = Math.floor(cy - ry); y <= cy + ry; y++) {
    for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
      if (((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2 > 1) continue;
      const i = (y * w + x) * 4;
      const luma = (a[i] - b[i]) * 0.299 + (a[i + 1] - b[i + 1]) * 0.587 + (a[i + 2] - b[i + 2]) * 0.114;
      if (Math.abs(luma) > 28) count++;
    }
  }
  return count;
}

test('every painted difference survives scaling and remains visible in grayscale', {
  skip: !canvas && 'Optional offline renderer @napi-rs/canvas is unavailable'
}, async t => {
  const { createCanvas, loadImage } = require(canvas);
  const blank = () => createCanvas(1, 1);
  globalThis.document = { createElement: blank };
  t.after(() => { delete globalThis.document; });
  const a = blank(), b = blank(), preview = blank();
  // 8비트 밝기 차이가 28을 넘는 픽셀 수의 하한. 축소해도 점 한두 개만 남지 않게 합니다.
  const screens = [[1280, 720, 160], [844, 390, 32], [390, 844, 16]];
  for (const s of scenes.filter(s => s.gallery)) {
    const image = await loadImage(fs.readFileSync(new URL(`gallery/${s.id}.jpg`, root)));
    assert.deepEqual([image.width, image.height], [s.w, s.h], s.id);
    drawPictures(a, b, s, image);
    for (const [width, height, minimum] of screens) {
      const layout = pictureLayout(width, height, s.h / s.w);
      const w = Math.round(layout.w / 2), h = layout.h;
      preview.width = w;
      preview.height = h;
      const ctx = preview.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      const [left, right] = [a, b].map(source => {
        ctx.drawImage(source, 0, 0, w, h);
        return ctx.getImageData(0, 0, w, h).data;
      });
      for (const d of s.diffs) {
        const count = changedPixels(left, right, w, h, d);
        assert.ok(count >= minimum, `${s.id} #${d.id} at ${width}×${height} has only ${count} changed pixels`);
      }
    }
  }
});
