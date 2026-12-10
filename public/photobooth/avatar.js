// 시험용 가짜 셀카: 봇(?bots=N)과 카메라 없는 시험 폰(?fakecam=1)이 씁니다.
// 사람은 portrait.js(사람 키트 hero + 사진관 커튼, three.js)가 그리고, 여기서는 그 위에 'BOT'/'시험' 표시를 붙입니다.
// 3D 모듈은 처음 쓰일 때만 불러옵니다(진짜 카메라만 쓰는 판에서는 three.js 를 받지 않음). 준비되기 전에는 빈 배경만 그립니다.

import { SANS, ANTON, rrect } from './frames.js';

// 포즈 미션 목록. 마지막 컷은 늘 '단체 손하트'로 끝냅니다.
export const POSES = [
  { k: 'cheek', text: '볼하트', e: '🥰', tip: '주먹 쥔 손을 볼에 대고 하트!' },
  { k: 'wow', text: '깜짝 놀란 얼굴', e: '😲', tip: '입을 크게 벌리고 눈을 동그랗게' },
  { k: 'v', text: '브이', e: '✌️', tip: '손가락 두 개로 브이!' },
  { k: 'flower', text: '꽃받침', e: '🌸', tip: '두 손으로 턱을 받쳐요' },
  { k: 'wink', text: '윙크', e: '😉', tip: '한쪽 눈을 찡긋' },
  { k: 'tongue', text: '메롱', e: '😛', tip: '혀를 살짝 내밀어요' },
  { k: 'thumbs', text: '엄지 척', e: '👍', tip: '엄지를 번쩍!' },
  { k: 'cool', text: '시크하게', e: '😎', tip: '웃지 말고 멋있게' },
  { k: 'fight', text: '파이팅!', e: '💪', tip: '주먹 쥐고 힘차게' }
];
export const GROUP_HEART = { k: 'heart', text: '단체 손하트', e: '💞', tip: '다 같이 손으로 큰 하트!' };
export const POSE = Object.fromEntries([...POSES, GROUP_HEART].map((p) => [p.k, p]));

// 자리마다 커튼 색(3D 가 준비되기 전 빈 배경도 같은 색)
const TINT = {
  1: ['#d98e9c', '#9c5a68'], 2: ['#8db2d0', '#4f6f8c'], 3: ['#a98abf', '#6a4f80'], 4: ['#86bca2', '#4a7a62'], 5: ['#a98fd0', '#6a5490'],
  6: ['#e3a0c4', '#a0607f'], 7: ['#78c4c0', '#467e7a'], 8: ['#e0a878', '#9c6c44'], 9: ['#a6c87a', '#66823e'], 10: ['#a8b0c0', '#646c7c']
};

let mod = null;
let loading = null;
let gateFn = null;
let warm = null; // 모듈이 오기 전에 부탁받은 미리 만들기
function load() {
  if (loading) return;
  loading = import('./portrait.js').then((m) => {
    mod = m;
    if (gateFn && m.setBuildGate) m.setBuildGate(gateFn);
    if (warm && m.prewarm) m.prewarm(warm.slots, warm.poses);
    warm = null;
  }).catch((e) => { console.warn('portrait', e); });
}

function placeholder(ctx, w, h, o) {
  const c = TINT[((o.slot || 1) - 1) % 10 + 1];
  const g = ctx.createRadialGradient(w / 2, h * 0.42, 0, w / 2, h * 0.42, Math.max(w, h) * 0.75);
  g.addColorStop(0, c[0]);
  g.addColorStop(1, c[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // 준비 중 점 세 개
  const m = Math.min(w, h);
  const t = o.t || 0;
  for (let i = 0; i < 3; i++) {
    ctx.fillStyle = `rgba(255,255,255,${0.25 + 0.35 * Math.max(0, Math.sin(t * 4 - i * 0.9))})`;
    ctx.beginPath();
    ctx.arc(w / 2 + (i - 1) * m * 0.06, h / 2, m * 0.018, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * 가짜 셀카 한 장. (w, h) 캔버스 크기, o: { slot, t(초), pose, badge('BOT'|'시험'), color, still }
 * 사람은 머리와 손이 가운데에 오게 찍어서 가로·세로 어느 칸에 잘라 넣어도 보입니다.
 */
export function drawAvatar(ctx, w, h, o = {}) {
  load();
  let drawn = false;
  if (mod) {
    try { drawn = mod.drawPortrait(ctx, w, h, o); } catch (e) { console.warn('portrait', e); }
  }
  if (!drawn) placeholder(ctx, w, h, o);

  // 가짜 표시
  if (o.badge) {
    const m = Math.min(w, h);
    const fs = Math.max(10, m * 0.07);
    ctx.font = `400 ${fs}px ${ANTON}`;
    const tw = ctx.measureText(o.badge).width + fs * 1.0;
    ctx.fillStyle = 'rgba(15,15,22,.72)';
    rrect(ctx, w - tw - fs * 0.6, fs * 0.6, tw, fs * 1.5, fs * 0.75);
    ctx.fill();
    ctx.fillStyle = o.color || '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(o.badge, w - tw / 2 - fs * 0.6, fs * 1.38);
  }
  return drawn;
}

/** 3D 사람이 준비됐는지(봇 사진을 찍기 전에 확인). pose 를 주면 그 포즈의 표정까지 */
export function avatarReady(slot, pose) {
  load();
  return Boolean(mod && mod.ready(slot, pose));
}

/** 이 판의 봇 자리·포즈에 필요한 사람을 미리 만들기 시작합니다(필요한 표정만) */
export function avatarPrewarm(slots, poses) {
  load();
  if (mod && mod.prewarm) mod.prewarm(slots, poses);
  else warm = { slots, poses };
}

/** 3D 사람 만들기 허락 함수(만드는 동안 화면이 멈추므로 카운트다운 중엔 미룸) */
export function avatarGate(fn) {
  gateFn = fn;
  if (mod && mod.setBuildGate) mod.setBuildGate(fn);
}

/** 큰 해상도 한 장(사진 대신 보낼 것). 반환: 캔버스 */
export function avatarCanvas(w, h, o) {
  const c = document.createElement('canvas');
  c.width = Math.round(w);
  c.height = Math.round(h);
  drawAvatar(c.getContext('2d'), c.width, c.height, { ...o, still: true });
  return c;
}

export function avatarStats() {
  return mod ? mod.portraitStats() : null;
}

export { SANS };
