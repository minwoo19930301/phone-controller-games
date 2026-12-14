// Original Seoul street traffic. +Y up, -Z forward, metres.
// Blue trunk bus and route number based on Seoul's published square access guide:
// https://gwanghwamun.seoul.go.kr/ghm/contents/16.do?mid=1009
// https://news.seoul.go.kr/traffic/archives/1706
// Vehicle shapes, graphics and plate numbers are illustrative. No fetched images.
import * as T from 'three';
import {mobile} from './quality.mjs';

const tau = Math.PI * 2;
const mix = (a, b, t) => a + (b - a) * t;
const white = 0xffffff;
const steel = 0xb2b8c0;
const dark = 0x14191e;
const rubber = 0x202225;
const lens = 0x81131c;
const red = 0xff2631;
const lamp = 0xfff8e5;
const amber = 0xff9c36;

// One atlas contains front and rear signs, plates, door badges and destination
// LED boards. White edges are left unpainted only where a badge needs alpha.
function graphics() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = mobile ? 512 : 1024;
  const c = canvas.getContext('2d');
  if (mobile) c.scale(.5, .5);
  const rects = {};
  const fill = (color, ...rect) => { c.fillStyle = color; c.fillRect(...rect); };
  function text(label, x, y, height, color, width) {
    c.fillStyle = color;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '900 ' + height + 'px "Pretendard Variable", "Apple SD Gothic Neo", Arial, sans-serif';
    c.fillText(label, x, y, width);
  }
  function label(name, x, y, w, h, bg) {
    // A two-pixel bleed avoids bright borders under texture minification.
    if (bg) fill(bg, x - 2, y - 2, w + 4, h + 4);
    rects[name] = [x / 1024, 1 - (y + h) / 1024, (x + w) / 1024, 1 - y / 1024];
  }
  label('front', 4, 4, 1016, 156, '#0a100d');
  text('401', 154, 88, 146, '#ffc549', 270);
  text('광화문', 483, 89, 109, '#9bff57', 309);
  text('▶', 672, 85, 68, '#ff6044', 72);
  text('서울역', 863, 89, 109, '#ffcf64', 292);
  for (let i = 0; i < 1024; i += 5) fill('#0006', i, 0, 1, 160);
  for (let i = 0; i < 160; i += 5) fill('#0005', 0, i, 1024, 1);
  label('side', 4, 168, 1016, 142, '#e5ebee');
  fill('#103176', 4, 168, 249, 142);
  text('401', 129, 244, 122, '#ffffff', 235);
  text('장지동    양재역    광화문    서울역', 638, 215, 55, '#1f334d', 724);
  fill('#265ba1', 336, 261, 601, 6);
  for (const x of [336, 536, 736, 937]) {
    c.beginPath(); c.arc(x, 264, 12, 0, tau); c.fillStyle = '#265ba1'; c.fill();
  }
  label('rear', 4, 320, 424, 173, '#0a1013');
  text('401', 216, 413, 164, '#ffb942', 355);
  label('taxi', 436, 320, 461, 173, '#fbfff4');
  text('TAXI', 666, 411, 148, '#177464', 424);
  ['vendor', 'bus', 'sedan'].forEach((name, i) => {
    const y = 502 + i * 116;
    label(name, 4, y, 516, 106, i === 2 ? '#eff2ec' : '#efb730');
    text(['서울 0804', '서울 0401', '서울 1213'][i], 264, y + 58, 80, '#151718', 456);
  });
  label('logo', 527, 502, 490, 164);
  text('SEOUL', 772, 567, 116, '#fff', 461);
  text('서울특별시 간선버스', 774, 642, 38, '#fff', 450);
  label('door', 527, 676, 490, 154);
  text('서울 TAXI', 770, 745, 94, '#fff', 459);
  label('number', 5, 856, 513, 162);
  text('401', 261, 946, 180, '#fff', 403);
  label('entry', 527, 844, 237, 143, '#127c55');
  text('승차', 646, 924, 81, '#fff', 210);
  label('exit', 777, 844, 241, 143, '#c4412f');
  text('하차', 896, 924, 81, '#fff', 210);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return { texture, rects };
}

