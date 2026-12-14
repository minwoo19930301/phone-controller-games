// 무늬는 물고기의 실제 체축을 따라 그린다. 첫 옆면은 1000 × 250,
// 위쪽은 등, y=125는 옆줄, y=250은 배. 반대쪽은 등과 배 이음새에서 이어진다.
// scale은 비늘 한 칸의 길이. 매끈한 피부에는 각질 비늘 무늬를 덮지 않는다.
function skin(colors, scale, eyeU, eyeV, gillU, lipU) {
  const [back, shoulder, side, belly, fin, eye] = colors.split(' ').map(c => '#' + c);
  return {back, shoulder, side, belly, fin, eye, scale, eyeU, eyeV, gillU, lipU};
}

export const LOOK = {
  lmb: skin('1c3125 52672e b2b957 f6f1d6 808646 eaaa35', 14, .102, .19, .226, .143),
  smb: skin('362c24 88602b cca65c f7e6c5 a56b34 fb5b28', 13, .095, .19, .217, .107),
  blg: skin('0e3031 27635a 90a864 f68a24 2b595c 964b22', 17, .113, .176, .232, .062),
  crp: skin('271e15 745130 dba543 fbe0a9 b66b36 fba12c', 24, .098, .2, .208, .057),
  brm: skin('873347 de5e60 f89584 fff0df e05059 f3b43e', 17, .113, .178, .223, .079),
  lch: skin('35271d 836644 d2ae71 f1dbb1 ae8047 c78b36', 0, .058, .16, .133, .047),
  koi: skin('aac9cb f5f4ea fff5de fff7ea e75326 f6c447', 22, .098, .2, .208, .057),
  trt: skin('12302a 477753 9ec8bb f4f5ee c77060 f3c857', 9, .082, .19, .189, .099),
  cat: skin('152628 295056 5e8383 e0e1c7 446362 f0bd6b', 0, .066, .155, .179, .09),
  stg: skin('131d2a 384857 667785 e2dbc6 465865 d5af69', 0, .148, .194, .228, .087),
  pik: skin('182e22 395633 78923e f0e7b7 daa42c e5c644', 12, .146, .178, .237, .148),
  man: skin('2e2115 8e5728 dba34a f2d9a1 d77836 ffd344', 13, .115, .17, .255, .127),
  snk: skin('131d1c 3e4734 a29a62 e1d4ab 595e38 db803d', 18, .077, .152, .19, .11),
  eel: skin('132121 1e403c 567153 e2d497 526648 c9893d', 0, .056, .2, .117, .082),
  cru: skin('362e26 857661 ccc8a7 f2eedb 827a64 f6c753', 26, .096, .19, .209, .055),
  ayu: skin('0b3742 286869 accbb8 f6f7e8 e9bc35 f3ce59', 10, .069, .195, .163, .066),
  len: skin('2c2d27 745f43 bbae79 ffe9be e06538 fbc84c', 10, .084, .19, .193, .101),
  ytl: skin('092944 135678 7eb1bd f8fcf7 f9c812 fbe866', 9, .098, .19, .21, .088),
  tun: skin('051638 0b3771 7daccc f0f8fa 244677 c3dbf2', 8, .095, .2, .203, .103),
  mah: skin('00298a 01a7a8 a2da22 fae445 0878a4 ffe45c', 9, .103, .217, .19, .108),
  ang: skin('173549 79acbb c2e6e3 fff4cf 327696 ee4929', 21, .114, .196, .226, .061),
  aro: skin('511625 a63c21 f9bc3a f8e290 f04218 ffc51c', 40, .091, .188, .215, .124),
  sai: skin('041333 0a356d 467baa e4f3fb 164793 fbd468', 0, .087, .196, .17, .098),
  lio: skin('803623 b54223 c85f34 fbd8ad b94227 ffb827', 11, .119, .159, .23, .099)
};

const tau = Math.PI * 2;
const {sin, cos, abs, PI} = Math;

