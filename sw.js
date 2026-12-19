const CACHE_NAME = 'roadbook-commuter-v10';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './src/styles/main.css',
  './src/js/geo.js',
  './src/js/tulip-svg.js',
  './src/js/roadbook-parser.js',
  './src/js/demo-routes.js',
  './src/js/osm-routing.js',
  './src/js/google-maps.js',
  './src/js/cockpit.js',
  './src/js/voice.js',
  './src/js/app.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // Never intercept live routing / geocoding API calls
  if (
    url.hostname.includes('googleapis.com') ||
    url.hostname.includes('gstatic.com') ||
    url.hostname.includes('project-osrm.org') ||
    url.hostname.includes('photon.komoot.io') ||
    url.hostname.includes('openstreetmap.org') ||
    event.request.method !== 'GET'
  ) {
    return;
  }

  // Network-First with Cache Fallback: always get latest GitHub Pages updates when online,
  // and seamlessly fall back to cached app shell when offline.
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response && response.status === 200 && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() =>
        caches.match(event.request).then((cached) => cached || caches.match('./index.html'))
      )
  );
});
