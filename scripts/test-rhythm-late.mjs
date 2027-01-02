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
  const judge = createJudge({ notes: notesForLateJoin(notes, 2.5), difficulty: 'normal', lanes: 2 });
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
  const source = await readFile(new URL('../public/rhythm/charts.mjs', import.meta.url), 'utf8');
  const common = await readFile(new URL('../public/common/music/charts.js', import.meta.url));
  const url = 'data:text/javascript;base64,' + common.toString('base64');
  const {genChart, laneCount, LANE_SPEC, chartInfo, groupCharts} = await import('data:text/javascript;base64,' +
    Buffer.from(source.replace('../common/music/charts.js', url)).toString('base64'));
  const {SONG_IDS} = await moduleFrom('songs.js');
  assert.ok(SONGS.length >= 6);
  assert.equal(new Set(SONGS.map(s=>s.id)).size, SONGS.length);
  assert.equal(new Set(SONGS.map(s=>JSON.stringify(s.parts.melody))).size, SONGS.length);
  for(const song of SONGS) {
    assert.ok(!SONG_IDS.includes(song.id));
    const mp3 = await readFile(new URL('../public/rhythm/tracks/'+song.id+'.mp3', import.meta.url));
    assert.ok(mp3.length > song.lengthSec*15000);
    assert.ok(song.previewBeat*60/song.bpm+15 < song.lengthSec);
    const members = Array.from({length:40}, (_,i)=>({slot:i+1, diff:['hard','easy','normal'][i%3]}));
    assert.deepEqual(groupCharts(members).map(g=>g.length), [13,13,14]);
    assert.equal(groupCharts(members.map(p=>({...p,diff:'hard'})))[0].length,40);
    assert.deepEqual(groupCharts([{diff:'easy',input:'motion'},{diff:'easy',input:'pad'},{diff:'easy',input:'pad'}]).map(g=>g.length), [2,1]);
    for(const input of ['motion','pad']) {
      let prev = 0;
      for(const difficulty of ['easy','normal','hard']) {
        const lanes = laneCount(difficulty);
        const chart = genChart(song,{input,difficulty});
        assert.equal(chart.notes, genChart(song,{input,difficulty}).notes);
        assert.ok(genChart(song,{input:'motion',difficulty}).count <= genChart(song,{input:'pad',difficulty}).count);
        assert.equal(lanes, {easy:1,normal:2,hard:3}[difficulty]);
        assert.equal(new Set(LANE_SPEC[lanes].map(g=>g.color)).size,lanes);
        assert.equal(chartInfo(song,difficulty,{input}).count,chart.notes.length);
        assert.ok(chart.count>prev, song.id+' '+input+' '+difficulty);
        prev = chart.count;
        const judge = createJudge(chart);
        const ends = Array(lanes).fill(-1);
        for (const note of chart.notes) {
          assert.ok(note.t >= ends[note.lane]+.079);
          ends[note.lane] = note.t + note.lenSec;
          judge.update(note.t);
          assert.equal(judge.step(note.lane,note.t)?.j,'perfect');
        }
        judge.update(song.lengthSec+1);
        assert.equal(judge.summary().score, 1000000);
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

test('in-flight mobile inputs get delivery grace but retain the hard timing window', () => {
  const judge = createJudge({notes:[{lane:2,t:1},{lane:1,t:2}], difficulty:'hard'});
  judge.update(1.18, .12);
  assert.equal(judge.step(2,1.02)?.j,'perfect');
  judge.update(2.16, .12);
  assert.equal(judge.step(1,2.15),null);
  judge.update(2.26,.12);
  assert.equal(judge.summary().counts.miss,1);
});

test('a newcomer lane starts at the next bar line', async () => {
  const { nextBarTime } = await import('../public/rhythm/late-join.mjs');
  const beats = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((t) => ({ t, bar: t % 4 === 0 }));
  assert.equal(nextBarTime(beats, 0), 0);
  assert.equal(nextBarTime(beats, 4.1), 8);
  assert.equal(nextBarTime(beats, 8.5), 8.5);
});

import { scoreboard, contrastInk, fadePress, PRESS_SECONDS } from '../public/rhythm/scoreboard.mjs';

test('1–40 players share aligned tracks even at uneven difficulty splits', () => {
  for (const [w,h] of [[1024,768],[1280,720],[1920,810],[720,1280],[960,540]]) {
    for (let easy=0;easy<=40;easy++) for (let normal=0;normal<=40-easy;normal++) {
      const split = [easy,normal,40-easy-normal].filter(Boolean);
      const panels = scoreboard(split.map(n=>Array(n)),w,h);
      assert.equal(panels.length,split.length);
      let edge = 0;
      for (const [i,p] of panels.entries()) {
        assert.ok(p.x>=edge && p.x+p.w<=w);
        assert.ok(p.y+p.h<=h && p.gridY+p.rowH*p.rows<=p.h);
        assert.ok(p.cols*p.rows>=split[i]);
        assert.ok(p.rowH>12 && p.w/p.cols>65);
        assert.equal(p.y+p.head+p.trackH,panels[0].y+panels[0].head+panels[0].trackH);
        edge=p.x+p.w;
      }
    }
  }
  assert.deepEqual(scoreboard([],1280,720),[]);
  assert.equal(scoreboard([[1]],1280,720).length,1);
});

test('a rhythm press has legible contrast and loses its colour after 180ms', () => {
  assert.equal(contrastInk('#3825ff'),'#fff');
  assert.equal(contrastInk('#ffe89c'),'#050920');
  assert.equal(fadePress(1,PRESS_SECONDS/2),.5);
  assert.equal(fadePress(1,PRESS_SECONDS),0);
  assert.equal(fadePress(.5,1),0);
  assert.equal(fadePress(0,1/60),0);
});