function brush(id, w, h, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  g.scale(w / width, h / height);
  g.lineCap = g.lineJoin = 'round';
  let state = id.charCodeAt(0) * 65536 + id.charCodeAt(1) * 256 + id.charCodeAt(2);
  function rand() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  function wash(y0, y1, stops) {
    const c = g.createLinearGradient(0, y0, 0, y1);
    for (const [y, color] of stops) c.addColorStop(y, color);
    g.fillStyle = c;
    g.fillRect(0, y0, width, y1 - y0);
  }
  function oval(x, y, rx, ry, color, angle=0) {
    g.fillStyle = color;
    g.beginPath();
    g.ellipse(x, y, rx, ry, angle, 0, tau);
    g.fill();
  }
  function glow(x, y, rx, ry, color) {
    g.save();
    g.translate(x, y);
    g.scale(rx, ry);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    gr.addColorStop(0, color);
    gr.addColorStop(1, color.slice(0,7) + '00');
    g.fillStyle = gr;
    g.fillRect(-1,-1,2,2);
    g.restore();
  }
  function stroke(path, color, weight) {
    g.strokeStyle = color;
    g.lineWidth = weight;
    g.stroke(path);
  }
  return {canvas, g, rand, wash, oval, glow, stroke};
}

// 둥근 반점·얼룩을 일정한 원 대신 매끈하고 불규칙한 경계로 그린다.
function patch({g,rand}, x, y, rx, ry, color, skew=0) {
  g.fillStyle = color;
  g.beginPath();
  const a = rand()*tau, b = rand()*tau, c = rand()*tau;
  for (let i=0; i<40; i++) {
    const t = tau*i/40;
    const r = 1+.18*cos(3*t+a)+.09*cos(5*t+b)+.07*cos(9*t+c);
    const h = r*sin(t);
    g.lineTo(x+rx*r*cos(t)+h*skew, y+ry*h);
  }
  g.closePath();
  g.fill();
}

