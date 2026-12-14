// The counter and drive-through share two independent batches. A completed
// order takes all its sides at checkout. Abandoned orders never consume them.
export const MENU = {
  fries: { price: 2, time: 4.5, batch: 5, cap: 15 },
  drink: { price: 1, time: 2.6, batch: 6, cap: 18 }
};
const types = Object.keys(MENU);
export const newKitchen = () => Object.fromEntries(types.map(k => [k, {
  stock: 2, remaining: 0, shortage: 0, sold: 0, cooked: 0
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
export const canPack = (S, c) => types.every(k => S.kitchen[k].stock >= (c[k] || 0));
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
  tray.remaining = MENU[k].time;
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
        const n = Math.min(recipe.cap - tray.stock, recipe.batch);
        tray.stock += n;
        tray.cooked += n;
        tray.remaining = 0;
      }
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
    traffic: Math.round(100 * trafficFor(S.reputation)), parties: need.parties,
    helpers: S.cashiers.length + S.workers.filter(w => w.kind === 'runner').length,
    stock: S.islands.reduce((n,i)=>n+i.out.length,0) + S.registers.reduce((n,r)=>n+r.rack.length,0) + S.drive.shelf.length
  };
  for (const k of types) {
    const tray = S.kitchen[k];
    view[k] = { n: tray.stock, need: need[k], seconds: Math.ceil(tray.remaining) };
  }
  return view;
}
