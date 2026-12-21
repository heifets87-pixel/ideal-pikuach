// IDEAL פיקוח – service worker
// Lets the installed app open without reception:
//  - the app page (index.html): network first, cached copy if offline / slow (4s)
//  - libraries (React), fonts and icons: cache first
//  - Microsoft sign-in / OneDrive and other API traffic: never cached, always network
//  - redirect.html (OneDrive sign-in return page): never cached, its URL carries the sign-in code
const CACHE = "ideal-v10";
// Only caches with this prefix belong to this app. Other apps on the same site
// (heifets87-pixel.github.io, e.g. בנאיPro at /ideal-projects/) share the cache storage.
const CACHE_PREFIX = "ideal-v";
const SHELL = ["./", "./index.html", "./manifest.json",
  "./icons/icon-192.png", "./icons/icon-512.png", "./icons/maskable-192.png",
  "./icons/maskable-512.png", "./icons/apple-touch-icon.png",
  "./libs/jspdf.umd.min.js", "./libs/html2canvas.min.js", "./libs/msal-browser.min.js"];
const LIBS = [
  "https://cdnjs.cloudflare.com/ajax/libs/react/18.2.0/umd/react.production.min.js",
  "https://cdnjs.cloudflare.com/ajax/libs/react-dom/18.2.0/umd/react-dom.production.min.js"
];
const CACHE_FIRST_HOSTS = ["cdnjs.cloudflare.com", "fonts.googleapis.com", "fonts.gstatic.com"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c =>
    // one at a time and best effort: a single failure must not block installation
    Promise.all(SHELL.concat(LIBS).map(u => c.add(u).catch(err => console.warn("[sw] precache failed", u, err))))
  ).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    // delete only this app's old versions; never the caches of other apps on the same site
    .then(keys => Promise.all(keys.filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function networkFirst(req) {
  return caches.open(CACHE).then(cache => {
    // cache: "no-cache" = always ask the server (cheap 304 if unchanged). Without it the
    // browser's HTTP cache (GitHub Pages: max-age=600) served the old version for 10 minutes.
    const net = fetch(req.url, { cache: "no-cache", credentials: "same-origin" }).then(res => {
      if (res && res.ok) cache.put(req.mode === "navigate" ? "./index.html" : req, res.clone());
      return res;
    });
    const timeout = new Promise(resolve => setTimeout(resolve, 4000));
    const fromCache = () => cache.match(req.mode === "navigate" ? "./index.html" : req, { ignoreSearch: true });
    // whichever comes first: fresh page, or (after 4s / on failure) the cached page
    return Promise.race([net, timeout.then(fromCache)])
      .then(r => r || net)
      .catch(() => fromCache().then(r => r || net));
  });
}

function cacheFirst(req) {
  return caches.open(CACHE).then(cache => cache.match(req).then(hit => hit || fetch(req).then(res => {
    if (res && (res.ok || res.type === "opaque")) cache.put(req, res.clone());
    return res;
  })));
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (url.searchParams.has("version-check")) return; // update check: straight to the server, never cached
    if (url.pathname.endsWith("/redirect.html")) return;  // OneDrive sign-in bridge: never cached, never served as the app page
    if (req.mode === "navigate" || url.pathname.endsWith("/index.html") || url.pathname.endsWith("/manifest.json")) {
      e.respondWith(networkFirst(req));
    } else if (url.pathname.includes("/icons/") || url.pathname.includes("/libs/")) {
      e.respondWith(cacheFirst(req));
    }
    return;
  }
  if (CACHE_FIRST_HOSTS.includes(url.hostname)) e.respondWith(cacheFirst(req));
  // everything else (OneDrive etc.) goes straight to the network
});