function markings(id, L, tools) {
  const {g,rand,oval,glow,wash,stroke} = tools;
  const blot = (...args) => patch(tools,...args);
  function scatter(count, low, high, size, color, rim, begin=165, end=900) {
    for (let i=0; i<count; i++) {
      const x = begin+rand()*(end-begin), y = low+rand()*(high-low);
      const r = size*(.35+.72*rand()), h = r*(.8+.5*rand());
      if (rim) oval(x,y,r+1.6,h+1.6,rim);
      oval(x,y,r,h,color);
    }
  }
  // Each fish gets a broken band of pigmentation across the dorsal saddle.
  if (!['ang','lio','koi','aro'].includes(id)) {
    for (let i=0; i<125; i++)
      oval(40+rand()*900,rand()*98,3+rand()*22,3+rand()*10,rand()>.4?'#000c1b10':'#cffde40e',rand()-.5);
  }
  switch (id) {
    case 'lmb':
      glow(486,124,456,36,'#2d4318b8');
      for (let i=0; i<32; i++) {
        const x = 198+22*i;
        blot(x,123+5*sin(i*.6),13+rand()*10,8+rand()*14,'#112718bc');
        blot(x,92+rand()*44,4+rand()*8,4+rand()*8,'#1937169c');
      }
      scatter(96,35,107,6,'#14291956');
      stroke(new Path2D('M74 93 Q134 113 219 126'),'#18332b9d',12);
      break;
    case 'smb':
      for (let i=0; i<12; i++) {
        const x = 245+52*i;
        blot(x,54,15+rand()*12,70+rand()*39,'#27190574',12);
        glow(x+9,78,37,116,'#452e23ad');
      }
      scatter(140,37,152,5,'#27221850');
      for (let i=0; i<3; i++) {
        const ray = new Path2D();
        ray.moveTo(92,93);
        ray.quadraticCurveTo(170,108+26*i,214-18*i,110+37*i);
        stroke(ray,'#41201096',10-i*2);
      }
      break;
    case 'blg':
      glow(340,216,340,120,'#ff7611ff');
      glow(167,146,110,97,'#008beb');
      glow(148,171,78,38,'#4cfff3ac');
      for (let i=0; i<7; i++) {
        const x = 275+i*82;
        glow(x,76,58,119,'#072030cf');
        blot(x,68,14+rand()*7,55+rand()*42,'#13363883',-10);
      }
      oval(232,101,27,20,'#4cebd194',-.3);
      oval(231,102,24,18,'#091420',-.3);
      break;
    case 'crp':
      glow(472,149,456,82,'#fdbc4c75');
      glow(159,122,96,54,'#fed681a0');
      scatter(54,9,129,4,'#23160040');
      break;
    case 'brm':
      glow(152,139,110,77,'#f74656cd');
      glow(96,58,84,27,'#17d6ed');
      scatter(80,12,118,4,'#66e7ff','#30377384',204,835);
      scatter(33,38,105,2,'#cffbff',null,81,205);
      break;
    case 'lch':
      for (let i=0; i<22; i++) {
        const x = 14+44*i;
        blot(x,114+7*sin(i),24,13+rand()*16,'#331909bd');
        blot(x+5,44,18,30,'#39261892');
      }
      scatter(185,35,170,6,'#1b0e0697',null,12,940);
      break;
    case 'koi':
      for (const [x,y,rx,ry] of [[92,16,78,121],[275,0,77,145],[385,83,93,82],[531,4,67,121],[630,66,100,57],[750,0,41,106]]) {
        blot(x,y,rx,ry,'#ff6b22');
        blot(x,y,rx*.97,ry*.88,'#da2810c8',13);
      }
      for (const [x,y,rx,ry] of [[152,110,32,36],[278,44,51,66],[454,110,34,29],[565,0,39,91],[706,89,38,60],[789,4,21,42]]) {
        blot(x,y,rx,ry,'#1e2530',12);
        blot(x,y,rx*.74,ry*.8,'#070b15a8');
      }
      break;
    case 'trt':
      wash(55,190,[[0,'#d5547800'],[.29,'#dc56ac80'],[.49,'#dd376cca'],[.68,'#ff9eacb5'],[1,'#ef92b400']]);
      glow(157,131,57,86,'#d91f63e8');
      glow(524,170,404,39,'#5ae6fa9d');
      scatter(222,0,112,4,'#142125d5',null,36,900);
      scatter(63,128,181,3.5,'#412135ce');
      break;
    case 'cat':
      for (let i=0; i<67; i++)
        blot(54+860*rand(),145*rand(),8+rand()*36,9+rand()*16,rand()>.42?'#15253340':'#cfc87832',12);
      scatter(138,42,168,3,'#dda96e73',null,0);
      glow(220,181,196,37,'#cec28c8c');
      break;
    case 'stg':
      for (const y of [0,107.5,187.5]) {
        const count = y===0 ? 12 : 24;
        for (let i=0; i<count; i++) {
          const x = 246+i/count*(y===0 ? 390 : 540), t = 1-.55*i/count;
          g.save();
          g.translate(x,y);
          g.scale(t,t);
          g.fillStyle = '#172631ba';
          g.fill(new Path2D('M-17 3 L-7 -13 L18 4 L-4 16 Z'));
          g.fillStyle = '#b1b697';
          g.fill(new Path2D('M-15 1 L-8 -13 L16 1 Z'));
          g.fillStyle = '#777560';
          g.fill(new Path2D('M-15 1 L-8 12 L16 1 Z'));
          stroke(new Path2D('M-11 1 L13 1'),'#edeac6',2);
          g.restore();
        }
      }
      break;
    case 'pik':
      for (let j=0; j<4; j++) for (let i=0; i<12; i++) {
        const x = 230+54*i+rand()*28;
        blot(x,31+j*36+rand()*24,12+rand()*8,4+rand()*5,'#f9e380b5',-7);
      }
      stroke(new Path2D('M141 84 L203 159'),'#13201096',13);
      break;
    case 'man':
      for (let i=0; i<8; i++) {
        const x = 235+77*i;
        blot(x,39,25,77+rand()*37,'#372013d5',18);
        blot(x-25,134+rand()*26,16+rand()*16,10+rand()*13,'#201510dc',-10);
      }
      scatter(92,28,190,6,'#27170aca','#ffe89059');
      stroke(new Path2D('M6 128 L108 86 L231 59'),'#241408d4',15);
      break;
    case 'snk':
      for (let i=0; i<14; i++) {
        const x = 211+52*i;
        blot(x,112+sin(i*2)*18,30,37+rand()*18,'#222719db',24);
        blot(x,155+rand()*26,13,14,'#2a2417b2');
      }
      scatter(95,77,188,6,'#272213af');
      stroke(new Path2D('M7 103 Q87 52 198 117'),'#1e190ace',13);
      break;
    case 'eel':
      wash(77,218,[[0,'#66eed600'],[.33,'#afe48836'],[.72,'#dbb04980'],[1,'#eeea9a00']]);
      scatter(132,62,161,2,'#ffe3af45',null,90,940);
      break;
    case 'cru':
      glow(320,127,298,81,'#feebcd99');
      glow(672,141,432,49,'#bcfcff96');
      glow(157,120,77,90,'#f7c583a8');
      break;
    case 'ayu':
      wash(48,187,[[0,'#35a2ac00'],[.51,'#3bb7d182'],[.73,'#fbfadc99'],[1,'#fff5dd00']]);
      glow(202,103,62,38,'#ffe02a');
      oval(201,106,32,11,'#ffdc1a',-.36);
      oval(303,110,18,6,'#f9d825b2',-.35);
      break;
    case 'len':
      for (let i=0; i<10; i++) glow(232+61*i,106,40,66,'#482b25a1');
      glow(385,146,373,44,'#ff805778');
      scatter(162,6,123,4.7,'#322017da','#e7ce9967');
      scatter(42,72,156,4,'#c43a16','#fce3c4d8');
      break;
    case 'ytl': {
      const path = new Path2D('M0 111 C146 90 330 115 525 115 Q737 115 913 123');
      stroke(path,'#f8f02361',34);
      stroke(path,'#ffdb13',17);
      stroke(path,'#fff89bbd',5);
      glow(383,149,309,29,'#bcffffdc');
      break;
    }
    case 'tun':
      glow(475,94,441,17,'#288cf8c1');
      glow(330,156,424,54,'#b2ebffbe');
      for (let i=0; i<21; i++) {
        const x = 273+26*i;
        oval(x,158,2+rand()*3,12+rand()*12,'#325e9289',-.22);
        oval(x+4,190,2.5,4+rand()*5,'#21467472');
      }
      break;
    case 'mah':
      wash(7,220,[[0,'#0069ff5c'],[.41,'#19ef934d'],[.74,'#ddff088c'],[1,'#ffcf11b2']]);
      scatter(92,5,178,6.4,'#06438ae6','#46fff5ac',50,885);
      scatter(53,71,188,3,'#074f98',null,36);
      glow(127,159,67,65,'#fff416b8');
      break;
    case 'ang':
      glow(179,26,249,88,'#ffa817');
      glow(158,57,180,54,'#ff7e16b5');
      for (const [x,w] of [[90,46],[310,71],[553,97],[777,55]]) {
        const a = new Path2D();
        a.moveTo(x,-9);
        a.bezierCurveTo(x+w*.8,47,x+w*1.25,162,x+w*.42,260);
        a.lineTo(x-6,260);
        a.bezierCurveTo(x+w*.26,156,x-w*.21,39,x-w*.5,-9);
        a.closePath();
        stroke(a,'#fef1bd',10);
        g.fillStyle = '#101726';
        g.fill(a);
      }
      scatter(42,13,120,3.2,'#cffeffb3');
      break;
    case 'aro':
      glow(159,110,81,112,'#ff6213ec');
      glow(142,117,61,95,'#fce958d6');
      glow(510,96,364,53,'#fc522bba');
      break;
    case 'sai':
      for (let i=0; i<18; i++) {
        const x = 212+36*i;
        glow(x,86,16,96,'#0791fab9');
        for (let j=0; j<7; j++) oval(x+2*j,24+18*j,3,6,'#77dffff0',-.16);
      }
      break;
    case 'lio':
      for (let i=0; i<11; i++) {
        const x = 36+85*i;
        const a = new Path2D();
        a.moveTo(x,-12);
        a.bezierCurveTo(x-4,101,x+95,118,x+37,266);
        stroke(a,'#6e2115ce',i%3===0 ? 53:40);
        stroke(a,'#fff5d8',i%3===0 ? 34:21);
        stroke(a,'#e59360cd',i%3===0 ? 17:6);
        stroke(a,'#fff7e9',4);
      }
      scatter(85,37,174,2.5,'#fff2d1cc');
      break;
  }
}

