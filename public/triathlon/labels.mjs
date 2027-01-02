// 앞쪽 선수부터 이름표를 놓고 이미 놓인 이름과 고정 UI를 피해 위로 쌓습니다.
// 점프 안내와 긴 이름은 실제 번역된 너비·높이를 사용합니다.
export function layoutLabels(items, rect, blockers = []) {
  const occupied = blockers.slice();
  const gap = 4;
  const left = rect.x+gap, right = rect.x+rect.w-gap;
  const top = rect.y+gap;
  items.sort((a,b) => b.y-a.y);
  for (const item of items) {
    const half = item.w/2;
    let best = Infinity;
    const offsets = [0,-22,22,-48,48,-82,82];
    for (const dx of offsets) {
      const x = Math.max(left+half,Math.min(right-half,item.x+dx));
      let y = Math.min(item.y,rect.y+rect.h-gap);
      const l = x-half, r = x+half;
      for (;;) {
        const hit = occupied.find(b => l<b.right+gap && r>b.left-gap && y>b.top-gap && y-item.h<b.bottom+gap);
        if (!hit) break;
        y = hit.top-gap;
      }
      const score = Math.abs(x-item.x)*1.95 + item.y-y + Math.max(0,top+item.h-y)*50;
      if (score<best) {
        best = score;
        item.cx = x;
        item.bottom = Math.max(top+item.h,y);
      }
      if (score<1) break;
    }
    occupied.push({ left:item.cx-half, right:item.cx+half, top:item.bottom-item.h, bottom:item.bottom });
  }
  return items;
}

// 실제 거리는 선 끝의 점으로 표시하고 접전 중에도 배번은 각각 읽히게 둡니다.
// 가까운 배번을 한 무리로 묶어 원래 자리의 평균을 중심으로 놓습니다.
export function layoutDots(dots, width) {
  if (!dots.length) return;
  dots.sort((a,b) => a.x-b.x);
  const gap = Math.min(23,width/dots.length);
  const groups = [];
  dots.forEach((dot,i) => {
    const current = { center:dot.x-i*gap, size:1 };
    while (groups.length && groups.at(-1).center > current.center) {
      const prior = groups.pop();
      current.center = (prior.center*prior.size+current.center*current.size)/(prior.size+current.size);
      current.size += prior.size;
    }
    groups.push(current);
  });
  const max = width-gap*(dots.length-1);
  let i = 0;
  for (const group of groups) {
    const center = Math.max(0,Math.min(max,group.center));
    for (let n=0; n<group.size; n++,i++) dots[i].cx = center+i*gap;
  }
}
