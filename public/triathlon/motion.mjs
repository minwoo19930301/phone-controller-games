// 자세만 계산합니다. 구간 이동과 입력 판정은 sim.mjs에서 처리합니다.
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi));
const cycle = p => p - Math.floor(p);
const smooth = (a,b,x) => {
  const t = clamp((x-a) / (b-a), 0, 1);
  return t*t*(3-2*t);
};
const sides = [['L',1,0], ['R',-1,.5]];

function hermite(a, b, va, vb, u) {
  const v = 1-u;
  return a*v*v*(1+2*u) + b*u*u*(1+2*v) + u*v*(v*va-u*vb);
}

// 자유형 한 주기. 손목 좌표는 어깨에서부터 팔 길이 단위로 잽니다.
// 위상, 바깥쪽, 진행 방향, 물속 깊이, 손끝 각도, 빗장뼈 올림.
// 당기기와 밀기 사이에 손이 가슴 아래를 지나고 팔꿈치가 손보다 먼저 물 밖으로 나옵니다.
const crawl = [
  [0,    .04,  .96,  .11,  20, 20],
  [.10, -.03,  .989, .10,  10, 24],
  [.19,  .05,  .85,  .32,  51, 17],
  [.28,  .04,  .46,  .60,  91,  9],
  [.38, -.15, -.08,  .73, 104, -1],
  [.48, -.06, -.61,  .63, 127, -4],
  [.57,  .06, -.91,  .33, 157, -8],
  [.63,  .14, -.91,  .12, 159, -8],
  [.69,  .28, -.67, -.04, 136,  0],
  [.76,  .45, -.23, -.11, 105,  8],
  [.83,  .49,  .20, -.17,  67, 13],
  [.92,  .30,  .72, -.10,  32, 17]
];
function crawlArm(p) {
  let i = 0;
  while (i+1 < crawl.length && crawl[i+1][0] <= p) i++;
  const n = crawl.length;
  const prev = crawl[(i+n-1)%n], a = crawl[i], b = crawl[(i+1)%n], next = crawl[(i+2)%n];
  const dt = cycle(b[0]-a[0]), u = (p-a[0])/dt;
  const va = dt / cycle(b[0]-prev[0]), vb = dt / cycle(next[0]-a[0]);
  const point = [];
  for (let j=1; j<a.length; j++) {
    point.push(hermite(a[j], b[j], (b[j]-prev[j])*va, (next[j]-a[j])*vb, u));
  }
  return point;
}

// 한 번 젓는 입력으로 반 주기. 같은 팔이 다시 앞으로 올 때까지 발을 세 번 찹니다.
// 빠르게 연속 입력해도 관절 위치가 순간이동하지 않도록 속도로 따라잡습니다.
export function advanceSwim(st, r, dt, paddling) {
  if (r.strokes < st.strokes) {
    st.strokes = st.phase = st.target = st.kick = 0;
    st.period = .78;
  }
  if (r.strokes > st.strokes) {
    if (st.strokes) {
      const gap = (r.lastStroke - st.lastStroke) / (r.strokes - st.strokes);
      st.period += (clamp(gap, .42, 1.12) - st.period) * .55;
    }
    st.target = Math.min(st.phase+1, st.target + .5*(r.strokes-st.strokes));
    st.lastStroke = r.lastStroke;
    st.strokes = r.strokes;
  }
  const left = st.target - st.phase;
  const rate = Math.min(1.46, .5/st.period + Math.max(0, left-.52)*1.5);
  const step = Math.min(rate*dt, left);
  st.phase += step;
  st.kick += 3*step + (step === 0 ? dt*(paddling ? 1.55 : .45) : 0);
  st.effort += ((paddling ? clamp(.54 + r.v*.22, .6, 1) : .18)-st.effort)*(1-Math.exp(-6*dt));
}

export function swimPose(P, rig, st) {
  const turn = -Math.cos((st.phase-.16)*TAU)*st.effort;
  P.tilt = P.ptilt = P.hy = P.hz = P.side = 0;
  P.hip = 9*turn;
  P.sh = 23*turn;
  P.hands = { L:'flat', R:'flat' };
  P.arms = {};
  P.feet = {};
  for (const [sd,s,off] of sides) {
    const p = cycle(st.phase+off);
    const [x,y,z,angle,rise] = crawlArm(p);
    const a = angle*DEG;
    const exit = smooth(.51,.70,p)*(1-smooth(.84,.99,p));
    P['clav'+sd] = [6,rise];
    P.arms[sd] = {
      space:'root', wrist:[s*x,y,z],
      fingers:[-s*.15*exit, Math.cos(a), Math.sin(a)],
      dorsal:[s*(.25+.68*exit), Math.sin(a),-Math.cos(a)],
      pole:[s*(1-.45*exit), .1*exit, -.48-.64*exit]
    };
    // 무릎보다 발목이 늦게 따라갑니다. 발끝을 누를 때 공용 리그가 발볼을
    // 축으로 발목을 올리므로 그만큼 빼고 발목 궤적을 지정합니다.
    const kick = TAU*(st.kick+off);
    const depth = .145 * Math.sin(kick) * st.effort;
    const curl = .037 * (.5+.5*Math.cos(kick-.24)) * st.effort;
    const pitch = 57 + 9*Math.sin(kick-.2);
    const sin = Math.sin(pitch*DEG), cos = Math.cos(pitch*DEG);
    const toe = rig.toeOff[sd];
    P.feet[sd] = {
      x:s*.102, pitch,
      y:.012 + depth*depth*.65 + curl - toe.z*sin + toe.y*(cos-1),
      z:depth - toe.z*(1-cos) + toe.y*sin
    };
    P['knee'+sd] = [s*.08,0,1];
  }
  // 두 주기마다 오른쪽 팔을 회수하면서 입을 수면 위로 잠깐 내밉니다.
  const q = cycle(st.phase*.5)*2;
  const breath = smooth(.036,.17,q)*(1-smooth(.25,.405,q))*st.effort;
  const yaw = -100*breath*DEG;
  P.lookDir = [Math.sin(yaw), .3+.14*breath, Math.cos(yaw)];
  P.headRoll = -6*breath;
  return P;
}