// 턱과 아가미 덮개의 경계. 입체 모델과 피부의 경계가 같은 곡선을 따라간다.
export function lipV(t) {
  return .25+.05*t+.008*sin(PI*t);
}

export function gillU(L,t) {
  return L.gillU*(1-.22*(2*t-1)**2+.024*sin(tau*t));
}

function cheek(L, {g, glow, oval, stroke}) {
  const x = L.eyeU*1000, y = L.eyeV*500, cap = L.gillU*1000;
  glow(x,y,51,58,'#0a0a18cb');
  glow(cap*.74,137,cap*.34,57,'#ffd6965e');
  glow(cap*.76,152,cap*.23,41,'#81e9ff4e');
  const edge = new Path2D(), lip = new Path2D();
  for (let n=0; n<=32; n++) {
    const t = n/32;
    edge.lineTo(1000*gillU(L,t),42.5+t*165);
    lip.lineTo(1000*L.lipU*t,500*lipV(t));
  }
  stroke(edge,'#0a152830',18);
  stroke(edge,'#060e1682',6);
  stroke(lip,'#471d1892',6);
  stroke(lip,'#1e1010cd',2);
  g.save();
  g.translate(-5,1);
  stroke(edge,'#fffddec5',2.7);
  g.translate(-6,-3);
  stroke(edge,'#c0effc64',1.7);
  g.restore();
  const vent = new Path2D();
  vent.moveTo(x+6,y+24);
  vent.quadraticCurveTo(cap*.88,143,cap*.83,69);
  stroke(vent,'#15251b54',3);
  oval(x*.44,y+1,4.8,3.4,'#0c1516a4',-.4);
  oval(x*.44+1,y+4,3.2,1.3,'#fff3c797',-.4);
}

