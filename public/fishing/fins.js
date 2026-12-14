// 길이 1의 물고기. u는 코에서 꼬리로, y는 등 쪽, z는 양옆.
// 등·뒷지느러미는 몸통 단면에 심고, 옆지느러미는 부채처럼 펼친다.
// 무늬의 큰 줄기 12칸에 맞춰 막 사이에 홈을 두고 모든 막을 한 번에 그린다.
import { BufferGeometry, Float32BufferAttribute } from 'three';

const { sin, cos, PI, abs, pow } = Math;
const mix = (a, b, t) => a + (b - a) * t;

// [붙기 시작하는 위치, 끝, 높이, 뒤로 뻗는 길이, 외곽선 종류]
const adipose = [.71, .77, .031, .025, 'round'];
const salmon = [[.37, .504, .092, .059, 'rake'], adipose];
const bass = [[.29, .526, .074, .037, 'comb'], [.525, .719, .086, .08, 'round']];
const carp = [[.35, .694, .102, .065, 'veil']];
const dorsal = {
  lmb: bass, smb: [[.27, .513, .088, .04, 'comb'], [.513, .722, .08, .069, 'round']],
  blg: [[.234, .515, .082, .032, 'comb'], [.51, .716, .106, .082, 'round']],
  crp: carp, koi: [[.336, .67, .113, .094, 'veil']],
  cru: [[.34, .705, .107, .056, 'veil']],
  brm: [[.245, .55, .098, .04, 'comb'], [.549, .745, .054, .046, 'low']],
  lch: [[.513, .608, .058, .046, 'round']],
  trt: salmon, len: salmon, ayu: [[.41, .535, .09, .058, 'rake'], adipose],
  cat: [[.306, .37, .045, .04, 'rake']],
  stg: [[.645, .747, .094, .036, 'rake']],
  pik: [[.636, .759, .093, .07, 'round']],
  man: [[.257, .535, .112, .032, 'comb'], [.53, .719, .099, .084, 'round']],
  snk: [[.205, .846, .062, .044, 'low']],
  eel: [[.314, .9, .042, .051, 'frill']],
  ytl: [[.315, .448, .057, .036, 'comb'], [.446, .746, .08, .058, 'veil']],
  tun: [[.277, .51, .093, .045, 'veil'], [.533, .608, .103, .068, 'hook']],
  mah: [[.097, .804, .112, .043, 'mane']],
  ang: [[.286, .599, .307, .177, 'pennant']],
  aro: [[.57, .835, .074, .065, 'low']],
  sai: [[.145, .686, .277, .06, 'sail'], [.736, .78, .03, .041, 'rake']],
  lio: [[.202, .606, .209, .049, 'quills'], [.614, .754, .115, .083, 'round']]
};
const anal = {
  blg: [.52, .716, .088, .085, 'round'], brm: [.573, .731, .076, .046, 'rake'],
  lch: [.65, .728, .036, .038, 'round'], cat: [.337, .824, .071, .055, 'low'],
  stg: [.675, .753, .068, .031, 'rake'], pik: [.65, .758, .078, .068, 'round'],
  snk: [.397, .848, .061, .044, 'low'], eel: [.45, .9, .042, .051, 'frill'],
  mah: [.46, .785, .062, .05, 'low'], ang: [.324, .614, .26, .166, 'pennant'],
  aro: [.4, .836, .079, .065, 'low'], sai: [.565, .652, .072, .056, 'hook'],
  tun: [.562, .629, .084, .064, 'hook'], ytl: [.506, .74, .063, .058, 'veil'],
  lio: [.54, .722, .099, .092, 'round']
};

// 꼬리의 반폭, 패인 깊이(음수면 둥근 부채꼴)
const tails = {
  lmb: [.128, .021], smb: [.129, .035], blg: [.142, .012], brm: [.155, .076],
  koi: [.16, .079], crp: [.142, .068], cru: [.138, .05], lch: [.056, -.033],
  trt: [.113, .029], len: [.116, .04], ayu: [.103, .065], cat: [.086, -.028],
  stg: [.113, .075], pik: [.122, .053], man: [.138, -.033], snk: [.103, -.046],
  eel: [.047, -.049], ytl: [.151, .098], tun: [.183, .11], mah: [.157, .093],
  ang: [.139, .015], aro: [.105, -.047], sai: [.187, .112], lio: [.157, -.048]
};

