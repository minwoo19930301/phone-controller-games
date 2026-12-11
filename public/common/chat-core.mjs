// Pure helpers for chat.js (kept in .mjs so node tests can import them).
export const CHAT_MAX_LEN = 120;
export const CHAT_MIN_GAP_MS = 800;

const BS = String.fromCharCode(92);
const CONTROL_RE = new RegExp('[' + ['0000-%u001f', '007f-%u009f', '200b-%u200f', '2028-%u202e', '2066-%u2069', 'feff'].map((x) => BS + 'u' + x.replace('%', BS)).join('') + ']', 'g');

export function cleanChat(text, maxLen = CHAT_MAX_LEN) {
  if (text == null) return '';
  let s = String(text).replace(CONTROL_RE, ' ').replace(/\s+/g, ' ').trim();
  if (s.length > maxLen) s = Array.from(s).slice(0, maxLen).join('').trim();
  return s;
}

// Pure rate limiter. state = { last } (ms of last accepted message, or undefined).
// Returns { ok, wait, state }. Never mutates the input state.
export function chatRateCheck(state, now, minGapMs = CHAT_MIN_GAP_MS) {
  const last = state && Number.isFinite(state.last) ? state.last : -Infinity;
  const gap = now - last;
  if (gap >= minGapMs || gap < 0) return { ok: true, wait: 0, state: { last: now } };
  return { ok: false, wait: minGapMs - gap, state: { last } };
}
