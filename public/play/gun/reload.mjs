// 장전 동작: 총구를 아래로 까딱 내렸다가 다시 올리기. DOM 없이 node 시험(scripts/test-gun-reload.mjs)에서도 씁니다.
// 겨누는 중에는 높이가 화면 안(±rangeY 도)에서만 움직이므로, '화면 아래 바깥까지 빠르게 떨어졌다가 금방 돌아오기'만 장전으로 봅니다.
// 그냥 폰을 내려놓는 것(돌아오지 않음)이나 천천히 내리는 것은 장전이 아닙니다.
export const DIP = {
  drop: 30, // 최근 높은 자세에서 이만큼(도) 넘게 떨어지고
  below: 16, // 화면 아래 끝보다 이만큼 더 아래까지 가야 하고
  fallMs: 450, // 이 시간 안에 떨어지고
  back: 18, // 바닥에서 이만큼 다시 올라오면 장전
  backMs: 750, // 바닥을 찍고 이 시간 안에
  coolMs: 700 // 한 번 잡은 뒤 쉬는 시간
};

/** pitch: 중앙 맞추기 기준의 높이(도, 위가 +). rangeY: 화면 위아래 끝의 각도(도). 돌려주는 값: 'reload' | null */
export function createDipDetector(o = DIP) {
  let buf = [];
  let dip = null; // { t: 마지막으로 바닥이 내려간 시각, low }
  let coolUntil = -1e9;
  return {
    reset() {
      buf = [];
      dip = null;
    },
    push(t, pitch, rangeY) {
      buf.push({ t, p: pitch });
      while (buf.length && buf[0].t < t - o.fallMs) buf.shift();
      if (t < coolUntil) return null;
      // After a screen lock the first sample may already be upright. Expire
      // the old gesture before comparing that sample with the previous low.
      if (dip && (t < dip.t || t - dip.t > o.backMs)) {
        dip = null;
        buf = [{ t, p: pitch }];
        return null;
      }
      if (dip) {
        if (pitch < dip.low) {
          dip.low = pitch;
          dip.t = t;
        } else if (pitch - dip.low >= o.back) {
          dip = null;
          buf = [{ t, p: pitch }];
          coolUntil = t + o.coolMs;
          return 'reload';
        }
        return null;
      }
      let hi = -999;
      for (const s of buf) hi = Math.max(hi, s.p);
      if (hi - pitch >= o.drop && pitch <= -(rangeY + o.below)) dip = { t, low: pitch };
      return null;
    }
  };
}
