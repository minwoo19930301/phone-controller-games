// The counter and drive-through share two independent batches. A completed
// order takes all its sides at checkout. Abandoned orders never consume them.
export const MENU = {
  fries: { price: 2, time: 4.5, batch: 5, cap: 15 },
  drink: { price: 1, time: 2.6, batch: 6, cap: 18 }
};
const types = Object.keys(MENU);

// 영업 실적으로 장비가 추가됩니다. 영업을 이어 가면 장비와 실적을 함께 넘깁니다.
export const EQUIPMENT = [
  { id: 'fryer', at: 3, name: '더블 튀김기', cue: '더블 튀김기 설치 · 한 번에 8개' },
  { id: 'soda', at: 7, name: '자동 음료기', cue: '자동 음료기 설치 · 콜라 자동 보충' },
  { id: 'pager', at: 12, name: '대기 호출기', cue: '대기 호출기 설치 · 손님 인내 +12초' },
  { id: 'packer', at: 18, name: '자동 포장기', cue: '자동 포장기 설치 · 포장 속도 +50%' }
];
export const SPECIALS = {
  heat: { label: '폭염 · 콜라 추가', traffic: 1.1 },
  fries: { label: '감자 축제 · 감자튀김 추가', traffic: 1.1 },
  express: { label: '출퇴근길 · 1인 주문 급증', traffic: 1.5 },
  tips: { label: '팁 타임 · 빠른 응대 +3', traffic: 1.15 }
};
const specials = Object.keys(SPECIALS);
export function specialAt(S) {
  if (S.phase !== 'open' || S.dayLength < 60) return null;
  const u = S.t / S.dayLength;
  // 점심·저녁 러시 사이에 하루 세 번. 같은 날 같은 시드의 재현성을 유지합니다.
  const slot = [.12, .5, .81].findIndex(start => u >= start && u < start + .115);
  if (slot < 0) return null;
  return specials[(S.seed + S.day + slot * (S.seed % 2 ? 1 : 3)) % specials.length];
}
export function applySpecial(menu, special) {
  if (menu.party) return menu;
  if (special === 'heat') menu.drink++;
  if (special === 'fries') menu.fries++;
  if (special === 'express') {
    menu.order = 1;
    menu.fries = Math.min(1, menu.fries);
    menu.drink = Math.min(1, menu.drink);
  }
  return menu;
}
export function serviceTraffic(S) {
  // 빈 계산대는 손님을 빨리 채우고, 줄이 길어지면 추가 유입을 줄입니다.
  const queue = S.registers.reduce((n, r) => n + r.queue.length, 0);
  const lanes = S.registers[1].open ? 2 : 1;
  const room = Math.max(0, 1 - queue / (lanes * 4));
  return trafficFor(S.reputation) * (1.06 + room * (.45 + (SPECIALS[S.special]?.traffic ?? 1) - 1));
}
// 두 번째 손님이 들어올 여유가 있을 때까지만 홍보를 받습니다.
const canPromote = S => S.phase === 'open' && S.dayLength - S.t >= 1.6 &&
  S.registers.some(r => r.open && r.queue.length <= 3);
export const bellReady = S => S.t >= S.bellUntil && S.firstForced && canPromote(S);
export const sideBatch = (S, k) => k === 'fries' && S.equipment.fryer ? 8 : MENU[k].batch;
export const newKitchen = () => Object.fromEntries(types.map(k => [k, {
  stock: 2, remaining: 0, duration: 0, shortage: 0, sold: 0, cooked: 0
}]));