const std = (metalness, roughness, color = white) => new T.MeshStandardMaterial({
  metalness, roughness, color, vertexColors: true, side: T.DoubleSide
});

// A layer is a single draw. Non-indexed triangles allow face colors, moulded
// normals, and UVs for lettering to coexist without per-panel mesh objects.
function layer(name, material) {
  const position = [], normal = [], color = [], uv = [];
  function quad(rgb, a, b, c, d, tex = null, normals = null) {
    const points = [a, b, c, d], tint = new T.Color(rgb);
    const n = new T.Vector3().crossVectors(
      new T.Vector3().subVectors(new T.Vector3(...b), new T.Vector3(...a)),
      new T.Vector3().subVectors(new T.Vector3(...d), new T.Vector3(...a))
    ).normalize();
    if (n.lengthSq()<1e-8) n.crossVectors(
      new T.Vector3().subVectors(new T.Vector3(...c), new T.Vector3(...b)),
      new T.Vector3().subVectors(new T.Vector3(...d), new T.Vector3(...b))
    ).normalize();
    const uvs = tex && [[tex[0],tex[1]], [tex[2],tex[1]], [tex[2],tex[3]], [tex[0],tex[3]]];
    for (const j of [0,1,2,0,2,3]) {
      position.push(...points[j]);
      const norm = normals ? normals[j] : n;
      const sign = norm.dot(n) < 0 ? -1 : 1;
      normal.push(sign * norm.x, sign * norm.y, sign * norm.z);
      color.push(tint.r, tint.g, tint.b);
      if (uvs) uv.push(...uvs[j]);
    }
  }
  function box(rgb, x, y, z, w, h, l) {
    const v = [];
    for (const i of [-1,1]) for (const j of [-1,1]) for (const k of [-1,1]) {
      v.push([x+i*w/2, y+j*h/2, z+k*l/2]);
    }
    for (const [a,b,c,d] of [[1,5,7,3],[4,0,2,6],[0,1,3,2],[5,4,6,7],[2,3,7,6],[0,4,5,1]]) {
      quad(rgb, v[a], v[b], v[c], v[d]);
    }
  }
  function attach(group) {
    const g = new T.BufferGeometry();
    const attribute = (name, array, size) => g.setAttribute(name, new T.Float32BufferAttribute(array,size));
    attribute('position',position,3); attribute('normal',normal,3); attribute('color',color,3);
    if (uv.length) attribute('uv',uv,2);
    const mesh = new T.Mesh(g,material);
    mesh.castShadow = name === 'Body' || name === 'Windows';
    mesh.receiveShadow = name !== 'Lamps';
    mesh.name = name;
    group.add(mesh);
  }
  return { quad, box, attach };
}

