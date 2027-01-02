// Direct sound follows the seat. The shared synth sends reverb before panning,
// so the whole audience hears the same hall, also after a mono downmix.
// Trim from a four-note range check per instrument, leaving attack headroom
// for the drums and enough midrange for the acoustic brass and strings.
const LEVEL = {
  voice: 1.12, violin: 1.27, viola: .69, cello: 1.02, bass: 1.32,
  flute: .83, piccolo: .51, clarinet: .40, oboe: .53,
  trumpet: .90, horn: .87, trombone: .53,
  piano: 1.16, organ: .90, celesta: .76, harp: .82,
  glock: .95, marimba: .97, timpani: .54, drum: .96, castanets: 1.04,
};

export function ensembleMix(seats) {
  const count = new Map(), order = new Map();
  for (const { inst } of seats) count.set(inst, (count.get(inst) || 0) + 1);
  const gain = Math.min(1, Math.sqrt(9 / Math.max(1, seats.length)));
  return seats.map(({ inst, x }) => {
    const copies = count.get(inst), i = order.get(inst) || 0;
    order.set(inst, i + 1);
    // A snapped unison can start dozens of copies of a single recording on
    // the very same sample. Spread arrivals within 10 ms in the hall only.
    // Slightly vary sustained notes around concert pitch, never the score.
    const offset = (i * .618033989) % 1;
    return {
      pan: Math.max(-.5, Math.min(.5, x * .064)),
      gain: (LEVEL[inst] ?? 1) * gain * (1 + (copies - 1) / 8) ** -.64,
      // A uniform delay distribution cancels out some fundamentals. Keep
      // a tight leading group and spread the remaining arrivals.
      offset: .010 * offset ** 3,
      cents: copies === 1 ? 0 : ((i + .5) / copies - .5) * 5,
    };
  });
}
