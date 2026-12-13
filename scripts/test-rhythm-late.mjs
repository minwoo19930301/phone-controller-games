import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { notesForLateJoin, rankFinishers } from '../public/rhythm/late-join.mjs';

// judge.js is a browser ES module in a CommonJS package. Import its source via
// a data URL to exercise the same production judge without changing package type.
const source = await readFile(new URL('../public/rhythm/judge.js', import.meta.url), 'utf8');
const { createJudge } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

test('a late joiner is scored only on notes after joining', () => {
  const notes = [1, 2, 3, 4].map((t) => ({ t, lane: 0, lenSec: 0 }));
  const judge = createJudge({ notes: notesForLateJoin(notes, 2.5), difficulty: 'normal', lanes: 4 });
  judge.update(2.8);
  assert.equal(judge.summary().counts.miss, 0);
  assert.equal(judge.st.life, 0.6);
  assert.equal(judge.step(0, 3).j, 'perfect');
  judge.update(5);
  const summary = judge.summary();
  assert.equal(summary.notes, 2);
  assert.equal(summary.counts.perfect, 1);
  assert.equal(summary.counts.miss, 1);
});

test('a perfect partial performance cannot displace full-song rankings', () => {
  const full = { p: { late: false }, s: { score: 700000, maxCombo: 10 } };
  const late = { p: { late: true }, s: { score: 1000000, maxCombo: 2 } };
  const result = rankFinishers([late, full]);
  assert.deepEqual(result, [full, late]);
  assert.equal(full.rank, 1);
  assert.equal(late.rank, null);
});

test('Rhythm has separate original masters and a playable score for every input and difficulty', async () => {
  const {SONGS} = await import('../public/rhythm/album.mjs');
  const moduleFrom = async path => {
    const data = await readFile(new URL('../public/common/music/'+path, import.meta.url));
    return import('data:text/javascript;base64,'+data.toString('base64'));
  };
  const {genChart} = await moduleFrom('charts.js');
  const {SONG_IDS} = await moduleFrom('songs.js');
  assert.ok(SONGS.length >= 6);
  assert.equal(new Set(SONGS.map(s=>s.id)).size, SONGS.length);
  assert.equal(new Set(SONGS.map(s=>JSON.stringify(s.parts.melody))).size, SONGS.length);
  for(const song of SONGS) {
    assert.ok(!SONG_IDS.includes(song.id));
    const mp3 = await readFile(new URL('../public/rhythm/tracks/'+song.id+'.mp3', import.meta.url));
    assert.ok(mp3.length > song.lengthSec*15000);
    assert.ok(song.previewBeat*60/song.bpm+15 < song.lengthSec);
    for(const [input,lanes] of [['motion',4],['pad',4],['pad',5]]) {
      for(const difficulty of ['easy','normal','hard']) {
        const chart = genChart(song,{lanes,input,difficulty});
        assert.ok(chart.count>35);
        for(const [i,n] of chart.notes.entries()){
          assert.ok(n.lane>=0 && n.lane<lanes && n.t>=0 && n.t<song.lengthSec);
          assert.ok(Math.abs(n.t-n.beat*60/song.bpm)<.002);
          assert.ok(!i || n.t>=chart.notes[i-1].t);
        }
      }
    }
  }
});
