// 1) lets the photo reader use several processor cores (needs these headers, GitHub Pages cannot set them); 2) keeps its 46 MB after the first load.
const CACHE = "photo-reader-1";
oninstall = () => skipWaiting();
onactivate = (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n.startsWith("photo-reader-") && n !== CACHE).map((n) => caches.delete(n)))).then(() => clients.claim()));
const isolate = (r) => { if (!r.status) return r; const h = new Headers(r.headers); h.set("Cross-Origin-Opener-Policy", "same-origin"); h.set("Cross-Origin-Embedder-Policy", "require-corp"); h.set("Cross-Origin-Resource-Policy", "same-origin"); return new Response([204, 304].includes(r.status) ? null : r.body, { status: r.status, statusText: r.statusText, headers: h }); };
onfetch = (e) => {
  const u = new URL(e.request.url); if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith((async () => {
    if (!/\/foto\/(models|ort)\//.test(u.pathname)) return isolate(await fetch(e.request));
    const c = await caches.open(CACHE), old = await c.match(u.pathname); if (old) return isolate(old);
    const r = await fetch(e.request); if (r.ok) { try { await c.put(u.pathname, r.clone()); } catch {} } return isolate(r);
  })());
};
