// Hand sockets and instruments use the same local coordinate system, in metres.
// Reuse the basis vectors for the entire ensemble, including simplified rigs.
import * as THREE from 'three';

const R = Math.PI / 180;
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const UPV = V3(0, 1, 0);

// 손 표시 방향. 쥔 손 소켓은 +Y 가 엄지 쪽으로 나가는 막대 방향, +Z 가 손등입니다.
const _ax = V3(), _ay = V3(), _az = V3(), _am = new THREE.Matrix4();
export function aimRod(o, axis, dorsal) {
  _ay.copy(axis).normalize();
  _az.copy(dorsal).addScaledVector(_ay, -_az.dot(_ay)).normalize();
  _ax.crossVectors(_ay, _az);
  o.quaternion.setFromRotationMatrix(_am.makeBasis(_ax, _ay, _az));
  return o;
}
// 펼친 손: 손가락 방향·손등 방향으로. 손 기준틀(X=손가락×손등)에서 소켓 +Y = 0.96·s·X + 0.28·손가락(s: 왼손 +1, 오른손 -1)
const _of = V3(), _od = V3(), _ox = V3();
export function aimOpen(o, side, fingers, dorsal) {
  _of.copy(fingers).normalize();
  _od.copy(dorsal).addScaledVector(_of, -_od.dot(_of)).normalize();
  _ox.crossVectors(_of, _od).multiplyScalar(side === 'L' ? 0.96 : -0.96).addScaledVector(_of, 0.28);
  return aimRod(o, _ox, _od);
}

// Keep the palm clear of the tube even on the much smaller piccolo. The
// middle finger falls onto the middle key of the three played by each hand.
export function fluteGrip(instrument, side) {
  const left = side === 'L', sign = left ? 1 : -1;
  const grip = new THREE.Object3D();
  const scale = instrument.scale.x;
  const key = instrument.userData.keys[left ? 1 : 7];
  grip.position.set(key-.011/scale, .013+.007/scale, sign*.025/scale);
  instrument.add(grip);
  return aimRod(grip, V3(1,0,0), V3(0,0,sign));
}

// 채와 지휘봉의 손잡이에서 grip 만큼 들어간 자리를 손 가운데에 놓습니다.
export function holdStick(p, sd, hand, obj, butt, tip, grip) {
  const w = new THREE.Group();
  const a = V3().subVectors(tip, butt).normalize();
  obj.quaternion.setFromUnitVectors(a, UPV);
  obj.position.copy(butt).addScaledVector(a, grip).applyQuaternion(obj.quaternion).negate();
  w.add(obj);
  w.userData.len = tip.distanceTo(butt) - grip; // 손 가운데에서 머리까지
  // A baton or mallet lies diagonally in the palm. Counter-rotate the
  // wrist target so that the head still lands exactly on the playing face.
  const side = sd === 'R' ? -1 : 1;
  w.rotation.set(-6 * R, 0, side * 56 * R, 'ZXY');
  hand.userData.grip = new THREE.Quaternion().setFromAxisAngle(UPV, side * 40 * R)
    .multiply(w.quaternion.clone().invert());
  p.hold('hand.' + sd, w);
  return w;
}
export function aimStick(hand, shaft) {
  aimRod(hand, shaft, UPV).quaternion.multiply(hand.userData.grip);
}

const _ct = V3(), _acr = V3(), _upv = V3(), _bz = V3(), _ny = V3(), _dl = V3(), _bm = new THREE.Matrix4();
// 활 긋기: 왼손은 지판 목을 쥐고, 오른손은 활대를 쥐고 현 접점에서 d 만큼 오른쪽(손잡이 쪽)에서 밀고 당깁니다.
// 활은 단원 그룹에 두고 매 프레임 자리를 정하며, 오른손이 그 활대를 IK 로 따라갑니다. 활털이 현을 향합니다.
export function bowStroke(m, strength, time = 0) {
  const X = m.extra, inst = X.inst, stroke = X.stroke;
  inst.updateMatrix();
  // Follow the crown of the bridge. The bow is tangent to the selected
  // string and the 22.5 mm hair offset stays in contact during reversals.
  const u = stroke.across;
  const { span, crown, contact, nut } = inst.userData;
  const angle = Math.atan(2 * crown * u / span);
  _ct.copy(contact);
  _ct.x = span * u;
  _ct.z -= crown * u * u;
  _ct.applyMatrix4(inst.matrix);
  _acr.set(Math.cos(angle), 0, -Math.sin(angle)).applyQuaternion(inst.quaternion);
  if (_acr.x < 0) _acr.negate();
  _upv.set(Math.sin(angle), 0, Math.cos(angle)).applyQuaternion(inst.quaternion);
  const distance = .0225 + .007 * Math.max(0, 1 - strength * 4);
  X.gripR.position.copy(_ct).addScaledVector(_upv, distance).addScaledVector(_acr, -stroke.distance);
  aimRod(X.gripR, _acr, UPV);
  // Let the wrist yield around the shaft as the bow decelerates and changes
  // direction. Its centre and the hair-to-string contact stay fixed.
  const roll = .32 * (stroke.distance - .27) + .045 * stroke.velocity;
  X.gripR.rotateY((stroke.bass ? .62 : 0) + roll);
  const len = X.bow.userData.len;
  X.bow.position.copy(X.gripR.position).addScaledVector(_acr, len / 2 - .065);
  _bz.crossVectors(_acr, _upv);
  X.bow.quaternion.setFromRotationMatrix(_bm.makeBasis(_acr, _upv, _bz));
  // The hand follows the fingerboard slope. Its thumb stays behind the neck
  // as the other hand crosses strings, even at the ends of a bow stroke.
  const vibrato = stroke.note.finger < 0 ? 0 : Math.sin(31 * time + m.phase) * .0015 * strength;
  const y = X.neckY - stroke.shift / inst.scale.y + vibrato;
  const along = (y - contact.y) / (nut.y - contact.y);
  const x = u * (span + along * (nut.x - span));
  const z = contact.z + along * (nut.z - contact.z) - (1 - along) * crown * u * u;
  // The finger pad, rather than the centre of the fist, stops the string.
  const hand = X.handScale / inst.scale.y;
  X.gripL.position.set(x + .016 * hand, y, z + .022 * hand).applyMatrix4(inst.matrix);
  _ny.set(0, nut.y - contact.y, nut.z - contact.z).applyQuaternion(inst.quaternion);
  _dl.set(1, 0, .42).applyQuaternion(inst.quaternion);
  aimRod(X.gripL, _ny, _dl);
}