function model(name, paint, atlas) {
  const group = new T.Group();
  group.name = name;
  const body = layer('Body', std(.4,.25,paint));
  const glass = layer('Windows',std(.52,.14));
  const trim = layer('Trim',std(.025,.63));
  const metal = layer('Brightwork',std(.75,.25));
  const lights = layer('Lamps',new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,toneMapped:false}));
  const signs = layer('Signs',new T.MeshBasicMaterial({map:atlas.texture,alphaTest:.38,vertexColors:true,side:T.DoubleSide}));
  function end(layer, rgb, x,y,z,w,h,orientation=1, label = null) {
    const a=orientation*w/2, b=h/2;
    layer.quad(rgb,[x-a,y-b,z],[x+a,y-b,z],[x+a,y+b,z],[x-a,y+b,z], label && atlas.rects[label]);
  }
  function side(layer, rgb, x,y,z,w,h, label = null) {
    const a=-Math.sign(x)*w/2, b=h/2;
    layer.quad(rgb,[x,y-b,z-a],[x,y-b,z+a],[x,y+b,z+a],[x,y+b,z-a], label && atlas.rects[label]);
  }
  function tyre(s, x, z, r, width, n) {
    const p = (a,b,t) => [s*(x+a*width),r+r*b*Math.sin(t),z+r*b*Math.cos(t)];
    const shape = [[-.5,.65],[-.5,.91],[-.3,1],[.29,1],[.5,.915],[.5,.695]];
    for(let i=0; i<n; ++i) {
      const a=i*tau/n,b=(i+1)*tau/n;
      for (let j=1;j<shape.length;++j) {
        const u=shape[j-1],v=shape[j];
        trim.quad(rubber,p(...u,a),p(...v,a),p(...v,b),p(...u,b));
      }
      metal.quad(steel,p(.5,.695,a),p(.5,.695,b),p(.54,.603,b),p(.54,.603,a));
      trim.quad(dark,p(.47,.625,a),p(.47,.625,b),p(.47,.06,b),p(.47,.06,a));
      const h = i%2===0?.52:.48;
      metal.quad(0xd4d7d8,p(.54,.64,a),p(.54,.64,mix(a,b,.39)),p(h,.18,b),p(h,.18,a));
      metal.quad(steel,p(.54,.22,a),p(.54,.22,b),p(.54,.001,b),p(.54,.001,a));
    }
  }
  function finish() {
    for (const m of [body,glass,trim,metal,lights,signs]) m.attach(group);
    return group;
  }
  return {body,glass,trim,metal,lights,signs,end,side,tyre,finish};
}

