// Mirror the camera's object-fit: cover crop. Light outside the viewfinder
// should not tint the weapon or suppress the low light hint after rotation.
export function cameraCrop(width, height, viewWidth, viewHeight) {
  if (!(width > 0 && height > 0 && viewWidth > 0 && viewHeight > 0)) return null;
  const scale = Math.max(viewWidth / width, viewHeight / height);
  const w = viewWidth / scale, h = viewHeight / scale;
  return { x: (width - w) / 2, y: (height - h) / 2, w, h };
}

// The 8×8 sample stays on the phone. Give the centre extra weight.
export function measureLight(pixels) {
  let r = 0, g = 0, b = 0, left = 0, right = 0;
  for (let i = 0; i < 64; i++) {
    const x = i % 8, y = i >> 3;
    const weight = x >= 2 && x < 6 && y >= 2 && y < 6 ? 2 : 1;
    const rr = pixels[i * 4], gg = pixels[i * 4 + 1], bb = pixels[i * 4 + 2];
    r += rr * weight; g += gg * weight; b += bb * weight;
    const luminance = (rr * 0.213 + gg * 0.715 + bb * 0.072) * weight;
    if (x < 4) left += luminance; else right += luminance;
  }
  const level = (right + left) / 80;
  // In deep shadow even a single code value of sensor noise can flip the
  // apparent light direction. Ease into a soft fill and keep the glove edge.
  const confidence = Math.min(1, level / 43);
  const power = Math.min(1.43, 0.16 + level / 168 + 0.08 * (1 - confidence) ** 2);
  return {
    r: r / 80, g: g / 80, b: b / 80, level,
    direction: confidence * (right - left) / (right + left + 1),
    power, rim: Math.max(0.82, 0.44 + power * 0.68)
  };
}

// Don't flash a warning when passing a doorway or sweeping across a dark
// jersey. A brighter exit threshold prevents chatter in marginal light.
export function lightMeter() {
  let dark = false, since = null;
  function update(level, now) {
    if (level >= 43) dark = false;
    if (level < 28) {
      since ??= now;
      if (now - since >= 850) dark = true;
    } else since = null;
    return dark;
  }
  return { update, get dark() { return dark; } };
}

// Keep the projected muzzle axis on the reticle even on narrow screens.
// The horizontal and vertical screen offsets have equal world units.
export function gripPose(aspect, t, swayX, swayY) {
  const travel = Math.min(1, aspect / 0.49);
  const scale = 0.59 * (0.65 + 0.35 * travel);
  const x = 0.036 * travel + Math.sin(t * 1.3) * 0.003 + swayX;
  const y = -0.312 + Math.sin(t * 2.1) * 0.003 + swayY;
  const pitch = 0.205;
  const yaw = Math.asin(x * Math.tan(pitch) / (-y - 0.035 * scale / Math.cos(pitch)));
  return { x, y, scale, pitch, yaw };
}

// The detector can briefly retain a box after a camera switch or a missed
// detection. Only use current observations. Allow for slower CPU detection.
export function freshTrack(track, now, openedAt, ms) {
  return track.seen >= openedAt && now - track.seen <= Math.max(230, Math.min(520, ms * 2.25 + 70));
}

// Elevation of the rear camera measured from straight down. Beta alone
// describes a short edge of the device, so it falls to zero on a quarter
// turn even if the lens is still looking straight ahead.
export function cameraTilt(beta, gamma = 0) {
  const rad = Math.PI / 180;
  return Math.acos(Math.cos(beta * rad) * Math.cos(gamma * rad)) / rad;
}

// Ease small detector noise on the overlay only. Sharp movement, newly
// acquired targets and rotations snap immediately to the new projection.
export function steadyBox(previous, box, dt) {
  if (!previous || dt > 0.16 || Math.hypot(box.x - previous.x, box.y - previous.y) > box.w * 0.13) return box;
  const k = 1 - Math.exp(-32 * dt);
  return {
    x: previous.x + (box.x - previous.x) * k, y: previous.y + (box.y - previous.y) * k,
    w: previous.w + (box.w - previous.w) * k, h: previous.h + (box.h - previous.h) * k
  };
}

