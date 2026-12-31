// Signal Officer: keeps a copy of the game on the device, so that after the first visit it opens at once and
// without a connection. This file is written by web/build_site.py; VERSION changes whenever any file does, and
// a new version replaces the stored copy the next time the page is opened online.
const VERSION = 'c8136b9ff2fd';
const CACHE = 'signal-officer-' + VERSION;
const FILES = [
 "./",
 "index.html",
 "manifest.webmanifest",
 "icons/apple-touch-icon.png",
 "icons/favicon-32.png",
 "icons/icon-192.png",
 "icons/icon-512.png",
 "icons/icon-maskable-512.png",
 "lib/three.core.js",
 "lib/three.module.js",
 "lib/addons/environments/RoomEnvironment.js",
 "lib/addons/geometries/RoundedBoxGeometry.js",
 "lib/addons/postprocessing/EffectComposer.js",
 "lib/addons/postprocessing/MaskPass.js",
 "lib/addons/postprocessing/OutputPass.js",
 "lib/addons/postprocessing/Pass.js",
 "lib/addons/postprocessing/RenderPass.js",
 "lib/addons/postprocessing/ShaderPass.js",
 "lib/addons/postprocessing/UnrealBloomPass.js",
 "lib/addons/shaders/CopyShader.js",
 "lib/addons/shaders/LuminosityHighPassShader.js",
 "lib/addons/shaders/OutputShader.js",
 "src/audio.js",
 "src/board.js",
 "src/boardSheet.js",
 "src/callsign.js",
 "src/campaign.js",
 "src/campaignBoard.js",
 "src/campaignFight.js",
 "src/campaignReports.js",
 "src/campaignView.js",
 "src/compat.js",
 "src/diag.js",
 "src/drill.js",
 "src/flats.js",
 "src/fx.js",
 "src/geo.js",
 "src/main.js",
 "src/models.js",
 "src/morse.js",
 "src/textures.js"
];

self.addEventListener('install', (event) => {
  // every file is fetched afresh (not from the browser's own cache) and stored; only then is this version ready
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('signal-officer-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(caches.open(CACHE).then(async (cache) => {
    // the stored copy answers first; "?touch=1" and the like are the same page
    const stored = await cache.match(request, { ignoreSearch: true });
    if (stored) return stored;
    try { return await fetch(request); } catch (err) {
      if (request.mode === 'navigate') { const page = await cache.match('index.html'); if (page) return page; }
      throw err;
    }
  }));
});