function makeBus(atlas) {
  const {body,glass,trim,metal,lights,signs,end,side,tyre,finish} = model('bus',0x1255be,atlas);
  const outline=[[-1.13,-5.48],[1.13,-5.48],[1.244,-5.33],[1.244,5.32],[1.13,5.47],[-1.13,5.47],[-1.244,5.32],[-1.244,-5.33]];
  const levels=[[.264,.983,.992],[.39,1,1],[1.19,1,1],[1.29,1,1],[2.71,.999,.996],[2.93,.985,.987],[3,.96,.982]];
  const at = ([x,z],[y,w,l]) => [x*w,y,z*l];
  for (let k=1;k<levels.length;k++) {
    const a=levels[k-1],b=levels[k];
    for (let i=0;i<8;++i) {
      const f=outline[i],g=outline[(i+1)%8];
      const windowBand=k===4 || k===5;
      (windowBand?trim:body).quad(windowBand?0x101820:k===1?0xbfc3cb:white,at(f,a),at(g,a),at(g,b),at(f,b));
    }
  }
  body.box(white,0,2.982,0,2.37,.036,10.71);
  trim.box(dark,0,.303,0,2.2,.139,10.30);
  // Air conditioning units, access hatches and vent louvers.
  metal.box(0xc2c9d1,0,3.112,.69,1.97,.237,3.92);
  for (const z of [-3.81,-2.15,3.6]) metal.box(0xd3d5d5,0,3.05,z,1.44,.104,1.07);
  for (let i=0;i<14;i++) trim.box(dark,0,3.231,-.76+i*.219,1.32,.01,.078);
  for (const s of [-1,1]) {
    const x=1.248*s;
    for(const z of [-2.914,2.62]) {
      // Well lips are recessed behind the outer tyre sidewall.
      tyre(s,1.129,z,.489,.293,20);
      for(let i=0;i<16;i++){
        const point=(r,a)=>[1.249*s,.487+r*Math.sin(a),z+r*Math.cos(a)];
        const a=i*Math.PI/16,b=(i+1)*Math.PI/16;
        trim.quad(dark,point(.543,a),point(.543,b),point(.472,b),point(.472,a));
      }
      side(trim,dark,x,.364,z,1.069,.247);
    }
    side(trim,0x0a326f,x,1.167,0,10.64,.024);
    side(metal,0xd1dbe0,x,1.238,0,10.64,.056);
    side(body,0x9ca3b6,x,.349,0,10.56,.082);
    for(let i=0;i<9;i++) {
      const z=-4.71+1.171*i;
      side(glass,0x374f61,x,1.847,z,1.116,.98);
      side(glass,0x475f71,x,2.538,z,1.115,.354);
      side(metal,0x384049,x,2.33,z,1.115,.019);
      side(metal,0x535860,x,2.723,z,1.121,.025);
      side(trim,dark,x,.811,z-.563,.016,.77);
      side(metal,0x434856,x+.005*s,1.596,z-.47,.012,.406);
    }
    // Wheelchair-accessible low floor doors on the vehicle's right side.
    if (s>0) for (const z of [-4.55,.18]) {
      side(trim,dark,1.255,1.492,z,1.32,2.441);
      for (const arm of [-1,1]) {
        side(glass,0x324c5f,1.264,1.529,z+.317*arm,.556,2.093);
        side(metal,steel,1.268,1.12,z+.306*arm,.521,.021);
        side(metal,0x73808b,1.268,1.47,z+.628*arm,.025,2.282);
      }
      side(signs,white,1.273,1.65,z,.459,.226,z<0?'entry':'exit');
      side(metal,steel,1.269,.377,z,1.25,.075);
    }
    side(signs,white,1.257*s,1.835,-1.396,1.62,.293,'front');
    side(signs,white,1.254*s,.896,-1.409,1.786,.355,'side');
    side(signs,white,1.258*s,.792,1.318,.931,.489,'number');
    side(signs,white,1.256*s,1.003,4.155,1.412,.389,'logo');
    for(let i=0;i<5;i++)side(trim,dark,1.257*s,.433+i*.055,4.49,1.24,.032);
    for(const z of [-5.236,-3.703,-.86,1.758,3.384,5.172])side(lights,amber,1.26*s,.613,z,.115,.043);
    trim.box(dark,1.302*s,2.591,-5.278,.39,.071,.067);
    trim.box(dark,1.446*s,2.297,-5.277,.163,.549,.153);
    metal.box(steel,1.446*s,2.299,-5.193,.128,.504,.017);
  }
  // Compound windscreen and dark laminated perimeter.
  end(trim,dark,0,1.918,-5.487,2.31,1.988);
  end(metal,0x737984,0,.387,-5.49,2.224,.054);
  end(metal,0x737984,0,.387,5.49,2.235,.054);
  for (const s of [-1,1]) {
    end(glass,0x3c5767,.559*s,1.811,-5.497,1.082,1.498);
    trim.box(dark,.597*s,1.185,-5.518,1.005,.024,.022);
    trim.box(dark,.689*s,1.148,-5.536,.025,.141,.021);
    trim.box(dark,.926*s,.658,-5.493,.363,.277,.041);
    end(metal,steel,.936*s,.649,-5.517,.304,.212);
    end(lights,lamp,.922*s,.661,-5.521,.222,.117);
    end(lights,amber,.95*s,.798,-5.517,.311,.043);
    trim.box(dark,1.027*s,.898,5.479,.246,.947,.017);
    for(let j=0;j<4;j++)end(lights,[red,amber,lamp,red][j],1.027*s,.577+j*.219,5.495,.179,.154);
  }
  end(signs,white,0,2.742,-5.506,2.073,.288,-1,'front');
  end(trim,dark,0,.570,-5.489,1.358,.302);
  end(metal,steel,0,.803,-5.495,1.33,.035);
  end(signs,white,0,.534,-5.502,.516,.111,-1,'bus');
  end(glass,0x334c62,0,2.125,5.473,2.093,1.19);
  end(signs,white,0,2.359,5.485,.989,.386,1,'rear');
  end(signs,white,0,1.823,5.481,1.81,.258,1,'side');
  end(signs,white,0,.547,5.487,.529,.113,1,'bus');
  for(let i=0;i<8;i++)end(trim,0x0d2652,0,.811+i*.046,5.484,1.689,.021);
  for(let i=0;i<5;i++)end(lights,red,(i-2)*.442,2.828,5.458,.099,.061);
  return finish();
}

