// AR 마피아의 순수 계산: 조준을 버티면 확정, 겨눈 사람 분류, 밤 진행 순서, 숙이기(살리기). DOM 없음(node 시험용).
// 밤 화면에 쓰는 함수는 역할을 인자로 받지 않습니다. 모든 폰이 똑같이 보여야 하기 때문입니다.

export const HOLD_MS = 1500;
export const GRACE_MS = 300; // 검출이 잠깐 끊겨도 이만큼은 같은 사람으로
export const NIGHT_RAISE = 4; // 폰을 드는 시간(초)
export const NIGHT_LOWER = 3; // 폰을 내리는 시간(초)

// 같은 사람을 holdMs 동안 겨누면 한 번만 fire. 다른 사람이 잡히면 처음부터.
export function createDwell({ holdMs = HOLD_MS, graceMs = GRACE_MS } = {}) {
  let slot = null, since = 0, seen = 0, done = false, last = 0;
  const reset = () => { slot = null; done = false; };
  return {
    reset,
    step(target, now) {
      // 화면이 잠깐 멈췄던 시간은 버틴 것으로 치지 않습니다(느린 폰도 이어서 채워지게 처음으로 돌리지는 않음).
      const gap = now - last;
      if (gap > 2000) reset();
      else if (gap > graceMs) { since += gap; seen += gap; }
      last = now;
      if (target != null && target !== slot) { slot = target; since = now; seen = now; done = false; }
      else if (target != null) seen = now;
      else if (slot != null && now - seen > graceMs) reset();
      if (slot == null) return { slot: null, progress: 0, fire: false };
      const progress = done ? 1 : Math.min(1, (seen - since) / holdMs);
      const fire = !done && target === slot && now - since >= holdMs;
      if (fire) done = true;
      return { slot, progress: fire ? 1 : progress, fire };
    }
  };
}

// ar-person 의 aim() 결과를 게임 말로. sure: 확실(버티면 확정) · maybe: 헷갈림(두 번 확인) · view: 보이지만 고를 수 없음
export function aimKind(hit, { selectable = [], dead = [] } = {}) {
  if (!hit) return { kind: 'none', slot: null };
  if (hit.slot == null) return { kind: hit.why === 'stranger' ? 'stranger' : 'unsure', slot: null };
  if (dead.includes(hit.slot)) return { kind: 'dead', slot: hit.slot };
  if (!selectable.includes(hit.slot)) return { kind: 'view', slot: hit.slot };
  return { kind: hit.confidence >= 1 ? 'sure' : 'maybe', slot: hit.slot };
}

// 밤: 폰 들기 → 훑기 → 내리기. 걸린 시간만으로 정합니다.
export function nightCue(elapsed, dur) {
  const lowerAt = Math.max(NIGHT_RAISE + 1, dur - NIGHT_LOWER);
  if (elapsed < NIGHT_RAISE) return { name: 'raise', left: Math.ceil(NIGHT_RAISE - elapsed) };
  if (elapsed < lowerAt) return { name: 'sweep', left: Math.ceil(lowerAt - elapsed) };
  return { name: 'lower', left: Math.max(0, Math.ceil(dur - elapsed)) };
}
export const NIGHT_TEXT = {
  raise: ['폰을 들어요', '꾹 눌러 확인으로 내 할 일을 봐요'], // 모두에게 시켜야 누가 보는지 티가 나지 않습니다
  sweep: ['천천히 모두를 훑어요', '고를 때는 멈추지 말고 화면을 살짝 눌러요'],
  lower: ['폰을 내려요', '모두 같이 내려요']
};

// 폰 뒤 카메라가 아래를 보게 숙이고 버티면 '살리기'. 먼저 세워 든 적이 있어야 합니다(책상에 둔 폰 방지).
export function createSpare({ holdMs = HOLD_MS, up = 60, down = 30 } = {}) {
  let armed = false, since = null;
  return {
    reset() { armed = false; since = null; },
    step(beta, now) {
      if (typeof beta !== 'number') return { progress: 0, fire: false };
      if (beta > up) { armed = true; since = null; }
      if (!armed || beta >= down || beta < -60) { since = null; return { progress: 0, fire: false }; }
      if (since == null) since = now;
      const progress = Math.min(1, (now - since) / holdMs);
      if (progress < 1) return { progress, fire: false };
      armed = false; since = null;
      return { progress: 1, fire: true };
    }
  };
}

// 겨누고 버티기·숙이기는 아직 안 정한 표만 정합니다. 투표한 뒤 폰을 내려놓거나 기권한 뒤 그대로 들고 있는 것만으로
// 표가 바뀌지 않게, 바꾸는 것은 단추로만 합니다. 단계가 막 바뀌었을 때(아까부터 들고 있던 폰)도 잠깐 기다립니다.
export const GESTURE_WAIT_MS = 2000;
export const gestureMayVote = (current, sinceStage = Infinity) => (current === undefined || current === null) && sinceStage >= GESTURE_WAIT_MS;

// 카메라로 고를 수 없는 까닭. 있으면 그 폰만 조용히 목록으로 바꿉니다.
export function cameraTrouble({ camera, stalled }) {
  if (camera === 'denied') return '카메라가 꺼져 있어요';
  if (camera === 'failed') return '카메라를 켜지 못했어요';
  if (camera !== 'ready') return '카메라를 아직 안 켰어요';
  if (stalled) return '카메라가 멈췄어요';
  return '';
}
