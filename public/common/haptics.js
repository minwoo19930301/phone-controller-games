// 기존 컨트롤러와 큰 화면의 호출 규약만 남긴다. 입력, 저장값, URL과 무관하게
// 진동이나 소켓 전송 없이 대체 소리와 화면 효과도 만들지 않는다.
const off = () => 'off';
const ignore = () => {};
const unsubscribe = () => ignore;
const nav = globalThis.navigator;
const ua = nav?.userAgent || '';
// 사진 저장의 iOS 공유 경로에서 사용한다.
const isIOS = !/Android/i.test(ua) && (/iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1));

export const haptics = Object.freeze({
  isIOS, mode: 'off', enabled: false, canVibrate: false, capability: 'none',
  hit: ignore, shot: ignore, success: ignore, fail: ignore, tick: ignore,
  play: off, buzz: off, unlock: off, flash: ignore,
  listen: unsubscribe, onEvent: unsubscribe,
  config: () => ({ mode: 'off', sound: false, flash: false }),
  mountToggle: ignore, setEnabled: ignore, testVibration: off, testMessage: () => ''
});

export const sendHaptic = ignore;
export default haptics;