export function orderMenu(id, count, look, drive = false) {
  // A party arrives in each group of tickets, with enough time to prepare
  // a first batch before the first group comes through the door.
  const party = drive ? id % 6 === 3 : id % 11 === 5;
  const order = party ? 6 + (look % 5) : count;
  const fries = party ? Math.ceil(order / 2) : look % 4 < 2 ? Math.ceil(order / 2) : 0;
  const drink = party ? order : look % 4 === 0 || look % 4 === 2 ? Math.min(3, order) : 0;
  return { order, party, fries, drink };
}
export const sidePrice = c => (c.fries || 0) * MENU.fries.price + (c.drink || 0) * MENU.drink.price;
// 버거를 하나라도 건넨 주문은 이미 포장을 시작한 것입니다. 다른 계산대나
// 드라이브 스루가 그 사이드를 가져가지 못하게 하고, 결제할 때 한 번만 차감합니다.
// 손님이 떠나면 giveBack이 got을 0으로 되돌리므로 예약도 함께 사라집니다.
export function canPack(S, c) {
  if (!c.fries && !c.drink) return true;
  let fries = S.kitchen.fries.stock;
  let drink = S.kitchen.drink.stock;
  for (const lane of [S.customers, S.drive.cars]) {
    for (const other of lane) {
      if (other === c || !other.got || (other.state !== 'queue' && other.state !== 'wait')) continue;
      fries -= other.fries || 0;
      drink -= other.drink || 0;
    }
  }
  return fries >= (c.fries || 0) && drink >= (c.drink || 0);
}
export function pack(S, c) {
  for (const k of types) {
    const qty = c[k] || 0;
    S.kitchen[k].stock -= qty;
    S.kitchen[k].sold += qty;
  }
}

export function startBatch(S, k) {
  if (!Object.hasOwn(MENU, k) || S.phase === 'done') return false;
  const tray = S.kitchen[k];
  if (tray.remaining > 0 || tray.stock >= MENU[k].cap) return false;
  tray.duration = MENU[k].time * (k === 'fries' && S.equipment.fryer ? .75 : 1);
  tray.remaining = tray.duration;
  tray.shortage = 0;
  return true;
}
function demand(S) {
  const need = { fries: 0, drink: 0, parties: 0 };
  function add(c) {
    need.fries += c.fries || 0;
    need.drink += c.drink || 0;
    if (c.party) need.parties++;
  }
  for (const c of S.customers) if (c.state === 'queue' || c.state === 'overflow') add(c);
  for (const c of S.drive.cars) if (c.state === 'drive' || c.state === 'wait') add(c);
  return need;
}
export function tickKitchen(S, dt) {
  const need = demand(S);
  for (const k of types) {
    const tray = S.kitchen[k], recipe = MENU[k];
    if (tray.remaining > 0) {
      tray.remaining = Math.max(0, tray.remaining - dt);
      if (tray.remaining < 1e-7) {
        const n = Math.min(recipe.cap - tray.stock, sideBatch(S, k));
        tray.stock += n;
        tray.cooked += n;
        tray.remaining = 0;
      }
    } else if (k === 'drink' && S.equipment.soda && tray.stock <= recipe.cap - recipe.batch) {
      startBatch(S, k);
    } else if (need[k] > tray.stock) {
      // The assistant catches up after a delay. Starting early on a phone
      // matters when the queue fills, while solo games never deadlock.
      tray.shortage += dt;
      if (tray.shortage >= Math.max(1.5, 6 - S.helpers * 1.5 - S.cashiers.length)) startBatch(S, k);
    } else tray.shortage = 0;
  }
}
export function trafficFor(score) {
  return score < 60 ? .65 + .35 * score / 60 : 1 + (score - 60) / 200;
}
export function kitchenView(S) {
  const need = demand(S);
  const view = {
    rep: S.reputation, trend: S.t < S.reviewUntil ? S.review : 0,
    traffic: Math.round(100 * serviceTraffic(S)), parties: need.parties,
    special: S.special, equipment: Object.keys(S.equipment).length, regulars: S.regulars, tips: S.tips,
    bell: bellReady(S) ? 0 : Math.max(1, Math.ceil(S.bellUntil - S.t)),
    full: !canPromote(S),
    helpers: S.cashiers.length + S.workers.filter(w => w.kind === 'runner').length,
    stock: S.islands.reduce((n,i)=>n+i.out.length,0) + S.registers.reduce((n,r)=>n+r.rack.length,0) + S.drive.shelf.length
  };
  for (const k of types) {
    const tray = S.kitchen[k];
    view[k] = { n: tray.stock, need: need[k], seconds: Math.ceil(tray.remaining), batch: sideBatch(S, k),
      progress: tray.remaining ? Math.round(100 * (1 - tray.remaining / tray.duration)) : 0, cooked: tray.cooked };
  }
  return view;
}