function makeSaloon(atlas, taxi) {
  const {body,glass,trim,metal,lights,signs,end,side,tyre,finish} =
    model(taxi?'taxi':'sedan',taxi?0xea691c:0xe8edf3,atlas);
  // Longitudinal sections of a short-deck, four-door city saloon.
  // z, half width, belt, canopy, canopy half-width, preceding roof and side finish.
  // 0 = paint, 1 = glass, 2 = dark pillar.
  const sections=[
    [-2.401,.799,.617,.674,.611,0,0],[-2.314,.876,.678,.709,.632,0,0],
    [-2.105,.918,.74,.757,.653,0,0],[-1.691,.942,.793,.796,.658,0,0],
    [-1.224,.942,.816,.838,.687,0,0],[-1.017,.939,.817,.870,.690,0,0],
    [-.884,.934,.826,.941,.680,1,0],[-.485,.927,.839,1.283,.626,1,1],
    [-.299,.921,.846,1.395,.611,1,1],[-.12,.919,.856,1.449,.609,0,1],
    [.105,.916,.863,1.469,.616,0,1],[.189,.919,.865,1.471,.617,0,2],
    [.469,.928,.873,1.443,.628,0,1],[.72,.937,.884,1.381,.643,0,1],
    [.842,.94,.889,1.331,.654,1,1],[1.134,.944,.903,1.173,.667,1,1],
    [1.617,.941,.903,.921,.672,1,0],[2.142,.909,.858,.891,.681,0,0],
    [2.352,.876,.81,.874,.656,0,0],[2.401,.815,.781,.854,.641,0,0]
  ];
  const fenders=[-1.436,1.407];
  const sectionsAt = z=>{
    const k = sections.findIndex(t=>t[0]>=z);
    if (k<=0) return k===0?sections[0]:sections.at(-1);
    const a=sections[k-1],b=sections[k];
    return a.map((v,i)=>mix(v,b[i],(z-a[0])/(b[0]-a[0])));
  };
  const point=(s,[z,w,h,r,t],j)=>{
    const shape=[
      [0,r],[t*.72,r-.012],[t,r-.048],[w*.885,h+.031],[w*.967,h+.016],
      [w,h-.054],[w*.998,h-.138],[w*.975,.354],[w*.934,.184],[w*.921,.144]
    ];
    return [shape[j][0]*s,shape[j][1],z];
  };
  // Averaged strip normals keep the hood and doors smooth at low tessellation.
  function vertexNormal(s,k,j) {
    const a=point(s,sections[k],Math.max(j-1,0));
    const b=point(s,sections[k],Math.min(j+1,9));
    const c=point(s,sections[Math.max(k-1,0)],j);
    const d=point(s,sections[Math.min(k+1,sections.length-1)],j);
    const vector=(a,b)=>new T.Vector3(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
    const tangent=vector(a,b);
    if(j===0)tangent.y=0;
    return tangent.cross(vector(c,d)).normalize();
  }
  for(const s of [-1,1]){
    const normals=sections.map((_,k)=>Array.from({length:10},(_,j)=>vertexNormal(s,k,j)));
    for(let k=1;k<sections.length;k++){
      const a=sections[k-1],b=sections[k];
      for(let j=0;j<9;j++) {
        const surface=j<2?b[5]:j===2?b[6]:j===8?2:0;
        const layer=[body,glass,trim][surface];
        const shade=surface===1?0x263b49:surface===2?dark:j>6?0xc3c7cb:white;
        layer.quad(shade,point(s,a,j),point(s,a,j+1),point(s,b,j+1),point(s,b,j),null,
          [normals[k-1][j],normals[k-1][j+1],normals[k][j+1],normals[k][j]]);
      }
      if(b[6] || b[5]){
        // Raised A and C pillars separate the sloped glass from the doors.
        const risen=(sec,dx,dy) => [s*(sec[4]+dx),sec[3]-.048+dy,sec[0]];
        body.quad(white,risen(a,-.021,.008),risen(a,.019,.008),risen(b,.019,.008),risen(b,-.021,.008));
        body.quad(white,risen(a,.018,.008),risen(a,.034,-.049),risen(b,.034,-.049),risen(b,.018,.008));
        trim.quad(dark,risen(a,.034,-.049),risen(a,.040,-.061),risen(b,.040,-.061),risen(b,.034,-.049));
      }
      if(b[6]){
        const edge=(sec,t,y)=>[s*(sec[1]*.9+t),sec[2]+y,sec[0]];
        metal.quad(0x929ca6,edge(a,0,.03),edge(a,.024,.022),edge(b,.024,.022),edge(b,0,.03));
      }
    }
    for(const k of [0,sections.length-1]) {
      const sec=sections[k];
      for (let j=0;j<9;j++) {
        const a=point(s,sec,j), b=point(s,sec,j+1);
        const rim = point(s,sec,5)[1];
        if(j<5)body.quad(white,a,b,[b[0],rim,b[2]],[a[0],rim,a[2]]);
        else body.quad(white,a,b,[0,b[1],b[2]],[0,a[1],a[2]]);
      }
    }
    const intervals=[-2.4,-1.88,-.975,.908,1.896,2.4];
    // Wheel recesses sit on a separate black surface below the arch moulding.
    for(const z of fenders) {
      tyre(s,.839,z,.343,.238,16);
      const p=(a,r)=>[s*.949,.343+r*Math.sin(a),z+r*Math.cos(a)];
      for(let j=0;j<24;++j){
        const a=j*Math.PI/24,b=(j+1)*Math.PI/24;
        trim.quad(0x090c0f,p(a,.392),p(b,.392),p(b,.259),p(a,.259));
        const ridge=(angle,r,dx)=> {
          const q=p(angle,r);q[0]+=s*dx;return q;
        };
        body.quad(0xe1e6ed,ridge(a,.393,.006),ridge(b,.393,.006),ridge(b,.377,.004),ridge(a,.377,.004));
        body.quad(white,ridge(a,.418,-.016),ridge(b,.418,-.016),ridge(b,.393,.006),ridge(a,.393,.006));
      }
      side(trim,0x090c0e,.948*s,.251,z,.768,.205);
    }
    for (let j=0;j<intervals.length-1;j+=2){
      const f=intervals[j],g=intervals[j+1];
      const a=point(s,sectionsAt(f),8), b=point(s,sectionsAt(g),8);
      metal.quad(steel,[a[0]+s*.008,.198,f],[a[0]+s*.008,.215,f],[b[0]+s*.008,.215,g],[b[0]+s*.008,.198,g]);
    }
    for(const z of [-.927,.14,1.084]) {
      const section=sectionsAt(z);
      for(let j=5;j<(z>1?6:8);++j){
        const a=point(s,section,j),b=point(s,section,j+1);
        trim.quad(0x33383a,[a[0]+s*.002,a[1],z],[b[0]+s*.002,b[1],z],[b[0]+s*.002,b[1],z+.007],[a[0]+s*.002,a[1],z+.007]);
      }
    }
    for(const z of [-.032,.905]) {
      const sec=sectionsAt(z);
      metal.box(steel,(sec[1]+.008)*s,sec[2]-.098,z,.035,.033,.149);
    }
    trim.box(dark,.905*s,.919,-.805,.169,.041,.059);
    const mirror=(u,v)=>[(.995+.09*Math.cos(u)*Math.cos(v))*s,.951+.051*Math.sin(v),-.816+.067*Math.sin(u)*Math.cos(v)];
    for(let k=0;k<4;k++)for(let j=0;j<10;j++){
      const a=tau*j/10,b=tau*(j+1)/10,l=-1.56+.78*k,h=l+.78;
      (k<2?trim:body).quad(k<2?dark:white,mirror(a,l),mirror(b,l),mirror(b,h),mirror(a,h));
    }
    metal.box(steel,.994*s,.951,-.751,.131,.046,.012);
    const arc=(layer,rgb,k,u0,u1,h,t,dy)=>{
      const p=(z,y)=> {
        const f=sectionsAt(z);
        return [s*(f[1]+.008),y,z];
      };
      for(let j=0;j<6;++j){
        const A=j/6,B=(j+1)/6;
        const P=(a,y)=>p(k*mix(u0,u1,a),h+dy*a+y*t*(1-.4*a));
        layer.quad(rgb,P(A,0),P(B,0),P(B,1),P(A,1));
      }
    };
    arc(trim,dark,-1,2.401,2.198,.492,.099,.11);
    arc(lights,lamp,-1,2.401,2.198,.547,.032,.072);
    arc(metal,lens,1,2.401,2.210,.611,.132,.071);
    arc(lights,red,1,2.401,2.210,.693,.033,.035);
    end(trim,dark,.598*s,.542,-2.405,.392,.132);
    end(lights,lamp,.594*s,.567,-2.413,.356,.047);
    end(lights,amber,.762*s,.523,-2.414,.052,.040);
    end(trim,dark,.673*s,.293,-2.414,.134,.144);
    end(lights,lamp,.68*s,.306,-2.422,.085,.025);
    end(trim,dark,.584*s,.669,2.406,.418,.173);
    end(metal,lens,.58*s,.675,2.414,.395,.145);
    end(lights,red,.586*s,.711,2.421,.359,.035);
    end(lights,red,.694*s,.651,2.421,.131,.021);
    end(lights,white,.468*s,.656,2.421,.121,.022);
    end(lights,red,.611*s,.302,2.411,.203,.025);
    end(metal,steel,.554*s,.188,2.42,.171,.047);
    if (taxi) {
      side(signs,white,.944*s,.586,-.448,.731,.228,'door');
      side(trim,0x392e2a,.949*s,.378,-.12,1.717,.038);
    }
  }
  trim.box(dark,0,.164,0,1.674,.043,4.652);
  end(trim,dark,0,.389,-2.41,.929,.248);
  for(let i=0;i<5;i++)end(metal,0x687282,0,.297+i*.044,-2.415,.882,.014);
  end(metal,steel,0,.201,-2.405,1.422,.028);
  end(metal,steel,0,.674,2.413,.837,.021);
  end(trim,dark,0,.841,2.411,1.289,.018);
  end(metal,steel,0,.537,-2.416,.448,.02);
  end(trim,dark,0,.452,2.406,.653,.165);
  end(metal,0x494e5b,0,.241,2.409,1.562,.056);
  for(const s of [-1,1]){
    end(trim,dark,0,.448,2.422*s,.536,.132,s);
    end(signs,white,0,.449,2.43*s,.505,.107,s,taxi?'vendor':'sedan');
  }
  if(taxi){
    trim.box(dark,0,1.475,.037,.489,.049,.195);
    metal.box(white,0,1.567,.037,.427,.149,.142);
    for(const s of [-1,1])end(signs,white,0,1.567,.037+s*.073,.385,.133,s,'taxi');
  }
  return finish();
}

// The abandoned cars use the parked shells, without any traffic paths.
export function scrapBodies(){
  const atlas = graphics();
  return [makeSaloon(atlas,false),makeSaloon(atlas,true)];
}

// Clones share geometries and materials. Clone only the Body material for an
// individual tint. Example: body.material = body.material.clone().
export async function trafficModels() {
  const atlas = graphics();
  return { bus: makeBus(atlas), sedan: makeSaloon(atlas,false), taxi: makeSaloon(atlas,true) };
}
