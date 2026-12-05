// One page per kind. Each page draws, calls CF.mark (same-task read, timer read), then sets __ready.
// A page lists what a walker could reach in `window.__targets`.
const RED = 'rgb(200,30,30)'

const WORKER_2D = `onmessage=(e)=>{const c=e.data.canvas;const g=c.getContext('2d');g.fillStyle='${RED}';g.fillRect(0,0,c.width,c.height);postMessage('done')}`
const WORKER_BITMAP = `onmessage=()=>{const o=new OffscreenCanvas(200,100);const g=o.getContext('2d');g.fillStyle='${RED}';g.fillRect(0,0,200,100);const b=o.transferToImageBitmap();postMessage(b,[b])}`

const glKind = (type, pdb, clear = [200 / 255, 30 / 255, 30 / 255, 1]) => ({
  body: '<canvas id="c" width="200" height="100"></canvas>',
  script: `const c=document.getElementById('c');const g=c.getContext('${type}',{preserveDrawingBuffer:${pdb}});
g.clearColor(${clear.join(',')});g.clear(g.COLOR_BUFFER_BIT);
window.__gl=!!g;CF.mark('c',c);window.__targets=()=>[{label:'c',el:c,gl:true}];`,
})

const draw = `const g=c.getContext('2d');g.fillStyle='${RED}';g.fillRect(0,0,c.width,c.height);`
const canvas2d = (extra = '') => `const c=document.getElementById('c');const g=c.getContext('2d');
g.fillStyle='${RED}';g.fillRect(0,0,c.width,c.height);${extra}`

