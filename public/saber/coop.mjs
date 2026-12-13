// There is only one mission per room. Each local boss pose is a projection of
// the same core. A late join never creates another health bar or refills it.
export function createMission(count) {
  const target = Math.max(3, count * 3);
  const boss = { hp: 0, max: 0 };
  let kills = 0;
  function ready(elapsed, limit) {
    return elapsed >= limit || kills >= target;
  }
  function shootDown() {
    kills++;
    return kills % 3 === 0;
  }
  function summon(players, base) {
    if (boss.max) return boss;
    const n = Math.max(1, players.filter(p => !p.away).length);
    boss.hp = boss.max = Math.round(base * (1 + .58 * (n - 1)));
    for (const p of players) {
      p.hp = Math.min(100, p.down ? 50 : p.hp + 25);
      p.down = false;
      p.result = null;
    }
    return boss;
  }
  function status() {
    return { kills, target, hp: boss.hp, max: boss.max };
  }
  return {boss, ready, shootDown, summon, status, won: () => boss.max > 0 && boss.hp === 0};
}