export function stride(speed) {
  const v = Math.max(.1, speed);
  const effort = smooth(1.1,6.2,v);
  const freq = .9 + .18*Math.min(v,3) + .086*Math.max(0,v-3);
  const distance = v/freq;
  const span = Math.min(.56+.20*effort, .49*distance);
  return { freq, effort, distance, span, duty:span/distance };
}

function runningFoot(p, s, step) {
  const { span, duty, distance, effort } = step;
  const front = .36*span, back = front-span;
  const strike = -11 + 9*effort;
  const push = 32 + 17*effort;
  const foot = { x:s*(.072-.018*effort), yaw:s*3, lift:0 };
  if (p < duty) {
    // 접지 중에 발볼은 지면의 같은 자리에 남고 뒤꿈치만 올라옵니다.
    foot.z = front-distance*p;
    foot.pitch = strike*(1-smooth(0,.25,p/duty)) + push*smooth(.47,1,p/duty);
  } else {
    const u = (p-duty)/(1-duty);
    // 발이 땅에서 떨어지고 돌아오기 직전에도 땅에 대해 수평 속도는 0입니다.
    const velocity = -distance*(1-duty);
    const last = back-.174*span, first = front+.139*span;
    foot.z = u < .14 ? hermite(back,last,velocity*.14,0,u/.14)
      : u < .875 ? hermite(last,first,0,0,(u-.14)/.735)
      : hermite(first,front,0,velocity*.125,(u-.875)/.125);
    const recovery = .12 + .231*effort;
    const knee = smooth(.55,.83,u)*(1-smooth(.83,1,u));
    foot.lift = recovery * (u < .31 ? Math.sin(Math.PI*.5*u/.31) : Math.cos(Math.PI*.5*(u-.31)/.69))
      + knee*.066*effort;
    foot.pitch = push + (73-push)*smooth(0,.34,u) - (73-strike)*smooth(.34,.91,u);
  }
  return foot;
}

export function runPose(P, rig, st) {
  const { runPhase: phase, step } = st;
  const { effort, duty } = step;
  // 골반은 디딤 가운데에서 낮고 두 발이 모두 뜨는 순간 가장 높습니다.
  const pulse = Math.cos(TAU*2*(phase-.42*duty));
  const twist = Math.cos(TAU*(phase+.14));
  P.hy = -.045 - (.014+.029*effort)*pulse;
  P.hz = -.008;
  P.hx = .013*Math.cos(TAU*(phase-.1));
  P.hip = -(6+5*effort)*twist;
  P.sh = -1.88*P.hip;
  P.pside = 2.7*Math.sin(TAU*phase);
  P.tilt = 9 + 7*effort + .9*pulse;
  P.ptilt = 8;
  P.arms = {};
  P.feet = {};
  P.hands = { L:'fist', R:'fist' };
  for (const [sd,s,off] of sides) {
    P.feet[sd] = runningFoot(cycle(phase+off),s,step);
    P['knee'+sd] = [s*.045,.05,1];
    // 팔꿈치가 뒤로 갈 때 열리고 앞으로 갈 때 접힙니다. 손목은 아래팔과 같은 방향입니다.
    const swing = s*twist;
    const upper = (-10-(24+17*effort)*swing)*DEG;
    const fore = upper + (89-13*swing)*DEG;
    const mid = (upper+fore)*.5;
    const w = rig.L_UP/(rig.L_UP+rig.L_FORE);
    const y = -w*Math.cos(upper) - (1-w)*Math.cos(fore);
    const z = w*Math.sin(upper) + (1-w)*Math.sin(fore);
    P.arms[sd] = {
      space:'root', wrist:[s*(.04+.12*swing),y,z],
      fingers:[-.08*s,-Math.cos(fore),Math.sin(fore)],
      dorsal:[s,.1,0], pole:[s*.15,-Math.sin(mid),-Math.cos(mid)]
    };
  }
  P.lookDir = [0,.02,1];
  return P;
}

// 호숫가와 트랙의 갈아타는 구간에서 미리 지난 거리를 천천히 상쇄합니다.
// 초 단위로 빼면 출발이 느린 사람이 잠시 뒤로 움직이게 됩니다.
export function transitionLead(distance, lead) {
  return lead * (1-smooth(0, lead*6, distance));
}
