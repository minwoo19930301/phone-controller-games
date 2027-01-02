// AR 마피아 그림: 카메라 장면 자체에 조명을 다시 칠합니다(WebGL 한 장, 초당 30번까지).
// 낮: 겨눈 사람에게 떨어지는 조명, 몸에 칠한 붉은 표시, 몸에서 떠오른 유령. 밤: 장면 밝기에 맞춘 야간 투시.
// 밤 그림은 시간과 카메라 장면만 씁니다. 역할은 물론 누가 겨눠졌는지도 받지 않습니다.
const VERT = 'attribute vec2 a;varying vec2 v;void main(){v=vec2(a.x*.5+.5,.5-a.y*.5);gl_Position=vec4(a,0.,1.);}';
const FRAG = `precision highp float;
varying vec2 v;
uniform sampler2D uCam,uMask;
uniform vec2 uScale,uOff,uPx;
uniform float uTime,uNight,uSpot,uRed,uGain,uRise,uGhost,uAspect;
uniform vec4 uBeam; // 머리 가운데 x, 머리 끝 y, 몸 반폭, 몸 아래 y (화면 비율)
float hash(vec2 p){vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float vnoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);}
vec3 cam(vec2 p){return texture2D(uCam,uOff+clamp(p,0.,1.)*uScale).rgb;}
float lum(vec3 c){return dot(c,vec3(.3,.59,.11));}
vec3 night(vec2 p){
  vec2 q=(p-.5)*vec2(uAspect,1.);
  float r=length(q);
  p=.5+(p-.5)*(1.+.10*r*r); // 렌즈 가장자리 휨
  float l=lum(cam(p));
  float b=0.; // 밝은 곳이 번짐
  for(int i=0;i<6;i++){float a=float(i)*1.0472+.4;b+=max(0.,lum(cam(p+vec2(cos(a),sin(a)*uAspect)*.022))-.42);}
  float e=lum(cam(p+vec2(uPx.x*1.5,0.)))-lum(cam(p-vec2(uPx.x*1.5,0.)));
  float x=l*uGain+e*.35*uGain;
  x=1.-exp(-x*1.7);
  x=mix(x,x*x*(3.-2.*x),.75)+b*.12; // 대비를 세우고 밝은 곳만 번지게
  float t=mod(floor(uTime*24.),97.);
  float g1=hash(floor(p/uPx/1.5)+t*vec2(1.37,7.11))-.5,g2=hash(floor(p/uPx/3.)+t*vec2(5.3,2.9))-.5;
  x+=(g1*.7+g2*.5)*(.13+.03*uGain)*(1.1-x);
  x+=step(.9985,hash(floor(p/uPx/2.4)+t*vec2(3.1,1.7)))*.4; // 반짝 잡음
  x*=.97+.03*sin(uTime*31.);
  x*=.94+.06*sin(v.y/uPx.y*2.1); // 화면 결
  float tube=smoothstep(.50,.25,r); // 둥근 경통
  x=clamp(x,0.,1.2)*(.10+.90*tube);
  vec3 c=mix(vec3(.002,.016,.009),vec3(.17,.78,.36),smoothstep(0.,.85,x));
  c=mix(c,vec3(.74,1.,.80),smoothstep(.74,1.15,x));
  c+=vec3(.02,.10,.05)*smoothstep(.06,.0,abs(r-.40))*.5; // 렌즈 테두리에 도는 빛
  return c;
}
vec3 day(vec2 p){
  vec4 m=texture2D(uMask,p);
  vec3 c=cam(p)*mix(1.,uGain,.55);
  float l=lum(c);
  // 유령이 된 사람의 몸: 핏기가 빠집니다
  c=mix(c,vec3(l)*vec3(.62,.72,.86)*.78,m.g*.85*uGhost);
  // 몸에 칠한 붉은 표시: 옷 주름과 빛이 그대로 비치게 곱합니다
  float pn=.72+.5*vnoise(p*vec2(uAspect,1.)*90.);
  float paint=smoothstep(.25,.7,m.b*pn);
  c=mix(c,vec3(.44,.014,.012)*(.44+l*1.05)+vec3(.05)*smoothstep(.6,.95,l),paint*.92);
  l=lum(c);
  // 조명을 끈 방
  vec3 dark=mix(vec3(l),c,.4)*vec3(.50,.66,1.)*(.10+.17*l);
  float bx=uBeam.x,by=uBeam.y,bw=uBeam.z,bb=uBeam.w;
  float dy=(p.y-by)/max(.05,bb-by);
  float near=exp(-pow((p.x-bx)/(bw*1.25),2.))*smoothstep(-.35,.1,dy)*(1.-smoothstep(.85,1.5,dy));
  float shade=mix(1.35,.72,clamp(dy,0.,1.))*(1.-.28*pow(abs(p.x-bx)/max(.02,bw),2.)*m.r);
  vec3 warm=mix(vec3(1.10,1.,.82),vec3(1.05,.16,.10),uRed);
  // 밝기만 끌어올리고 옷 색은 그대로 둡니다(색마다 따로 올리면 분홍 셔츠가 살구색으로 바랩니다)
  float ll=1.-exp(-l*mix(1.62,1.35,uRed)*shade);
  ll=mix(ll,ll*ll*(3.-2.*ll),.45*(1.-uRed));
  vec3 lit=mix(c,vec3(l),uRed*.8)*(ll/max(l,.02));
  lit=mix(lit,vec3(ll),smoothstep(.72,1.05,ll)*.45)*mix(warm,vec3(1.04,1.,.90),(1.-uRed)*.5);
  lit=mix(lit,lit*lit*1.25,uRed*.7);
  // 머리와 어깨 위쪽 가장자리에 걸리는 빛
  float up=texture2D(uMask,p-vec2(0.,uPx.y*7.)).r, up2=texture2D(uMask,p-vec2(uPx.x*4.,uPx.y*4.)).r;
  float rim=clamp(m.r*1.6-up-up2*.5,0.,1.)*m.r;
  lit+=warm*rim*rim*.26;
  vec3 stage=mix(dark,lit,clamp(m.r+near*.30*(1.-m.r),0.,1.));
  // 위에서 내려오는 빛줄기와 먼지
  float yy=clamp((p.y+.06)/max(.08,by+.10),0.,1.);
  float half_=mix(.035,bw*1.15,yy);
  float beam=1.-smoothstep(half_*.35,half_,abs(p.x-bx));
  float reach=1.-smoothstep(by+.02,by+(bb-by)*.75,p.y);
  float haze=.55+.6*vnoise(vec2(p.x*7.+uTime*.05,p.y*5.-uTime*.09))*vnoise(vec2(p.x*17.,p.y*11.+uTime*.12)+3.);
  float dust=0.;
  vec2 g=p*vec2(uAspect,1.)*34.+vec2(uTime*.22,-uTime*.35);
  vec2 gi=floor(g);float h=hash(gi);
  if(h>.86){vec2 o=fract(g)-.5-(vec2(hash(gi+1.7),hash(gi+4.2))-.5)*.7;dust=smoothstep(.10,.0,length(o))*(.4+.6*sin(uTime*1.7+h*40.));}
  stage+=warm*beam*reach*(haze*.20+max(0.,dust)*.38)*(1.-m.r*.75);
  c=mix(mix(vec3(l),c,1.06),stage,uSpot);
  // 유령: 그 사람의 지금 모습이 푸르게 비쳐 몸 위로 떠오릅니다
  if(uGhost>.001){
    vec2 q=p+vec2(sin(p.y*11.+uTime*1.25)*.007+sin(p.y*27.-uTime*1.9)*.002,(.095+.010*sin(uTime*.85))*uRise);
    float a=texture2D(uMask,q).g;
    if(a>.004){
      vec2 d=uPx*3.;
      float gl=(lum(cam(q))*2.+lum(cam(q+vec2(d.x,0.)))+lum(cam(q-vec2(d.x,0.)))+lum(cam(q+vec2(0.,d.y)))+lum(cam(q-vec2(0.,d.y))))/6.*mix(1.,uGain,.55);
      float edge=clamp(a*2.,0.,1.)*(1.-smoothstep(.55,.98,a));
      float veil=.78+.34*vnoise(vec2(q.x*9.,q.y*13.+uTime*.5));
      vec3 gc=vec3(.58,.84,1.)*(.14+.86*pow(gl,1.15))*veil+vec3(.45,.75,1.)*edge*.55;
      float ga=clamp(a*.70+edge*.12,0.,.82)*uGhost*uRise;
      c=mix(c,gc,ga)+vec3(.02,.06,.10)*a*uGhost*uRise;
    }
    // 몸 둘레 찬 기운
    float halo=texture2D(uMask,q+vec2(.018,0.)).g+texture2D(uMask,q-vec2(.018,0.)).g+texture2D(uMask,q+vec2(0.,.014)).g+texture2D(uMask,q-vec2(0.,.014)).g;
    c+=vec3(.10,.22,.34)*clamp(halo*.25-a*.6,0.,1.)*uGhost*uRise;
  }
  c+=(hash(p/uPx+uTime)-.5)*.018;
  vec2 q2=p-.5;
  return c*(1.-dot(q2,q2)*.55);
}
void main(){vec3 c=uNight>.5?night(v):day(v);gl_FragColor=vec4(clamp(c,0.,1.),1.);}`;