export function kinds({ A, B }) {
  const imgB = `${B}/media/poster.png`
  const corsB = `${B}/cors/media`
  const vid = (attrs, src, extra = '') => ({
    body: `<video id="v" width="160" height="120" muted playsinline ${attrs}>
<source src="${src}.webm" type="video/webm"><source src="${src}.mp4" type="video/mp4"></video>`,
    script: `const v=document.getElementById('v');window.__targets=()=>[{label:'v',el:v}];
${extra}
const done=()=>{CF.mark('v',v);window.__poster=CF.readImage(v.poster||'', ${attrs.includes('crossorigin') ? "'anonymous'" : 'undefined'}).then(r=>window.__posterResult=r)};
if(v.preload==='none'){setTimeout(()=>{done();window.__ready=true},300)}
else{v.addEventListener('loadeddata',()=>{v.currentTime=0.5},{once:true});
v.addEventListener('seeked',()=>{done();window.__ready=true},{once:true});
v.addEventListener('error',()=>{window.__ready=true;window.__videoError=v.error&&v.error.code});v.load()}`,
  })
  return {
    '2d': { body: '<canvas id="c" width="200" height="100"></canvas>', script: `${canvas2d()}CF.mark('c',c);window.__targets=()=>[{label:'c',el:c}]` },
    'legit-empty-2d': { body: '<canvas id="c" width="200" height="100"></canvas>', script: `const c=document.getElementById('c');c.getContext('2d');CF.mark('c',c);window.__targets=()=>[{label:'c',el:c}]` },
    'tainted-2d': {
      body: '<canvas id="c" width="200" height="100"></canvas>',
      script: `const c=document.getElementById('c');const g=c.getContext('2d');const i=new Image();i.src='${imgB}';
i.decode().then(()=>{g.drawImage(i,0,0);g.fillStyle='${RED}';g.fillRect(50,25,100,50);CF.mark('c',c);window.__targets=()=>[{label:'c',el:c}]})`,
    },
    'cors-2d': {
      body: '<canvas id="c" width="200" height="100"></canvas>',
      script: `const c=document.getElementById('c');const g=c.getContext('2d');const i=new Image();i.crossOrigin='anonymous';i.src='${corsB}/poster.png';
i.decode().then(()=>{g.drawImage(i,0,0);g.fillStyle='${RED}';g.fillRect(50,25,100,50);CF.mark('c',c);window.__targets=()=>[{label:'c',el:c}]})`,
    },
    'webgl-pdb-true': glKind('webgl', true),
    'webgl-pdb-false': glKind('webgl', false),
    'webgl2-pdb-false': glKind('webgl2', false),
    'webgl2-pdb-true': glKind('webgl2', true),
    'webgl-cleared-transparent': glKind('webgl', false, [0, 0, 0, 0]),
    // When does an unpreserved WebGL buffer go blank? Reads at the draw, a microtask, a zero timer, a
    // frame callback, the frame after, and 300 ms. Results land in window.__moments.
    'webgl-moments': {
      body: '<canvas id="c" width="200" height="100"></canvas>',
      script: `const c=document.getElementById('c');const g=c.getContext('webgl',{preserveDrawingBuffer:false});
g.clearColor(0.8,0.1,0.1,1);g.clear(g.COLOR_BUFFER_BIT);window.__targets=()=>[{label:'c',el:c}];
const m=window.__moments={};const raws={};const take=(n)=>{raws[n]=CF.capture(c)};
take('draw');Promise.resolve().then(()=>take('microtask'));setTimeout(()=>take('timeout0'),0);
requestAnimationFrame(()=>{take('rafCallback');requestAnimationFrame(()=>take('nextRaf'))});
setTimeout(async()=>{take('after300ms');for(const k in raws)m[k]=(await CF.analyse(raws[k])).toDataURL.outcome==='ok'?(await CF.analyse(raws[k])).toDataURL.nonTransparent>0:'n/a';window.__ready=true},300)`,
    },
    'bitmaprenderer-main': {
      body: '<canvas id="c" width="200" height="100"></canvas>',
      script: `const c=document.getElementById('c');const o=new OffscreenCanvas(200,100);const g=o.getContext('2d');
g.fillStyle='${RED}';g.fillRect(0,0,200,100);c.getContext('bitmaprenderer').transferFromImageBitmap(o.transferToImageBitmap());
CF.mark('c',c);window.__targets=()=>[{label:'c',el:c}]`,
    },
    'bitmaprenderer-worker': {
      body: '<canvas id="c" width="200" height="100"></canvas>',
      script: `const c=document.getElementById('c');const w=new Worker(URL.createObjectURL(new Blob([${JSON.stringify(WORKER_BITMAP)}])));
w.onmessage=(e)=>{c.getContext('bitmaprenderer').transferFromImageBitmap(e.data);CF.mark('c',c);window.__targets=()=>[{label:'c',el:c}]};w.postMessage(0)`,
    },
    'offscreen-transferred': {
      body: '<canvas id="c" width="200" height="100"></canvas>',
      script: `const c=document.getElementById('c');const o=c.transferControlToOffscreen();
const w=new Worker(URL.createObjectURL(new Blob([${JSON.stringify(WORKER_2D)}])));
w.onmessage=()=>{setTimeout(()=>{CF.mark('c',c);window.__targets=()=>[{label:'c',el:c}]},100)};w.postMessage({canvas:o},[o])`,
    },
    dpr: {
      body: '<canvas id="c" width="200" height="100" style="width:100px;height:50px"></canvas>',
      script: `${canvas2d()}window.__dpr=devicePixelRatio;CF.mark('c',c);window.__targets=()=>[{label:'c',el:c}]`,
    },
    zero: {
      body: '<canvas id="a" width="0" height="0"></canvas><canvas id="b" width="0" height="10"></canvas><canvas id="d" width="10" height="0"></canvas>',
      script: `const els={a:a,b:b,d:d};for(const k in els)els[k].getContext('2d');
for(const k in els)CF.mark(k,els[k]);window.__targets=()=>Object.keys(els).map(k=>({label:k,el:els[k]}))`,
    },
    'shadow-open': {
      body: '<div id="h"></div>',
      script: `const r=h.attachShadow({mode:'open'});r.innerHTML='<canvas id="c" width="200" height="100"></canvas>';const c=r.getElementById('c');
${draw}CF.mark('c',c);window.__targets=()=>[{label:'c',el:h.shadowRoot.getElementById('c')}]`,
    },
    'shadow-closed': {
      body: '<div id="h"></div>',
      script: `const r=h.attachShadow({mode:'closed'});r.innerHTML='<canvas id="c" width="200" height="100"></canvas>';const c=r.getElementById('c');
${draw}CF.mark('c',c);
window.__targets=()=>{const out=[];for(const root of window.__roots||[]){const x=root.getElementById('c');if(x)out.push({label:'c',el:x})}return out}`,
    },
    'noctx-probe': {
      body: '<canvas id="c" width="200" height="100"></canvas>',
      script: `const c=document.getElementById('c');window.__targets=()=>[{label:'c',el:c}];
window.__probe=CF.probeContext(c);window.__laterGl=!!c.getContext('webgl');window.__ready=true`,
    },
    'iframe-same': {
      body: `<iframe id="f" src="${A}/p/frame-canvas" width="220" height="120"></iframe>`,
      script: `window.__targets=()=>{const d=f.contentDocument;return d?[{label:'c',el:d.getElementById('c')}]:[]};
f.onload=()=>{window.__ready=true;CF.mark('c',f.contentDocument.getElementById('c'))}`,
    },
    'iframe-cross': {
      body: `<iframe id="f" src="${B}/p/frame-canvas" width="220" height="120"></iframe>`,
      script: `window.__targets=()=>[];window.__parentAccess=(()=>{try{return f.contentDocument===null?'null':'ok'}catch(e){return e.name}})();
f.onload=()=>{window.__parentAccess=(()=>{try{return f.contentDocument===null?'null':'ok'}catch(e){return e.name}})();
try{f.contentWindow.document;window.__winAccess='ok'}catch(e){window.__winAccess=e.name}window.__ready=true}`,
    },
    'frame-canvas': { body: '<canvas id="c" width="200" height="100"></canvas>', script: `${canvas2d()}CF.mark('c',c);window.__targets=()=>[{label:'c',el:c}];window.__ready=true` },
    'hostile-proto': {
      body: '<canvas id="c" width="200" height="100"></canvas>',
      script: `${canvas2d()}CF.mark('c',c);window.__targets=()=>[{label:'c',el:c}];
HTMLCanvasElement.prototype.toDataURL=()=>'data:image/png;base64,FAKE';HTMLCanvasElement.prototype.toBlob=()=>{};
HTMLCanvasElement.prototype.getContext=()=>null;window.__naive=c.toDataURL()`,
    },
    'video-same-poster': vid('poster="/media/poster.png" preload="auto"', '/media/clip'),
    'video-same-noposter': vid('preload="auto"', '/media/clip'),
    'video-same-poster-preload-none': vid('poster="/media/poster.png" preload="none"', '/media/clip'),
    'video-cross-poster': vid(`poster="${B}/media/poster.png" preload="auto"`, `${B}/media/clip`),
    'video-cross-cors': vid(`crossorigin="anonymous" poster="${corsB}/poster.png" preload="auto"`, `${corsB}/clip`),
  }
}

export function html(kind, urls) {
  const k = kinds(urls)[kind]
  if (!k) return null
  return `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#fff">${k.body}
<script src="/reader.js"></script><script>${k.script}</script>`
}
