// All dimensions are fractions of body length. Keep actual ring stations in
// texture space so the skin, operculum, sockets and fin roots stay registered.
import * as T from 'three';
import { LOOK, lipV, gillU } from './skin.js';
const TAU = Math.PI * 2;
const stations = [0, .018, .065, .135, .225, .35, .48, .61, .725, .805, .86];
// Half depth, half breadth (thousandths), snout rise, back arch, iris radius.
// In particular, deep-bodied fish are not a vertically scaled bass.
export const forms = {
  lmb: [[6,35,66,94,117,127,121,101,73,50,43],[5,24,45,60,69,71,68,55,36,23,14],-18,5,20],
  smb: [[5,29,59,87,104,114,112,96,68,49,40],[4,24,42,55,64,66,61,50,34,20,13],-10,3,19],
  crp: [[6,32,69,109,143,159,153,124,85,52,47],[5,26,50,65,79,86,80,63,42,25,18],-35,17,16],
  brm: [[3,29,78,132,171,195,191,154,95,56,44],[3,16,36,45,51,54,48,39,27,17,11],-14,16,24],
  lch: [[5,21,34,40,42,42,40,36,30,26,25],[5,19,30,35,36,36,34,28,23,15,8],-6,0,9],
  blg: [[4,31,80,139,193,216,208,174,116,65,45],[3,19,34,46,55,59,55,46,31,18,12],-7,7,25],
  koi: [[7,28,58,88,113,129,121,94,68,46,40],[6,26,50,67,82,89,84,68,42,22,15],-23,12,15],
  trt: [[4,23,47,72,91,102,100,86,61,41,36],[3,17,36,51,60,64,59,45,27,16,11],-5,4,16],
  cat: [[8,33,49,61,81,93,86,73,54,40,35],[7,61,93,98,94,83,70,53,32,18,12],0,2,13],
  stg: [[2,9,19,35,66,76,72,59,44,34,24],[2,10,22,41,56,58,52,43,29,18,10],-23,8,11],
  pik: [[3,14,18,28,54,66,70,62,49,32,29],[3,20,26,30,41,46,46,39,25,14,10],-14,3,12],
  man: [[5,37,75,105,134,149,141,116,87,62,53],[4,29,54,68,72,76,72,60,39,26,17],-18,8,23],
  snk: [[4,30,48,58,70,75,74,67,59,43,35],[5,32,51,57,62,61,57,45,32,20,11],-5,0,13],
  eel: [[2,14,23,30,34,35,33,30,22,14,7],[3,15,23,28,32,33,30,24,15,9,4],-2,0,9],
  cru: [[5,34,79,122,165,195,188,153,112,75,61],[4,21,35,49,62,70,66,53,37,26,15],-15,27,21],
  ayu: [[3,18,38,62,79,88,84,68,51,37,32],[3,16,28,39,46,47,44,35,25,15,9],-7,3,17],
  len: [[3,24,55,77,94,105,99,83,58,40,34],[3,20,36,49,59,62,57,43,29,17,11],-13,6,17],
  ytl: [[4,22,53,87,115,131,124,95,53,27,19],[3,15,32,46,62,72,66,45,24,12,7],-6,2,19],
  tun: [[3,28,58,94,126,144,131,94,49,22,16],[3,21,44,65,85,105,97,69,37,18,9],-4,2,18],
  mah: [[6,45,96,120,131,135,119,92,58,34,26],[4,25,41,50,54,54,53,41,28,15,9],-42,12,21],
  ang: [[4,33,77,145,212,259,264,226,154,83,55],[4,17,26,38,45,46,43,36,23,13,9],-14,10,30],
  aro: [[5,30,54,79,96,103,100,81,56,37,33],[6,22,39,53,65,66,64,51,33,16,10],55,0,21],
  sai: [[3,16,34,57,80,87,79,62,37,19,14],[2,10,20,33,43,45,44,35,20,9,6],-8,4,13],
  lio: [[5,42,98,139,168,181,174,139,101,72,56],[4,32,59,78,90,89,78,63,44,27,15],-30,7,28]
};

