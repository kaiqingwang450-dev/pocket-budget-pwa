// 离线缓存：应用外壳 + OCR 模型 + wasm。数据在 IndexedDB，不经过网络。
const CACHE = 'pb-v2';
const CORE = ['./', './index.html', './style.css', './app.js', './ocr-worker.js', './manifest.webmanifest', './icon.svg',
  './models/ch_PP-OCRv4_det_infer.onnx', './models/ch_PP-OCRv4_rec_infer.onnx', './models/ppocr_keys_v1.txt',
  './ort/ort-wasm-simd-threaded.wasm', './ort/ort-wasm-simd-threaded.mjs',
  './ort/ort-wasm-simd-threaded.jsep.wasm', './ort/ort-wasm-simd-threaded.jsep.mjs'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.location.origin)) return;
  e.respondWith(
    fetch(e.request).then(res => {
      if (res.ok) { const clone = res.clone(); caches.open(CACHE).then(c => c.put(e.request, clone)); }
      return res;
    }).catch(() => caches.match(e.request).then(hit => hit || caches.match('./index.html')))
  );
});
