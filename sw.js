// Build injects uncompressed lengths and digests into the release.
const assets = {"ocr-worker.js":[10378403,"b1295c0204f4c154db1f7c1d22616b97559cb7d950873b96c514a990dba5717d","application/javascript"],"models/ch_PP-OCRv4_det_infer.onnx":[4745517,"30a86f5731181461d08021402766601e4302a9b9b9666be8aff402696339cdff","application/octet-stream"],"models/ch_PP-OCRv4_rec_infer.onnx":[10822323,"06b3e6af6c59a1ba5d53790ed8c2e4b2de389870b6cf5a97f349f3412cb269c0","application/octet-stream"],"models/ppocr_keys_v1.txt":[26249,"28b2362ad4ab2dc38769aa72feb535e3a9ddb3fd2a7585a05920e6393b1dc7f7","application/octet-stream"],"ort/ort-wasm-simd-threaded.mjs":[24738,"30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3","application/javascript"],"ort/ort-wasm-simd-threaded.wasm":[14848852,"4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d","application/wasm"]};
const version='1.1.1';
const shell = 'pocket-shell-r2-5a586dc3738ecbf3';
const ocr = 'pocket-ocr-63bac2abae6143e2';
const base = self.registration.scope;
const core = {"index.html":"93ea7545cb4b431e80e63a91629f0852bfc8e30443afdbcbc6fa440648c41451","style.css":"989f7b178f2d49be4d68adf6f3b5b33b18269fd3a3637c8da65cd56513d1ce20","app.4afecbbec5d016f2.js":"4afecbbec5d016f28f9db4626aefc5a95fe343f934508ccbec098cf06a8c66cb","manifest.webmanifest":"b080333fb8ba4fd069d4f9838c745a26e2220f829271ae62a62cce7a38c2d2d0","icon.svg":"95fd8b3c4f568a6dbf040dc12118801adff20d923c3d876b3bd96797d6433475","icon-192.png":"de26d41543c75f4fd6b235a501a253676f0b3d41ad4532b435fc78d08cba9840","icon-512.png":"a4539c402b1a2982f358f24d1947cfb2bdecde4fe4f034cc58064ff74a416561"};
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
  const old=await caches.keys();
  const cache=await caches.open(shell);
  for(const [name,expected] of Object.entries(core)){
    const url=new URL(name,base);
    const response=await fetch(url.href+'?build='+expected,{cache:'no-store',signal:AbortSignal.timeout(60000)});
    if(!response.ok)throw Error('应用资源下载失败');
    const digest=await crypto.subtle.digest('SHA-256',await response.clone().arrayBuffer());
    if(Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')!==expected)throw Error('应用资源不完整');
    await cache.put(url,response);
  }
  // The previous generation has no update UI. Claim it once without reloading its page.
  if(!self.registration.active || !old.some(k=>k.startsWith('pocket-shell-r2-') && k!==shell))await self.skipWaiting();
})()));
self.addEventListener('activate', e=>e.waitUntil((async()=>{
  for(const k of await caches.keys()) if (/^pb-v[123]$/.test(k) || ((k.startsWith('pocket-shell-') || k.startsWith('pocket-ocr-')) && k!==shell && k!==ocr)) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', e=>{
  if(e.request.method!=='GET' || !e.request.url.startsWith(base)) return;
  const name=new URL(e.request.url).pathname.slice(new URL(base).pathname.length);
  if(Object.hasOwn(assets,name)) e.respondWith(resource(name));
  else if(Object.hasOwn(core,name) || name==='') e.respondWith(caches.open(shell).then(async c=>(await c.match(new URL(name||'index.html',base))) || fetch(e.request)));
});
self.addEventListener('message',e=>{
  if(e.data==='app-version'){e.ports[0]?.postMessage(version);return;}
  if(e.data?.activate===version){e.waitUntil(self.skipWaiting());return;}
  if(e.data!=='repair-ocr') return;
  e.waitUntil((async()=>{
    try {
      await caches.delete(ocr);
      for(const name of Object.keys(assets)) await resource(name);
      e.ports[0].postMessage(true);
    } catch { e.ports[0].postMessage(false); }
  })());
});