// Monotonic cubic Hermite. Flatten only extrema, not every cross-section.
function spline(values, x) {
  const d = values.slice(1).map((y, i) => (y - values[i]) / (x[i + 1] - x[i]));
  const m = [d[0]];
  for (let i = 1; i < d.length; i++) {
    const a = d[i - 1], b = d[i];
    m.push(a * b <= 0 ? 0 : 2 * a * b / (a + b));
  }
  m.push(d.at(-1));
  return u => {
    let i = 0;
    while (i < d.length - 1 && u > x[i + 1]) i++;
    const dx = x[i + 1] - x[i], t = T.MathUtils.clamp((u - x[i]) / dx, 0, 1), s = 1 - t;
    return (values[i] * s * s * (1 + 2 * t) + values[i + 1] * t * t * (1 + 2 * s)
      + dx * s * t * (s * m[i] - t * m[i + 1])) / 1000;
  };
}

export function anatomy(id) {
  const [heights, widths, nose, arch, radius] = forms[id];
  const end = ['eel','lch','aro','snk'].includes(id) ? .93 : .86;
  const xs = stations.map(u => u + Math.max(0, (u - .225) / .635) * (end - .86));
  const depth = spline(heights, xs), breadth = spline(widths, xs);
  const section = u => ({
    h: depth(u), w: breadth(u),
    c: (nose * Math.exp(-((u / .144) ** 2)) + arch * Math.sin(Math.PI * u / end) ** 2
        + (id === 'stg' ? 45 * (u / end) ** 7 : 0)) / 1000
  });
  function point(u, v, side = 1, inset = 0) {
    const {h, w, c} = section(u), y = Math.cos(v * TAU), z = Math.sin(v * TAU);
    const flat = (id === 'cat' || id === 'pik') && u < .3 ? .73 + .27 * u / .3 : 1;
    const jaw = ['lmb','man','aro','pik'].includes(id) ? .012 : .003;
    return new T.Vector3(.5 - u + jaw * Math.max(0, 1 - u / .085) * Math.max(-y, 0) ** 2,
      c + Math.sign(y) * Math.abs(y) ** flat * (h + inset),
      side * (w + inset) * Math.sign(z) * Math.abs(z) ** flat * (1 - .07 * y));
  }
  return { end, section, point, radius: radius * .001 };
}

