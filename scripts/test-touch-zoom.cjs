const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', 'public');

function* pages(folder) {
  for (const item of fs.readdirSync(folder, { withFileTypes: true })) {
    const file = path.join(folder, item.name);
    if (item.isDirectory()) yield* pages(file);
    else if (item.name.endsWith('.html')) yield file;
  }
}

test('Every controller, game and selector loads the double-tap rule before game styles', () => {
  for (const file of pages(root)) {
    const html = fs.readFileSync(file, 'utf8');
    const firstStyle = html.match(/<style\b|<link\b[^>]*\brel="stylesheet"[^>]*>/i);
    assert.match(firstStyle?.[0] || '', /href="\/common\/touch\.css"/, path.relative(root, file));
  }
});

test('Default touch behavior disables double-tap zoom without overriding game controls', () => {
  const css = fs.readFileSync(path.join(root, 'common/touch.css'), 'utf8');
  assert.match(css, /^\*\s*\{\s*touch-action:\s*manipulation\s*;?\s*\}/m);
  assert.doesNotMatch(css, /!important/);
});
