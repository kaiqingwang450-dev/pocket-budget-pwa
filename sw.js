// Build injects uncompressed lengths and digests into the release.
const assets = {"ocr-worker.js":[10378310,"6b730426d49c8426be7bcc168b33c82517536c181a5a1f41d5498ffbcfe117d4","application/javascript"],"models/ch_PP-OCRv4_det_infer.onnx":[4745517,"30a86f5731181461d08021402766601e4302a9b9b9666be8aff402696339cdff","application/octet-stream"],"models/ch_PP-OCRv4_rec_infer.onnx":[10822323,"06b3e6af6c59a1ba5d53790ed8c2e4b2de389870b6cf5a97f349f3412cb269c0","application/octet-stream"],"models/ppocr_keys_v1.txt":[26249,"28b2362ad4ab2dc38769aa72feb535e3a9ddb3fd2a7585a05920e6393b1dc7f7","application/octet-stream"],"ort/ort-wasm-simd-threaded.mjs":[24738,"30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3","application/javascript"],"ort/ort-wasm-simd-threaded.wasm":[14848852,"4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d","application/wasm"]};
const shell = 'pocket-shell-2f5275189f7e4a1f';
const ocr = 'pocket-ocr-cd80fa8c8cac3775';
const base = self.registration.scope;
const core = ['index.html','style.css','app.js','manifest.webmanifest','icon.svg','icon-192.png','icon-512.png'];
async function download(name) {
  const [size, digest, type] = assets[name];
  const url = new URL(name, base);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const bytes = new Uint8Array(size);
      const chunk = 256 * 1024;
      let offset = 0, complete = false;
      async function readPart(start) {
        const end = Math.min(size, start + chunk) - 1;
        const range = size > chunk && attempt !== 1;
        for (let retry = 0; retry < 3; retry++) {
          try {
            const partURL = new URL(url);
            partURL.searchParams.set('v',digest.slice(0,12));
            if (range) partURL.searchParams.set('part',String(start));
            const res = await fetch(partURL,{cache:'no-store',headers:range ? {Range:'bytes='+start+'-'+end} : {},signal:AbortSignal.timeout(60000)});
            if (res.status !== 200 && res.status !== 206) throw Error();
            const part = new Uint8Array(await res.arrayBuffer());
            if (res.status===200 && part.length===size) {
              bytes.set(part); complete=true; return;
            }
            if (!range || res.status!==206 || res.headers.get('content-range')!=='bytes '+start+'-'+end+'/'+size || part.length!==end-start+1) throw Error();
            bytes.set(part,start);
            return;
          } catch (error) { if (retry===2 || !range) throw error; }
        }
      }
      // Probe once: servers that ignore Range can still provide one complete file.
      await readPart(0);
      offset=chunk;
      const lanes=Array.from({length:3},async()=>{
        while(!complete && offset<size) {
          const start=offset;
          offset+=chunk;
          await readPart(start);
        }
      });
      const results=await Promise.allSettled(lanes);
      if(results.some(r=>r.status==='rejected')) throw Error();
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b=>b.toString(16).padStart(2,'0')).join('');
      if (hash !== digest) throw Error();
      return new Response(bytes,{headers:{'Content-Type':type,'Content-Length':String(size)}});
    } catch { if (attempt === 2) throw Error('OCR 资源下载不完整'); }
  }
}
async function resource(name) {
  const cache = await caches.open(ocr);
  const hit = await cache.match(new URL(name, base));
  if (hit) return hit;
  const response = await download(name);
  await cache.put(new URL(name, base), response.clone());
  return response;
}
self.addEventListener('install', e=>e.waitUntil((async()=>{
  const cache=await caches.open(shell);
  await cache.addAll(core.map(n=>new Request(new URL(n,base),{cache:'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate', e=>e.waitUntil((async()=>{
  for(const k of await caches.keys()) if (/^pb-v[123]$/.test(k) || ((k.startsWith('pocket-shell-') || k.startsWith('pocket-ocr-')) && k!==shell && k!==ocr)) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e=>{
  if(e.request.method!=='GET' || !e.request.url.startsWith(base)) return;
  const name=new URL(e.request.url).pathname.slice(new URL(base).pathname.length);
  if(Object.hasOwn(assets,name)) e.respondWith(resource(name));
  else if(core.includes(name) || name==='') e.respondWith(caches.open(shell).then(async c=>(await c.match(new URL(name||'index.html',base))) || fetch(e.request)));
});
self.addEventListener('message',e=>{
  if(e.data!=='repair-ocr') return;
  e.waitUntil((async()=>{
    try {
      await caches.delete(ocr);
      for(const name of Object.keys(assets)) await resource(name);
      e.ports[0].postMessage(true);
    } catch { e.ports[0].postMessage(false); }
  })());
});
