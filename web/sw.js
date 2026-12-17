// Service worker : l'app fonctionne hors ligne une fois ouverte une première fois.
const VERSION = 'swing-v0.4.2';
const CORE = [
  './', 'index.html', 'css/app.css', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png',
  'js/app.js', 'js/overlay.js', 'js/pose-browser.js', 'js/club-browser.js', 'js/store.js', 'js/ocr.js', 'js/drive.js',
  'js/core/analyze.js', 'js/core/signal.js', 'js/core/events.js', 'js/core/metrics.js', 'js/core/reference.js',
  'js/core/coach.js', 'js/core/trackman.js', 'js/core/report.js', 'js/core/event-model.js', 'js/core/swing-window.js', 'js/core/resample.js', 'js/core/clean.js', 'js/core/score.js', 'js/core/explain.js', 'js/core/live.js', 'js/core/club-track.js', 'js/core/focus.js', 'data/references.json', 'models/models.json',
];
// Gros fichiers fixes (modèle de pose, moteurs) : mis en cache au premier usage.
// events.json (modèle de phases, réentraîné de temps en temps) n'en fait pas partie.
const LAZY = /\/(vendor\/|models\/(pose_landmarker|club\.onnx))/;
const LAZY_CACHE = 'swing-lazy-v2'; // à incrémenter si un fichier de vendor/ ou le modèle de pose change

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION && k !== LAZY_CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (LAZY.test(url.pathname)) {
    e.respondWith(caches.open(LAZY_CACHE).then(async (c) => (await c.match(e.request)) || fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; })));
    return;
  }
  // Réseau d'abord pour avoir les mises à jour, cache si hors ligne.
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