export function trunk(model, detail) {
  const { end, section, point } = model;
  const n = detail ? 76 : 29, m = detail ? 48 : 16;
  const pos = [], uv = [], faces = [], row = m + 1;
  for (let i = 0; i <= n; i++) {
    const u = (i / n) ** 1.28 * end;
    for (let j = 0; j <= m; j++) {
      const v = j / m;
      pos.push(...point(u, v));
      uv.push(u, v);
      if (i && j) {
        const a = (i - 1) * row + j - 1, b = a + row;
        faces.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  }
  for (const u of [0,end]) {
    const base = u ? n * row : 0, tip = pos.length / 3;
    pos.push(.5 - u + (u ? -.009 : .002), section(u).c, 0);
    uv.push(u,.25);
    for (let j = 0; j < m; j++) {
      if (u) faces.push(base+j,tip,base+j+1);
      else faces.push(base+j,base+j+1,tip);
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.Float32BufferAttribute(pos,3));
  geo.setAttribute('uv', new T.Float32BufferAttribute(uv,2));
  geo.setIndex(faces);
  geo.computeVertexNormals();
  // Both sides of the UV seam share the same highlight along the spine.
  const norm = geo.attributes.normal, v = new T.Vector3(), b = new T.Vector3();
  for (let i = 0; i <= n; i++) {
    const a = i * row;
    v.fromBufferAttribute(norm, a).add(b.fromBufferAttribute(norm, a + m)).normalize();
    norm.setXYZ(a, ...v); norm.setXYZ(a + m, ...v);
  }
  return geo;
}

// One vertex-coloured mesh for the sockets, lenses, barbels and bony plates.
// The ring helper also joins arbitrary tapered sections, including the bill.
export function features(id, model, detail) {
  const {radius:r, point, section} = model, L = LOOK[id];
  const xyz = [], rgb = [], faces = [];
  const vec = (x,y,z) => new T.Vector3(x,y,z);
  const col = c => new T.Color(c);
  function ring(n, count, sample, paint) {
    const base = xyz.length / 3;
    for (let i = 0; i < count; i++) for (let j = 0; j < n; j++) {
      const theta = TAU * j / n;
      xyz.push(...sample(i,Math.cos(theta),Math.sin(theta)));
      rgb.push(...paint(i,j,theta));
      if (i === 0) continue;
      const a = base + (i-1)*n+j, b = a + (j === n-1 ? 1-n : 1);
      faces.push(a,b,a+n, b,b+n,a+n);
    }
  }
  function tube(path, radius, start, end = start, steps = 12, ribs = 6) {
    const a = col(start), b = col(end), normal = vec(0,0,1), binormal = vec(0,0,0);
    let center;
    ring(detail ? ribs : 4, steps+1, (i,c,s) => {
      const t = i/steps;
      const tangent = path(Math.min(1,t+.002)).sub(path(Math.max(0,t-.002))).normalize();
      if (Math.abs(normal.dot(tangent)) > .99) normal.set(0,1,0);
      binormal.crossVectors(tangent,normal).normalize();
      normal.crossVectors(binormal,tangent).normalize();
      center = path(t);
      const w = radius(t);
      return center.addScaledVector(normal,c*w).addScaledVector(binormal,s*w);
    }, i => a.clone().lerp(b,i/steps));
  }
  const ivory = col(L.belly).lerp(col(L.side),.4);
  for (const s of [-1,1]) {
    const e = point(L.eyeU,L.eyeV,s,.0006);
    // Fit the socket to the local tangent, keeping both eyes visible from the front.
    const along = point(L.eyeU-.003,L.eyeV,s).sub(point(L.eyeU+.003,L.eyeV,s)).normalize();
    const up = point(L.eyeU,L.eyeV-.003,s).sub(point(L.eyeU,L.eyeV+.003,s)).normalize();
    const out = along.clone().cross(up).normalize().multiplyScalar(s);
    up.crossVectors(out,along).multiplyScalar(s);
    const levels = detail ? [
      [1.25,-.27,L.shoulder],[1.09,.065,L.side],[1,.14,'#201d22'],[.89,.19,'#362626'],
      [.82,.23,L.eye],[.64,.29,ivory],[.57,.32,L.eye],[.53,.34,'#171420'],[.33,.40,'#05101c'],[.001,.43,'#02050b']
    ] : [[1.14,-.16,L.back],[.9,.15,L.eye],[.56,.26,L.eye],[.51,.28,'#060d18'],[.001,.44,'#040914']];
    function lens(size, lift, dx, dy, rows, shine) {
      ring(detail ? (shine ? 10 : 48) : 10, rows.length, (i,c,b) => {
        const [span,h] = rows[i];
        return e.clone().addScaledVector(along,r*(dx+c*span*size))
          .addScaledVector(up,r*(dy+b*span*size)).addScaledVector(out,r*(lift+h*size));
      }, (i,j,t) => {
        const color = col(rows[i][2]);
        if (!shine && detail && i>=4 && i<=6) color.multiplyScalar(.92+.19*Math.sin(j*27)+.23*Math.cos(2*t));
        return color;
      });
    }
    lens(1,0,0,0,levels,false);
    if (detail) {
      lens(.143,.393,.21,.245,[[1,0,'#c9ffff'],[.01,.33,'#ffffff']],true);
      lens(.053,.35,-.3,-.28,[[1,0,'#b9deef'],[.01,.26,'#ffffff']],true);
      // Upper and lower lips follow the mouth cut. The gill cover curls
      // over the dark slit, ending in a thin reflective edge.
      const q = Math.min(1,r/.017);
      const slit = t => point(L.lipU*t,lipV(t),s,.0009);
      tube(slit,t=>q*(.0003+.0029*(1-t*t)),'#321f20','#422631',18);
      for (const sign of [-1,1]) tube(t=>{
        const p = slit(t);
        p.y += sign*q*.004*(1-t*t);
        p.z -= s*.001;
        return p;
      },t=>q*(.0002+.0025*(1-t*t)),sign===1 ? L.shoulder : ivory,L.side,17);
      const thickness = t => q*(.0002+.0017*Math.sin(Math.PI*t));
      tube(t=>point(gillU(L,t),.085+.33*t,s,.0002),thickness,L.back,'#622c29',25);
      tube(t=>point(gillU(L,t)-.003,.085+.33*t,s,.0006),thickness,L.shoulder,ivory,25);
    }
    function whisker(u,v,dx,dy,dz,arch,w) {
      const start = point(u,v,s);
      tube(t=>start.clone().add(vec(dx*t,dy*t+arch*Math.sin(t*Math.PI),s*dz*(2*t-t*t))),
        t=>w*(1-.93*t),L.shoulder,ivory,detail?18:7);
    }
    if (id==='cat') {
      whisker(.046,.25,-.29,-.073,.139,.052,.0042);
      whisker(.035,.33,-.092,-.107,.064,.016,.003);
      whisker(.026,.41,-.047,-.079,.027,.007,.0024);
    } else if (['koi','crp','lch'].includes(id)) {
      whisker(.043,.293,-.076,-.048,.042,.013,.0034);
      whisker(.017,.304,-.024,-.042,.029,.003,.0025);
      if (id==='lch') whisker(.01,.355,.023,-.033,.033,.002,.0019);
    } else if (id==='aro') whisker(.003,.245,.06,.024,.013,.004,.0029);
    else if (id==='lio') {
      whisker(.12,.117,-.021,.106,.018,.003,.009);
      whisker(.139,.119,-.024,.077,.014,.004,.005);
      whisker(.061,.35,-.062,-.075,.018,.008,.006);
    } else if (id==='stg') {
      for (const v of [.381,.46]) whisker(.104,v,-.009,-.05,.009,.004,.002);
    }
  }
  if (id==='sai') {
    tube(t=>vec(.449+.31*t,-.009+.013*t,0),t=>.016*(1-t)**1.8+.001,L.back,'#8893a0',12,12);
    tube(t=>vec(.459+.12*t,-.016+.002*t,0),t=>.011-.010*t,L.side,ivory,8,8);
  }
  if (id==='stg') {
    for (const v of detail?[0,.215,.375,.625,.785]:[0,.215,.785]) {
      const n = v===0 ? 12 : 24;
      for (let i=0; i<n; i++) {
        const u=.246+(v===0?.39:.54)*i/n, width=.014*(1-.55*i/n);
        const p = point(u,v), h = section(u).h;
        const spike = vec(-width*.42, Math.cos(TAU*v)*width,Math.sin(TAU*v)*width);
        ring(5,3,(k,c,b)=>p.clone().addScaledVector(spike,[-.34,.3,1.3][k])
          .add(vec(width*1.5*c,-Math.sin(TAU*v)*b*h*.12,Math.cos(TAU*v)*b*h*.12).multiplyScalar([1,.9,.01][k])),
        k=>col([L.back,L.side,ivory][k]));
      }
    }
  }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  geo.setIndex(faces);
  geo.computeVertexNormals();
  return geo;
}
