// Optional authoring tool. With the game server running, Playwright installed
// locally and its Chromium browser available, run
// node scripts/fishing-portraits.cjs http://127.0.0.1:3000 --sheet
// Set CHROME_CHANNEL=chrome to use installed Chrome instead.
const { chromium } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const base = new URL(process.argv.find(arg => arg.startsWith('http://')) || 'http://127.0.0.1:3000');
if (!['127.0.0.1','localhost','[::1]'].includes(base.hostname)) throw Error('Use a local game server');

async function build() {
  const browser = await chromium.launch({ channel:process.env.CHROME_CHANNEL, args:['--mute-audio'] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    // Use the game's module URLs without joining a room or starting audio.
    await page.route('**/fishing/portrait-studio', route => route.fulfill({
      contentType:'text/html', body:`<!doctype html><link rel="icon" href="data:,">
      <script type="importmap">{"imports":{"three":"/vendor/three/three.module.min.js"}}</script>`
    }));
    await page.goto(new URL('/fishing/portrait-studio',base).href);
    const {portraits, sheet} = await page.evaluate(async wantSheet => {
      const T = await import('three');
      const {makeFish} = await import('/fishing/fish.js');
      const {LOOK} = await import('/fishing/skin.js');
      const scene = new T.Scene();
      const renderer = new T.WebGLRenderer({antialias:true,alpha:true});
      const size = 1024;
      renderer.setSize(size,size);
      const camera = new T.OrthographicCamera(-.85,.85,.85,-.85,.1,10);
      camera.position.set(0,10,3);
      const light = (color, strength, x, y, z) => {
        const l = new T.DirectionalLight(color,strength);
        l.position.set(x,y,z);
        scene.add(l);
      };
      scene.add(new T.HemisphereLight(0xfff8ee,0xc5e5f2,2.12));
      light(0xfff8ec,2.56,2,5,4);
      light(0xd8f6ff,4.6,-3,3,-3);
      light(0xdff6ff,1.18,3,-3,2);
      const canvas = document.createElement('canvas');
      canvas.width = 200;
      canvas.height = 100;
      const g = canvas.getContext('2d',{willReadFrequently:true});
      g.imageSmoothingQuality = 'high';
      const portraits = {};
      const gl = renderer.getContext();
      const rgba = new Uint8Array(size*size*4);
      for (const id of Object.keys(LOOK)) {
        const fish = makeFish(id,true);
        if (fish.name !== id) throw Error('Missing model ' + id);
        fish.position.y = 10;
        const long = ['eel','lch','cat','snk','pik'].includes(id);
        fish.rotation.set(long ? .32 : .1,-.32,long ? .14 : .048,'ZYX');
        const U = fish.userData.uniforms;
        U.uTime.value = 1.35;
        U.uAmp.value = long ? .053 : .022;
        scene.add(fish);
        renderer.render(scene,camera);

        // Crop after skinning, so the moving tails and barbels use their
        // actual alpha silhouette, including the sailfish's projecting bill.
        gl.readPixels(0,0,size,size,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
        let l=size, r=0, b=size, t=0;
        for (let i=0; i<size*size; i++) {
          if (rgba[i*4+3]<8) continue;
          const x=i%size, y=Math.floor(i/size);
          l=Math.min(l,x); r=Math.max(r,x);
          b=Math.min(b,y); t=Math.max(t,y);
        }
        if (l<=0 || b<=0 || t>=size-1 || r>=size-1 || l>=r || b>=t) throw Error('Clipped or empty ' + id);
        const w = r-l+1, h = t-b+1;
        const scale = Math.min((canvas.width-6)/w,(canvas.height-6)/h);
        g.clearRect(0,0,canvas.width,canvas.height);
        // A 2D intermediate enables the high quality minification filter.
        // Direct copies from WebGL alias the small fin rays and scale highlights.
        const crop = new OffscreenCanvas(w,h);
        const ctx = crop.getContext('2d',{willReadFrequently:true});
        ctx.drawImage(renderer.domElement,l,size-1-t,w,h,0,0,w,h);
        g.drawImage(crop,Math.round((canvas.width-w*scale)/2),Math.round((canvas.height-h*scale)/2),
          Math.round(w*scale),Math.round(h*scale));
        const data = canvas.toDataURL('image/webp',.94);
        if (!data.startsWith('data:image/webp;base64,')) throw Error('WebP encoder unavailable');
        portraits[id] = data.split(',')[1];
        fish.userData.dispose();
      }
      renderer.dispose();
      if (!wantSheet) return {portraits};

      // Preview the encoded versions against the dark fishing log.
      canvas.width = 4*244;
      canvas.height = Math.ceil(Object.keys(portraits).length/4)*138;
      g.fillStyle='#052633';
      g.fillRect(0,0,canvas.width,canvas.height);
      g.font='bold 13px monospace';
      let i=0;
      for (const [id,encoded] of Object.entries(portraits)) {
        const x=i%4*244,y=Math.floor(i/4)*138;
        const img=new Image();
        img.src='data:image/webp;base64,'+encoded;
        await img.decode();
        g.drawImage(img,x+22,y+8);
        g.fillStyle='#d1edee';
        g.fillText(id,x+107,y+125);
        i++;
      }
      return {portraits,sheet:canvas.toDataURL().split(',')[1]};
    }, process.argv.includes('--sheet'));
    if (errors.length) throw Error(errors.join('\n'));
    const out = path.join(root,'public/fishing/portraits');
    await fs.mkdir(out,{recursive:true});
    for (const [id,data] of Object.entries(portraits)) {
      if (!/^[a-z]{3}$/.test(id)) throw Error('Unexpected fish id');
      await fs.writeFile(path.join(out,id+'.webp'),Buffer.from(data,'base64'));
    }
    if (sheet) {
      const dir = path.join(root,'.work/fish');
      await fs.mkdir(dir,{recursive:true});
      await fs.writeFile(path.join(dir,'portraits.png'),Buffer.from(sheet,'base64'));
    }
    console.log('Wrote', Object.keys(portraits).length, 'portraits');
  } finally {
    await browser.close();
  }
}
build().catch(error => {console.error(error); process.exitCode = 1;});
