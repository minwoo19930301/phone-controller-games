import { t } from '/common/i18n.js';
import { MENU } from './kitchen.mjs';

const svg = content => `<svg viewBox="0 0 36 36" aria-hidden="true">${content}</svg>`;
const art = {
  fries: svg('<path stroke="#ffcd51" stroke-width="4" d="m6 7 4 15M13 3l1 17M20 6l-1 13m9-16-4 17m8-10-3 10"/><path fill="#ff6241" d="M3 13Q18 21 33 13L29 33H7Z"/><path fill="#cd381d" d="M3 13 10 16 13 33H7Z"/><circle cx="18" cy="25" r="5" fill="#ffd865"/>'),
  drink: svg('<path stroke="#fc795b" stroke-width="3" fill="none" d="M16 13 19 4 28 2"/><path fill="#15bfc9" d="M5 11H30L27 33H9Z"/><path fill="#057f95" d="M5 11H12L16 33H9Z"/><path stroke="#fffae9" stroke-width="4" d="M3 11H32M11 25l16-6"/>'),
  discard: svg('<path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d="M5 9H31M14 9V5H22V9M9 13l2 18h14l2-18M15 15l1 11m5-11-1 11"/>')
};
const tags = ['fries', 'drink'];
const labels = { fries: '감자튀김', drink: '콜라' };
const text = (el, value) => { if (el.textContent !== value) el.textContent = value; };

export function mountKitchen(root, action) {
  const phone = !!action;
  const tag = phone ? 'button' : 'div';
  root.innerHTML = `<div class="k-status"><strong></strong><span></span><b></b></div>
    ${!phone ? '<div class="k-staff"></div>' : ''}
    ${tags.map(k => `<${tag} class="k-side" data-kind="${k}">${art[k]}<b>${t(labels[k])}</b><span></span><small></small></${tag}>`).join('')}
    ${phone ? `<button class="k-bin" disabled>${art.discard}<b>${t('버리기')}</b><small>${t('길게 누르기')}</small></button>` : ''}`;
  const [rep, traffic, parties] = root.querySelector('.k-status').children;
  const staff = root.querySelector('.k-staff');
  const sides = Array.from(root.querySelectorAll('.k-side'));
  const bin = root.querySelector('.k-bin');
  let hold = 0;
  function cancel() {
    clearTimeout(hold);
    hold = 0;
    bin.classList.remove('holding');
  }
  if (phone) {
    for (const b of sides) b.addEventListener('click', () => action(b.dataset.kind));
    bin.addEventListener('pointerdown', e => {
      if (hold || e.button !== 0 || bin.disabled) return;
      bin.setPointerCapture(e.pointerId);
      bin.classList.add('holding');
      hold = setTimeout(() => { cancel(); if (!bin.disabled && document.body.classList.contains('playing')) action('discard'); }, 550);
    });
    for (const ev of ['pointerup','pointercancel','lostpointercapture']) bin.addEventListener(ev, cancel);
    window.addEventListener('blur', cancel);
  }
  return (data, count = 0) => {
    if (!data) return;
    const delta = data.traffic - 100;
    text(rep, `★ ${t('평판')} ${data.rep}${data.trend > 0 ? ' ↑' : data.trend < 0 ? ' ↓' : ''}`);
    text(traffic, `${t('손님')} ${delta > 0 ? '+' : ''}${delta}%`);
    text(parties, data.parties ? t('단체 {n}팀', { n: data.parties }) : '');
    rep.classList.toggle('k-low', data.trend < 0 || data.rep < 40);
    traffic.classList.toggle('k-low', delta < 0);
    if (staff) text(staff, t('버거 재고 {n} · 도우미 {h}명', { n: data.stock, h: data.helpers }));
    for (const b of sides) {
      const k = b.dataset.kind, { n, need, seconds } = data[k], item = MENU[k];
      const missing = need > n;
      const add = Math.min(item.cap - n, item.batch);
      text(b.querySelector('span'), t('재고 {n} · 주문 {m}', { n, m: need }));
      text(b.querySelector('small'), seconds ? t('{n}초', { n: seconds }) : !add ? t('가득 참') :
        phone ? t('+{n} 만들기', { n: add }) : missing ? t('부족') : '');
      b.classList.toggle('k-low', missing);
      b.classList.toggle('k-busy', !!seconds);
      if (phone) b.disabled = !!seconds || !add;
    }
    if (bin) {
      if (!count && hold) cancel();
      bin.disabled = !count;
      text(bin.querySelector('b'), count ? t('{n}개 버리기', { n: count }) : t('버리기'));
    }
  };
}

// Reuse the same art as the phone so a ticket is recognizable at a glance.
export function ticketSides(c) {
  return tags.filter(k => c[k]).map(k => `<span class="k-order">${art[k]}${c[k]}</span>`).join('');
}