// ---------- 장소의 빛 ----------
// 작은 카메라 장면에서 빛이 어디서 어떤 색으로 오는지, 화면의 검정과 잡음이 얼마나 되는지 읽습니다.
export function lightField({ data, w, h }) {
  const hist = new Uint32Array(256), stepX = Math.max(1, w / 45 | 0), stepY = Math.max(1, h / 80 | 0);
  let n = 0, sum = 0, r = 0, g = 0, b = 0;
  const jitter = [];
  for (let y = 1; y < h - 1; y += stepY) for (let x = 2; x < w - 2; x += stepX) {
    const i = (y * w + x) * 4, l = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    hist[l]++; n++; sum += l; r += data[i]; g += data[i + 1]; b += data[i + 2];
    jitter.push(Math.abs(2 * data[i + 1] - data[i - 3] - data[i + 5]));
  }
  const at = (k) => { let c = 0; for (let i = 0; i < 256; i++) { c += hist[i]; if (c >= n * k) return i; } return 255; };
  const low = at(0.02), high = at(0.97), mean = sum / n;
  let wx = 0, wy = 0, ws = 0, kr = 0, kg = 0, kb = 0;
  for (let y = 1; y < h - 1; y += stepY) for (let x = 2; x < w - 2; x += stepX) {
    const i = (y * w + x) * 4, l = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    if (l < high) continue;
    const k = 1 + 0.6 * (1 - y / h); // 같은 밝기면 위쪽(하늘·천장 등)
    wx += (x / w - 0.5) * k; wy += (0.5 - y / h) * k; ws += k; kr += data[i] * k; kg += data[i + 1] * k; kb += data[i + 2] * k;
  }
  const top = Math.max(1, kr, kg, kb);
  jitter.sort((p, q) => p - q);
  return {
    mean, low, high, x: ws ? 2 * wx / ws : 0, y: ws ? 2 * wy / ws : 0.5,
    key: ws ? [kr / top, kg / top, kb / top] : [1, 1, 1], tint: [r, g, b].map((v) => v / Math.max(1, r, g, b)),
    contrast: Math.min(6, (high + 8) / (mean + 8)), grain: Math.min(0.09, (jitter[jitter.length >> 2] || 0) / 255 * 0.9 + 0.012 + 0.03 * Math.max(0, 1 - mean / 70))
  };
}

// ---------- 조준 유지 ----------
// 사람이 걷고 손이 떨려도 조준이 깜빡이지 않게 합니다. 놓기는 조금 늦게, 다른 사람으로 옮기기는 확실할 때만.
export const HOLD_MS = 180, SWITCH_MS = 90;
export function aimLock() {
  let id = null, insideAt = 0, rival = null, rivalAt = 0;
  // look(hold): 조준점의 사람({ track, held? }) 또는 null
  function update(look, now) {
    const hit = look(id);
    if (!hit) { if (now - insideAt > HOLD_MS) id = null; rival = null; return null; }
    const t = hit.track.id;
    if (id == null || t === id) { id = t; insideAt = now; rival = null; return hit; }
    if (rival !== t) { rival = t; rivalAt = now; }
    if (now - rivalAt < SWITCH_MS) return look(id, true) || hit;
    id = t; insideAt = now; rival = null;
    return hit;
  }
  return { update, clear() { id = rival = null; }, get id() { return id; } };
}

// 몸에 붙은 자리: 상자 가운데와 머리 끝을 기준으로 키에 대한 비율로 기억합니다.
export function pinTo(b, x, y) {
  const t = b.tall || b.h;
  return { u: (x - b.x - b.w / 2) / t, v: (y - b.y) / t };
}
export function pinAt(b, pin) {
  const t = b.tall || b.h;
  return { x: b.x + b.w / 2 + pin.u * t, y: b.y + pin.v * t };
}