// 두 겹의 호가 번갈아 겹친다. 수천 개의 비늘은 밝기별로 모아서 한 번씩만 그린다.
function scales(L, {g, rand, stroke}, width) {
  if (!L.scale) return;
  const dx = Math.max(L.scale, width < 700 ? 13:9);
  const dy = dx*.71;
  const paths = Array.from({length:5},()=>new Path2D());
  const glitter = new Path2D();
  for (let row=0; row*dy<222; row++) {
    const y = row*dy;
    const start = gillU(L,Math.min(1,Math.max(0,(y-42.5)/165)))*1000;
    const offset = (row%2)*dx*.5 + 5*sin(y*.036);
    const first = Math.ceil((start-offset)/dx)*dx + offset;
    for (let x=first; x<959; x+=dx) {
      const yy = y+sin(x*.009)*4+cos(x*.019)*1.2;
      const p = paths[Math.floor(rand()*paths.length)];
      const h = dy*.92;
      p.moveTo(x,yy-h);
      p.bezierCurveTo(x+dx*1.09,yy-h*.55,x+dx*1.09,yy+h*.55,x,yy+h);
      if (rand()<.16 && y>40 && y<189) {
        glitter.moveTo(x+dx*.37,yy-h*.6);
        glitter.lineTo(x+dx*.69,yy-h*.22);
      }
    }
  }
  const contrast = Math.min(1, L.scale/28);
  for (const [i,path] of paths.entries()) {
    g.globalAlpha = .53+contrast*.47;
    g.fillStyle = ['#fcf0af22','#09203c16','#94ffff26','#ffe6e123','#32180312'][i];
    g.fill(path);
    stroke(path,'#28132070',dx*.105);
    g.save();
    g.translate(-dx*.116,dx*.046);
    stroke(path, ['#ffe6a792','#d3fff872','#ffcc538a','#f3ffff5e','#fff29c63'][i],dx*.09);
    g.restore();
  }
  g.globalAlpha = 1;
  stroke(glitter,'#fffcdcab',Math.max(1.7,dx*.12));
}

