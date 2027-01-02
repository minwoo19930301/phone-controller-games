import { BufferGeometry, Float32BufferAttribute, Mesh, Vector4 } from 'three';

// The Blender locks stop at a clean edge. Add tapered little wisps at the
// temples; both styles are reused with the portrait's existing hair shader.
const hairlines = new Map();
function hairline(tied) {
  if (hairlines.has(tied)) return hairlines.get(tied);
  const positions = [], uv = [], colors = [], triangles = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < 10; i++) {
      const offset = Math.sin(i * 7.7 + side);
      const length = (tied ? 49 : 44) + 13 * offset;
      const base = positions.length / 3;
      for (let j = 0; j <= 10; j++) {
        const t = j / 10, curve = Math.sin(t * Math.PI);
        const a = .87 + .031 * i + .20*t + .07 * Math.sin(5*t + i*.43);
        const x = side * (74 + (1-t)*6 + curve*1.6) * Math.sin(a);
        const y = 61 - .75*i - length*t;
        const z = (98 - 9*t) * Math.cos(a) + curve*(offset+2);
        const radius = (.16 + (i%3)*.15) * (1 - t*t);
        const tint = .69 + .4 * offset + .1 * curve;
        for (let k = 0; k < 3; k++) {
          const angle = k * 2*Math.PI/3;
          positions.push(.001*(x + radius*Math.cos(angle)), .001*y, .001*(z + radius*Math.sin(angle)));
          uv.push(2, 0);
          colors.push(tint, tint, tint);
          if (!j) continue;
          const start = base + 3*(j - 1), a0 = start + k, a1 = start + (k+1)%3;
          triangles.push(a0, a1, a0+3, a0+3, a1, a1+3);
        }
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geo.setIndex(triangles);
  geo.computeVertexNormals();
  hairlines.set(tied, geo);
  return geo;
}

// Only the soloist and principal players use this pass. The portrait and its
// hair share the character's own material. No additional texture fetches.
export function stagePortrait(h) {
  if (h.tier !== 'hero') return null;
  const head = h.socket('head').getObjectByName('Blender portrait');
  const material = head?.children[0]?.material;
  if (!material?.userData.face) return null; // procedural cast fallback

  // Local paint zones & signed eyelid/jaw weights come from render-cast.py.
  const expression = new Vector4(0, 0, 0, 0);
  const mature = h.spec.hairColor === '#b9b4ab';
  if (h.spec.hairStyle !== 'bald') {
    const tied = ['long', 'bun', 'ponytail'].includes(h.spec.hairStyle);
    head.add(new Mesh(hairline(tied), material));
  }
  const necklace = h.bones.chest.getObjectByName('Necklace');
  if (necklace) necklace.scale.set(1.07, 1, 1.06);
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    shader.uniforms.expression = { value: expression };
    shader.uniforms.mature = { value: mature ? 1 : 0 };
    shader.vertexShader = 'uniform vec4 expression;\n' + shader.vertexShader.replace('#include <project_vertex>', `
      // Move the iris, pupil and catchlight together. The lid is a separate mesh.
      if (zone == 5. || (zone == 4. && abs(uv.y - .78) < .001)
          || (zone == 6. && abs(uv.y - .61) < .001)) {
        transformed.x += expression.x * .0012 * (1. - blink);
      }
      if (zone == 6. && position.y > .020 && position.z > .040) {
        transformed.y += expression.y * .0024;
        transformed.z -= expression.y * .0004;
      }
      // Round the lips on sustained notes, including the surrounding skin.
      float lips = (1. - smoothstep(.021, .042, abs(position.x))) *
                   (1. - smoothstep(.009, .024, abs(position.y + .053))) * smoothstep(.056, .080, position.z);
      transformed.x *= 1. - lips * expression.z * .18;
      transformed.z += lips * expression.z * .0026;
      transformed.y -= smoothstep(.014, .024, abs(position.x)) * lips * open * .003;
      #include <project_vertex>
    `);
    shader.fragmentShader = 'uniform float mature;\n' + shader.fragmentShader
      .replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        if (id == 1.) {
          // Soft variations across the cheek, temple and eye socket, in mm.
          float side = abs(p.x);
          float front = smoothstep(30., 76., p.z);
          float eyeBag = length((vec2(side, p.y) - vec2(32., 10.)) / vec2(19., 11.));
          float fold = exp(-abs(eyeBag - 1.08) * 7.) * (1. - smoothstep(0., 8., p.y));
          float brow = smoothstep(32., 44., p.y) * (1. - smoothstep(47., 57., p.y));
          float wrinkle = pow(.5 + .5 * cos((p.y - .002*p.x*p.x)*1.04 + .2*micro.g), 7.);
          float nose = 1. - smoothstep(6., 18., side);
          diffuseColor.rgb *= 1. - front * (fold*(.12+.16*mature) + mature*brow*wrinkle*.15);
          diffuseColor.rgb *= 1. + (micro.g-.5)*.12;
          roughnessFactor -= .10*front*nose;
        } else if (id == 2.) {
          // Break up the broad sculpted locks into soft, swept fibres.
          float band = p.x + .22*p.z + sin(p.y*.035 + p.x*.01)*3.;
          float strand = sin(band*3.1 + .32*sin(p.y*.13)) + .5*sin(band*5.7);
          float detail = 1. - smoothstep(.8, 2.5, fwidth(band));
          diffuseColor.rgb *= .94 + .15 * detail * strand;
        } else if (id == 3.) {
          roughnessFactor = .43 + .14*n;
          diffuseColor.rgb *= 1. + .06 * sin(p.x * 3.2 + micro.g);
        } else if (id == 5.) {
          // Individual warm brown, hazel and grey-green irises.
          diffuseColor.rgb *= mix(vec3(1.3,1.08,.81), vec3(.44,1.5,2.38), fract(variation));
        } else if (id == 7.) {
          diffuseColor.rgb *= .32;
        }
      `)
      .replace('#include <opaque_fragment>', `
        if (id == 1.) {
          // Warm reflected light in the shadow below the brow and chin.
          outgoingLight += diffuseColor.rgb * vec3(.112,.071,.056);
        }
        if (id == 2.) {
          float rim = 1. - saturate(dot(normal, normalize(vViewPosition)));
          outgoingLight += diffuseColor.rgb * pow(rim, 2.) * .32;
        }
        if (id == 4. && aperture < -.779 && aperture > -.781) outgoingLight += vec3(.46,.43,.38);
        #include <opaque_fragment>
      `);
  };
  return expression;
}

// Joint angles in degrees. Longer fingers bend more over the string so
// all four fingertips can land on the same line without curling under it.
const stringLift = [[38, 90, 55], [41, 93, 55], [50, 93, 55], [56, 78, 51]];
const stringPress = [[50, 87, 43], [59, 90, 43], [68, 84, 39], [76, 70, 29]];
// The transverse keys sit just above the tube. Let the fingers fall onto
// the pads from above while both thumbs continue supporting the tube.
const fluteLift = [[35,73,53], [39,85,50], [45,85,41], [57,61,38]];
const flutePress = [[43,81,44], [53,81,53], [59,81,41], [73,55,35]];
const transverse = m => m.instrument === 'flute' || m.instrument === 'piccolo';
const hornTravel = [.42, .24, .17, 0];
const pistonTravel = [.75, .65, .47];

// The shared rig accepts angles for the three joints of each finger. Keep
// one pose per hand and update it before IK rather than solving twice per frame.
function articulate(m, side, strength) {
  const X = m.extra;
  const grip = X.stroke || m.kind === 'flute', touch = m.touch[side];
  let hand = m.p.hands[side];
  if (!hand?.f) {
    hand = {
      f: Array.from({ length: 4 }, () => [0, 0, 0]),
      spread: m.instrument === 'piccolo' ? -.55 : grip ? .19 : .38,
      // A pianist's thumb rests beside the index finger. Transverse
      // flute thumbs support the tube from below without making a fist.
      thumb: m.kind === 'piano' ? [-6, -16, 5, 6]
        : transverse(m) ? [15, -4, 12, 12]
        : grip ? [30, 35, 45, 35] : [24, 17, 22, 17],
    };
    m.p.setHand(side, hand);
  }
  for (let i = 0; i < 4; i++) {
    let press;
    if (X.stroke) press = X.stroke.note.finger === i ? Math.min(1, strength * 4) : 0;
    else if (X.valves) press = i < 3 ? -X.valves[i].position.y / .014 * pistonTravel[i] : 0;
    else if (X.horn) {
      const key = m.kind === 'flute' && side === 'L' ? 2 - i : i;
      press = i < 3 && (X.mask & (1 << key)) ? Math.min(1, strength * 2.5) : 0;
      if (m.kind === 'horn') press *= hornTravel[i];
    } else if (m.kind === 'harp') {
      const t = touch.age;
      press = t < .34 ? Math.sin(Math.PI * t / .34) * (touch.finger === i ? 1 : .48) : 0;
    } else press = touch.finger === i ? touch.press : 0;
    const joint = hand.f[i];
    if (X.stroke || transverse(m)) {
      const lift = X.stroke ? stringLift[i] : fluteLift[i];
      const stop = X.stroke ? stringPress[i] : flutePress[i];
      for (let j = 0; j < 3; j++) joint[j] = lift[j] + (stop[j] - lift[j]) * press;
      continue;
    }
    joint[0] = (grip ? 46 : 10) + i*2 + press*15;
    joint[1] = (grip ? 60 : 20) + i*3 + press*19;
    joint[2] = (grip ? 31 : 12) + i*2 + press*9;
  }
}

export function perform(m, time, beat, strength, hit) {
  const a = Math.min(1, strength);
  const phase = beat * Math.PI + m.phase;
  const phrase = Math.sin(.76*time + m.phase);
  const voice = m.kind === 'voice';
  const conductor = m.kind === 'conductor';
  const face = m.p.expression;
  if (face) {
    face.x = Math.tanh(3 * phrase) * .65 + .16 * Math.sin(phase);
    face.y = .22 * phrase + a * (.5 + .25 * Math.cos(phase));
    face.z = voice ? m.sing * (.55 + .4 * Math.sin(phase * 1.5)) : m.extra.horn ? .42 * a : 0;
  }
  if (conductor) return;
  // Bow, mouthpiece and head are under the same pivot. A small forward
  // downbeat keeps them together, without moving the seated player's feet.
  if (m.sw && m.kind !== 'kit' && m.kind !== 'glock' && m.kind !== 'timpani') {
    m.sw.rotation.x = m.swayK * (.006 * phrase + a * (.022 * Math.cos(phase - m.phase*.84) + .014 * hit));
    // Follow the hands from the hips when reaching for bass strings or the
    // ends of the manual. The arm IK then has room to keep a bent elbow.
    if (m.kind === 'harp') m.sw.rotation.x += .94 * Math.max(0, m.touch.L.reach || 0);
    if (m.kind === 'piano') {
      const right = Math.max(0, -(m.touch.R.x || 0) - .21);
      const left = Math.max(0, (m.touch.L.x || 0) - .21);
      m.sw.rotation.x += .46 * Math.max(right, left);
      m.sw.rotation.z += .36 * (right - left);
    }
  }
  if (m.p.tier !== 'hero' && !transverse(m)) return;
  switch (m.kind) {
    case 'piano': case 'harp': case 'flute':
      articulate(m, 'L', a);
      articulate(m, 'R', a);
      break;
    case 'trumpet': articulate(m, 'R', a); break;
    case 'horn': articulate(m, 'L', a); break;
    case 'violin': case 'viola': case 'cello': case 'bass':
      articulate(m, 'L', a);
      break;
  }
}