export function createArView(canvas) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const loc = {};
  let lost = false, camTex, maskTex;
  function setup() {
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, VERT)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.bindAttribLocation(p, 0, 'a');
    const a = gl.getAttribLocation(p, 'a');
    gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    for (const n of ['uCam', 'uMask', 'uScale', 'uOff', 'uPx', 'uTime', 'uNight', 'uSpot', 'uRed', 'uGain', 'uRise', 'uGhost', 'uAspect', 'uBeam']) loc[n] = gl.getUniformLocation(p, n);
    const tex = (unit) => {
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
      for (const [k, x] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, x);
      return t;
    };
    camTex = tex(0); maskTex = tex(1);
    gl.uniform1i(loc.uCam, 0); gl.uniform1i(loc.uMask, 1);
  }
  try { setup(); } catch (e) { console.warn('[mafia-ar] view', e.message); return null; }
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; });
  canvas.addEventListener('webglcontextrestored', () => { try { setup(); lost = false; } catch (e) { /* 그대로 카메라 그림만 */ } });

  // 장면 밝기: 아주 작게 줄여 평균을 재고 천천히 따라갑니다
  const probe = document.createElement('canvas'), pg = probe.getContext('2d', { willReadFrequently: true });
  probe.width = 18; probe.height = 32;
  let gain = 1, probedAt = -1e9;
  function expose(el, now, night) {
    if (now - probedAt < 220) return;
    const first = probedAt < 0;
    probedAt = now;
    pg.drawImage(el, 0, 0, 18, 32);
    const d = pg.getImageData(0, 0, 18, 32).data;
    let s = 0;
    for (let i = 0; i < d.length; i += 4) s += (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) / 255;
    const mean = s / (d.length / 4);
    const want = night ? Math.max(0.7, Math.min(9, 0.34 / (mean + 0.012))) : Math.max(1, Math.min(3.2, 0.30 / (mean + 0.02)));
    gain += (want - gain) * (first ? 1 : 0.18);
  }
  const born = performance.now();
  return {
    get lost() { return lost; },
    get gain() { return gain; },
    reset() { probedAt = -1e9; },
    // f: { el, w, h, W, H, now, night, matte, spot, red, ghost, rise, beam }
    draw(f) {
      if (lost || !f.w || !f.h) return false;
      const k = Math.min(1.5, window.devicePixelRatio || 1), cw = Math.round(f.W * k), ch = Math.round(f.H * k);
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
      gl.viewport(0, 0, cw, ch);
      expose(f.el, f.now, f.night);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, camTex);
      try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, f.el); } catch (e) { return false; }
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, maskTex);
      if (!f.night) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, f.matte);
      // object-fit: cover 와 같은 자르기
      const s = Math.max(f.W / f.w, f.H / f.h), sx = f.W / (f.w * s), sy = f.H / (f.h * s);
      gl.uniform2f(loc.uScale, sx, sy); gl.uniform2f(loc.uOff, (1 - sx) / 2, (1 - sy) / 2);
      gl.uniform2f(loc.uPx, 1 / f.W, 1 / f.H); gl.uniform1f(loc.uAspect, f.W / f.H);
      gl.uniform1f(loc.uTime, ((f.now - born) / 1000) % 600); gl.uniform1f(loc.uNight, f.night ? 1 : 0);
      gl.uniform1f(loc.uSpot, f.night ? 0 : f.spot); gl.uniform1f(loc.uRed, f.night ? 0 : f.red);
      gl.uniform1f(loc.uGain, gain); gl.uniform1f(loc.uGhost, f.night ? 0 : f.ghost); gl.uniform1f(loc.uRise, f.night ? 0 : f.rise);
      const b = f.beam;
      gl.uniform4f(loc.uBeam, b.x / f.W, b.y / f.H, b.w / f.W, b.b / f.H);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      return true;
    }
  };
}
