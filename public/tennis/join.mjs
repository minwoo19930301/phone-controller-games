// 경기 중에 들어온 폰이 설 자리를 고릅니다. teams = [{ players: [{ kind, slot, bot }] }, ...]
// 돌려주는 값: { team, idx, expand } (expand 는 단식을 복식으로 넓혀야 함) 또는 null(빈자리 없음)
export function lateSeat(teams, slot) {
  const humans = (t) => teams[t].players.filter((p) => p.kind === 'human').length;
  const order = [0, 1].sort((a, b) => humans(a) - humans(b));
  // 시험용 봇이 대신 서 있던 자기 자리가 먼저입니다. 아니면 봇과 실제 폰이 같은 번호를 갖게 됩니다.
  for (let team = 0; team < 2; team++) {
    const idx = teams[team].players.findIndex((p) => p.bot && p.slot === slot);
    if (idx >= 0) return { team, idx, expand: false };
  }
  for (const team of order) {
    const idx = teams[team].players.findIndex((p) => p.kind === 'cpu');
    if (idx >= 0) return { team, idx, expand: false };
  }
  const team = order.find((t) => teams[t].players.length < 2);
  return team === undefined ? null : { team, idx: teams[team].players.length, expand: true };
}
