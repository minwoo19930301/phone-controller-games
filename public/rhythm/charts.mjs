// Keep the original melodic timing and hold lengths. Project each part onto
// colour keys, reserving each key until the tail of its note is released.
import { genChart as score } from '../common/music/charts.js';

const left = { color: '#ff659e', glyph: '←', dir: 'left' };
const up = { color: '#50efbf', glyph: '↑', dir: 'up' };
const right = { color: '#65c5ff', glyph: '→', dir: 'right' };
export const LANE_SPEC = { 1: [up], 2: [left, right], 3: [left, up, right] };
export const laneCount = (diff) => diff === 'hard' ? 3 : diff === 'normal' ? 2 : 1;
export const KEYMAP = {
  1: { Space: 0, ArrowUp: 0, KeyF: 0, KeyJ: 0 },
  2: { ArrowLeft: 0, KeyF: 0, ArrowRight: 1, KeyJ: 1 },
  3: { ArrowLeft: 0, KeyF: 0, ArrowUp: 1, Space: 1, ArrowRight: 2, KeyJ: 2 }
};
export function motionLane(lanes, dir) {
  if (lanes === 1) return 0;
  if (dir === 'left') return 0;
  if (dir === 'right') return lanes - 1;
  return lanes === 3 ? 1 : -1;
}

const cache = new WeakMap();
export function genChart(song, { difficulty = 'easy', input = 'pad' } = {}) {
  if (!cache.has(song)) cache.set(song, new Map());
  const charts = cache.get(song);
  // Players on the same difficulty and input share a chart, each with an independent judge.
  // Motion gets fewer notes than pad, as it takes longer to return the phone.
  const key = difficulty + input;
  if (charts.has(key)) return charts.get(key);
  const base = score(song, { difficulty, input });
  const lanes = laneCount(difficulty);
  const released = Array(lanes).fill(-Infinity);
  const notes = [];
  for (const n of base.notes) {
    // Leave time to return the phone to neutral. At fast tempos the original
    // motion charts often quantise to the same pattern across levels.
    const previous = notes[notes.length-1];
    if (previous && lanes === 1 && n.beat-previous.beat < (input==='motion' ? 4 : 2)) continue;
    if (previous && lanes === 2 && input==='motion' && n.beat-previous.beat<3 && n.beat%8>=6) continue;
    let lane = Math.round(n.lane * (lanes - 1) / (base.lanes - 1));
    if (n.t - released[lane] < 0.34) lane = released.indexOf(Math.min(...released));
    if (n.t - released[lane] < 0.08) continue;
    notes.push({ ...n, lane });
    released[lane] = n.t + n.lenSec;
  }
  const chart = { songId: song.id, difficulty, input, lanes, notes, count: notes.length, stars: base.stars };
  charts.set(key, chart);
  return chart;
}
export function chartInfo(song, difficulty, { input } = {}) {
  const { count, stars } = genChart(song, { difficulty, input });
  return { count, stars };
}

export function groupCharts(players) {
  return ['easy', 'normal', 'hard'].flatMap(diff => ['pad', 'motion']
    .map(input => players.filter(p => p.diff === diff && (p.input || 'pad') === input)))
    .filter(group => group.length);
}
