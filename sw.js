// 离线缓存：应用外壳 + OCR 模型 + wasm。数据在 IndexedDB，不经过网络。
// 大文件（>4MB）采用分块 Range 下载合并，避免弱网长连接被中断导致模型加载失败。
const CACHE = 'pb-v3';
const CORE = ['./', './index.html', './style.css', './app.js', './ocr-worker.js', './manifest.webmanifest', './icon.svg',
  './models/ch_PP-OCRv4_det_infer.onnx', './models/ch_PP-OCRv4_rec_infer.onnx', './models/ppocr_keys_v1.txt',
  './ort/ort-wasm-simd-threaded.wasm', './ort/ort-wasm-simd-threaded.mjs',
  './ort/ort-wasm-simd-threaded.jsep.wasm', './ort/ort-wasm-simd-threaded.jsep.mjs'];
const CHUNK = 1024 * 1024;

async function fetchChunked(url, total, type) {
  const parts = [];
  for (let start = 0; start < total; start += CHUNK) {
    const end = Math.min(start + CHUNK, total) - 1;
    let buf = null;
    for (let t = 0; t < 5 && !buf; t++) {
      try {
        const r = await fetch(url, { headers: { Range: `bytes=${start}-${end}` } });
        if (r.status === 206) buf = await r.arrayBuffer();
        else if (r.ok) { const b = await r.arrayBuffer(); if (b.byteLength === total) return new Response(b, { headers: { 'Content-Type': type } }); }
      } catch (e) { /* 重试 */ }
      if (!buf) await new Promise(r => setTimeout(r, 600 * (t + 1)));
    }
    if (!buf) throw new Error('chunk failed ' + start);
    parts.push(buf);
  }
  return new Response(new Blob(parts), { headers: { 'Content-Type': type, 'Content-Length': String(total) } });
}

async function robustFetch(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  let res;
  try {
    const head = await fetch(request, { method: 'HEAD' });
    const len = +head.headers.get('content-length') || 0;
    const ranges = (head.headers.get('accept-ranges') || '').includes('bytes');
    const type = head.headers.get('content-type') || 'application/octet-stream';
    if (len > 4 * 1024 * 1024 && ranges) res = await fetchChunked(request.url, len, type);
    else res = await fetch(request);
  } catch (e) {
    res = await fetch(request);
  }
  if (res.ok) await cache.put(request, res.clone());
  return res;
}

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    for (const u of CORE) {
      try { await robustFetch(new Request(u)); } catch (err) { /* 首次失败不阻塞安装，运行时再补 */ }
    }
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.location.origin)) return;
  e.respondWith(robustFetch(e.request).catch(() => caches.match('./index.html')));
});