export function paintSkin(id,W=1024,H=512) {
  const L = LOOK[id];
  const tools = brush(id,W,H,1000,500);
  const {g,canvas,wash,stroke,rand,oval} = tools;
  wash(0,250,[[0,L.back],[.11,L.back],[.32,L.shoulder],[.54,L.side],[.88,L.belly],[1,L.belly]]);
  markings(id,L,tools);
  scales(L,tools,W);
  if (!['ang','lio','koi','stg'].includes(id)) {
    const path = new Path2D();
    const first = L.gillU*1000;
    const line = x => 122-19*sin(PI*Math.min(1,(x-first)/540));
    for (let x=first; x<973; x+=5) path.lineTo(x,line(x));
    stroke(path,'#15222a45',2.4);
    for (let x=first; x<951; x+=9+4*rand()) oval(x,line(x)+1.6,2.3,1.1,'#f5ffe48d');
  }
  wash(15,225,[[0,'#cceeff00'],[.28,'#befaff23'],[.45,'#ffa66b09'],[.62,'#d1ffff21'],[1,'#aacef200']]);
  cheek(L,tools);
  g.setTransform(1,0,0,-1,0,H);
  g.drawImage(canvas,0,0,W,H/2,0,0,W,H/2);
  return canvas;
}

// 지느러미의 주 기조는 모델의 굴곡과 같은 간격을 두고 막 끝에서 둘로 갈라진다.
export function paintFin(id,W=256,H=128) {
  const L = LOOK[id];
  const {canvas,g,wash,rand,oval,stroke} = brush(id,W,H,256,128);
  const edge = ({
    koi:'#fff1df', crp:'#ec6b34', lio:'#fef5da', brm:'#aa1a25', ang:'#02172f',
    aro:'#951116', mah:'#fedf14', ytl:'#ffe860', tun:'#e2c756', len:'#fff1bf',
    trt:'#f6ecda', man:'#ffb833', blg:'#f99e39', sai:'#03114d', ayu:'#513625'
  })[id] || L.back;
  wash(0,128,[[0,L.fin+'eb'],[.37,L.fin+'c0'],[.78,L.fin+'92'],[.94,edge+'c9'],[1,edge+'7b']]);
  if (id==='lio'||id==='ang'||id==='snk') {
    for (let i=0; i<4; i++) {
      const arc = new Path2D();
      arc.moveTo(0,i*29);
      arc.quadraticCurveTo(128,42+i*29,256,i*29);
      stroke(arc,id==='lio'?'#762614d7':'#06153295',17);
      stroke(arc,id==='lio'?'#ffe5bcc2':'#a3f7ef91',4);
    }
  }
  if (['trt','len','man','pik','sai','lio','brm','lch','mah','snk'].includes(id)) {
    for (let i=0; i<56; i++) {
      const x = rand()*256, y = 16+rand()*101, r = rand()*2.2+1.25;
      if (id==='sai'||id==='mah') oval(x,y,r+1.3,r+1.5,'#44ecffdc');
      oval(x,y,r,r*1.27,id==='brm'?'#79deffb7':'#05182bc2');
    }
  }
  if (id==='koi') patch({g,rand},127,75,91,48,'#fff6edd8');
  if (id==='blg') oval(204,72,28,26,'#041426e0');
  for (let i=0; i<=12; i++) {
    const x = 256*i/12;
    const ray = new Path2D();
    ray.moveTo(x,0);
    ray.lineTo(x,128);
    stroke(ray,'#191e2a76',3.7);
    g.save();
    g.translate(-1.7,0);
    stroke(ray,'#fff0bf98',1.8);
    g.restore();
    for (const side of [-1,1]) {
      const fork = new Path2D();
      fork.moveTo(x,53+rand()*28);
      fork.quadraticCurveTo(x+side*4,93,x+side*7,127);
      stroke(fork,'#230c1056',1.5);
    }
  }
  return canvas;
}