// 막의 높이. 양쪽 끝은 얇아지되 뿌리 안으로 접혀들지 않는다.
function crest(kind, t, valley) {
  const arch = sin(PI * t);
  switch (kind) {
    case 'comb': return (.27 + .83 * arch ** .7) * (1.15 - .43 * t) * (1 - .35 * valley);
    case 'quills': return (.6 + .5 * arch - .28 * t) * (1 - .87 * valley ** .46);
    case 'sail': return (.88 + .18 * arch - .65 * t ** 7) * (1 - .055 * valley);
    case 'pennant': return (.084 + .92 * (1 - t) ** 3.6);
    case 'hook': return .085 + .915 * (1 - t) ** 4;
    case 'rake': return .2 + .8 * (1 - t) ** 1.22;
    case 'veil': return .185 + .825 * (1 - t) ** 2.84;
    case 'mane': return (.46 + .49 * (1 - t) + .134 * sin(PI * 1.8 * t)) * (1 - .04 * valley);
    case 'frill': return .21 + .81 * sin(PI * t * .7) ** .7;
    case 'low': return (.39 + .61 * arch ** .56) * (1 - .06 * valley);
    default: return (.28 + .72 * arch ** .58) * (1 - .038 * valley);
  }
}

export function fins(id, section, detail = false) {
  const xyz = [], uv = [], flutter = [], index = [];
  // 가로는 부채의 각도, 세로는 뿌리에서 지느러미 끝으로 가는 비율.
  function fan(columns, rows, strength, sample) {
    const base = flutter.length, stride = rows + 1;
    for (let i = 0; i <= columns; i++) {
      const t = i / columns;
      const valley = .5 - .5 * cos(t * 24 * PI);
      for (let j = 0; j <= rows; j++) {
        const v = j / rows;
        const [u, y, z] = sample(t, v, valley);
        xyz.push(.5 - u, y, z);
        uv.push(t, v);
        flutter.push(strength * v * v);
        if (!i || !j) continue;
        const a = base + i * stride + j, b = a - stride;
        index.push(b - 1, a - 1, a, b - 1, a, b);
      }
    }
  }
  // 꼬리지느러미. 초승달형 꼬리는 위아래 엽을 길게, 철갑상어는 위쪽만 길게 빼 준다.
  const [span, fork] = tails[id];
  const stem = id === 'eel' ? .90 : ['snk', 'aro', 'lch'].includes(id) ? .873 : .813;
  const base = section(stem);
  function tail(t, v, valley) {
    const s = 2 * t - 1;
    const top = id === 'stg' ? (s > 0 ? 1.25 : .72) : 1;
    const lobe = fork < 0 ? sin(s * 1.26) / sin(1.26) : s;
    const tip = fork < 0 ? 1 + fork * abs(s) ** 2.65 : 1 - fork * pow(1 - s * s, 1.22);
    const end = tip - (id === 'stg' && s < 0 ? .064 * s * s : 0) - .003 * valley;
    const spread = fork > .08 ? v * (1.55 - .55 * v) : v;
    const y = base.c + mix(s * base.h * .8, span * lobe * top, spread);
    const z = v * (.009 * cos(s * 3.7) + .0024 * valley);
    return [mix(stem, end, v), y, z];
  }

  function median(sign, [start, end, height, sweep, kind]) {
    const short = end - start < .081;
    const ridged = kind === 'comb' || kind === 'sail' || kind === 'quills';
    const n = short ? (detail ? 16 : 6) : (detail ? 48 : ridged || end - start > .4 ? 24 : 12);
    const rows = kind === 'frill' ? (detail ? 8 : 4) : (detail ? 6 : 3);
    fan(n, rows, .2, (t, v, valley) => {
      // 뱀장어의 등과 배는 마지막 줄의 위치와 휘는 양을 꼬리와 공유한다.
      if (kind === 'frill' && t === 1) return tail(sign > 0 ? 1 : 0, v, 0);
      const base = mix(start, end, t);
      // 독립된 돌기는 앞쪽에서 세워지고 뒤로 갈수록 눕는다.
      const profile = crest(kind, t, valley);
      let incline = kind === 'quills' ? (-.5 + 2.4 * t) * profile : .78 + .22 * t;
      if (kind === 'pennant') incline = (1.59 - .99 * t) * (.73 + .27 * v);
      if (kind === 'comb' || kind === 'round' || kind === 'low') incline *= profile;
      const u = base + v * sweep * incline;
      const { h, c } = section(u);
      const y = c + sign * (h + v * height * profile - .008 * (1 - v));
      const wave = .063 * sin(t * 5.6 + v * 1.7) + (valley - .5) * .025;
      return [u, y, height * v * wave];
    });
  }
  for (const piece of dorsal[id]) median(1, piece);
  median(-1, anal[id] || [.587, .73, .071, .059, 'round']);
  if (id === 'sai') median(-1, [.729, .778, .029, .041, 'rake']);
  if (id === 'tun') {
    for (const sign of [-1, 1]) {
      for (let i = 0; i < 7; i++) {
        const u = .644 + i * .027 + (sign < 0 ? .012 : 0);
        median(sign, [u, u + .019, .024 - .0017 * i, .016, 'rake']);
      }
    }
  }

  fan(detail ? 48 : 24, detail ? 8 : 4, .2, tail);

  // 가슴지느러미와 배지느러미는 양쪽으로 굽히고 끝에서 비튼다.
  for (const side of [-1, 1]) {
    const plume = id === 'lio', blade = ['tun', 'sai', 'ytl', 'stg', 'aro'].includes(id);
    const root = { eel: .118, cat: .175, stg: .246, pik: .279, lch: .174 }[id] ?? .231;
    const { w, h, c } = section(root);
    const length = { lio: .381, sai: .245, tun: .218, stg: .204, aro: .251,
      brm: .221, eel: .062, lch: .073, ang: .166, koi: .19 }[id] ?? .15;
    fan(detail ? 48 : plume ? 24 : 12, detail ? 6 : 3, 1, (t, v, valley) => {
      const fanAngle = plume ? 1.9 : blade ? .47 : .87;
      const angle = (t - .42) * fanAngle + .28;
      const edge = plume ? 1 - .5 * valley : blade ? 1 - .74 * t : .68 + .32 * sin(PI * t);
      const d = length * v * edge;
      const u = root + .014 * t + d * cos(angle);
      const y = c - h * (.07 + .39 * t) - d * sin(angle) + length * (plume ? 0 : .05) * sin(v * PI);
      const z = w * (.89 - .09 * t) + d * ((plume ? .96 : .57) - .19 * v + .12 * t + .026 * valley);
      return [u, y, z * side];
    });
    if (id === 'eel') continue;
    const ribbon = id === 'ang' || id === 'sai';
    const vent = ['crp', 'koi', 'cru', 'lch', 'pik', 'trt', 'len', 'ayu'].includes(id) ? .452 : .297;
    const g = section(vent);
    const size = id === 'ang' ? .412 : id === 'sai' ? .252 : id === 'lch' ? .046 : .103;
    fan(ribbon ? 4 : detail ? 24 : 10, ribbon ? (detail ? 16 : 8) : (detail ? 5 : 3), .76, (t, v, valley) => {
      const d = size * v;
      const reach = ribbon ? 1 : .7 + .3 * sin(PI * t);
      const a = ribbon ? (id === 'ang' ? 1.44 - v * .45 : .58 - v * .22) : .21 + t * .62;
      const u = vent + d * reach * cos(a) + .028 * (ribbon ? t * (1 - .94 * v) : 1 - t);
      const y = g.c - .855 * g.h - d * reach * sin(a) + (id === 'ang' ? .011 * sin(7 * v) : 0);
      const z = g.w * .32 + d * (ribbon ? .15 : .43 + valley * .02);
      return [u, y, z * side];
    });
  }
  const geometry = new BufferGeometry();
  geometry.setIndex(index);
  geometry.setAttribute('position', new Float32BufferAttribute(xyz, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setAttribute('flutter', new Float32BufferAttribute(flutter, 1));
  geometry.computeVertexNormals();
  return geometry;
}
