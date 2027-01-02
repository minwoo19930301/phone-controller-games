// Time in seconds, stage coordinates in metres. These curves are shared by
// the player, the score-driven sections and the compact back-row seats.
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = t => t * t * (3 - 2 * t);

export function bowNote(open, midi, selected) {
  const string = Number.isInteger(selected) && selected >= 0 && selected <= 3
    ? selected : midi >= open[3] ? 3 : midi >= open[2] ? 2 : midi >= open[1] ? 1 : 0;
  const fret = Math.max(0, Math.round(midi) - open[string]);
  // Four fingers cover a hand position. Shift towards the bridge for high
  // notes. The instrument builder scales the 327 mm string with the body.
  const shift = Math.max(0, fret - 6);
  return {
    across: (string - 1.5) / 1.5,
    shift: Math.min(.059, .327 * (1 - 2 ** (-shift / 12))),
    finger: fret ? Math.min(3, Math.floor((fret - shift) / 2)) : -1,
  };
}

// Integrate distance, not phase. Reversing a phone stroke therefore always
// reverses the hand, with a short braking interval at either end of the bow.
export function moveBow(bow, dt, strength) {
  // Allow the bowing forearm to clear the upper bout of upright instruments.
  const lo = bow.bass ? .22 : bow.long ? .17 : .098;
  const hi = bow.long ? .395 : .475;
  // A shorter comfortable stroke should not speed up the musical gesture.
  const travel = (hi - lo) / (.475 - .098);
  let left = Math.min(.25, dt);
  while (left > 0) {
    const h = Math.min(left, 1 / 90);
    const remaining = bow.dir > 0 ? hi - bow.distance : bow.distance - lo;
    if (remaining < .003) bow.dir *= -1;
    const speed = Math.min(.82 * strength * travel, Math.sqrt(14 * travel * Math.max(.001, remaining)));
    bow.velocity += (speed * bow.dir - bow.velocity) * (1 - Math.exp(-34 * h));
    bow.distance = clamp(bow.distance + h * bow.velocity, lo, hi);
    left -= h;
  }
  const k = 1 - Math.exp(-17 * dt);
  bow.across += (bow.note.across - bow.across) * k;
  bow.shift += (bow.note.shift - bow.shift) * k;
}

// Approach, brief contact, elastic rebound and settle. The result is the gap
// below the beater, so each instrument can add its own head radius.
export function malletGap(age, velocity) {
  const rest = .068;
  if (age < 0 || age > .35) return rest;
  if (age < .035) return rest * (1 - smooth(age / .035));
  if (age < .054) return 0;
  const rise = .085 + .084 * velocity;
  if (age < .15) return rise * (1 - (1 - (age - .054) / .096) ** 2);
  return rest + (rise - rest) * (1 - smooth((age - .15) / .20));
}

const STEPS = [0, .5, 1, 1.5, 2, 3, 3.5, 4, 4.5, 5, 5.5, 6];
export function pianoKey(midi, width) {
  // 52 white keys beginning on A0. Player faces +Z so pitch rises to -X.
  const index = clamp(Math.round(midi), 21, 108) - 12;
  const white = Math.floor(index / 12) * 7 + STEPS[index % 12] - 5;
  return { x: (25.5 - white) * width / 52, black: !Number.isInteger(white) };
}

// The gap between the two central white keys is E4/F4. Keep the hands
// apart and use the nearest finger, allowing for its offset from the palm.
export const pianoSide = midi => Math.round(midi) >= 65 ? 'R' : 'L';
const PADS = [-.049, -.027, 0, .028]; // index to little finger, in metres
export function pianoFingering(midi, width, previous = .155) {
  const key = pianoKey(midi, width);
  let best = Infinity;
  for (let i = 0; i < PADS.length; i++) {
    const desired = Math.abs(key.x) - PADS[i];
    const reach = clamp(desired, .053, .41);
    const cost = Math.abs(reach - Math.abs(previous)) + Math.abs(reach - desired) * 5;
    if (cost >= best) continue;
    best = cost;
    key.finger = i;
    key.palm = Math.sign(key.x) * reach;
  }
  return key;
}

export function noteStrength(level, age, hold) {
  return level * Math.exp(-Math.max(0, age - hold) / .16);
}
