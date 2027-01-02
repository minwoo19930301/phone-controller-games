import { BITE_POINT } from './scale.mjs';

// 총구의 밝기는 프레임 수 대신 방아쇠를 당긴 뒤 경과한 초로 계산한다.
export function muzzleGain(age) {
  if (age < 0 || age >= 0.115) return 0;
  return (1 - age / 0.115) ** 2.4;
}

// 팔을 뻗는 순서가 실제로 온 적만 예고한다. 일단 물었으면 다음 주기까지 쉰다.
export function attackProgress(zb) {
  if (zb.state !== 'attack' || zb.stagger > 0 || zb.stunned > 0 || zb.practice) return null;
  if (zb.kind === 'boss') return zb.chargeT > 0 ? zb.charge : null;
  if (!zb.swing || zb.biteDone || zb.atkT >= BITE_POINT) return null;
  return zb.atkT / BITE_POINT;
}
