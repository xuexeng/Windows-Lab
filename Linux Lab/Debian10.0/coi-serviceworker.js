/* 可选加速：在 goose 静态托管（GitHub Pages 这类改不了响应头的地方）用
 * Service Worker 补上 COOP/COEP，让 SharedArrayBuffer 可用 → v86 走多线程。
 * 只在 URL 带 ?mt=1 时注册（首次会强制刷新一次）。
 */
self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  if (req.cache === "only-if-cached" && req.mode !== "same-origin") return;

  event.respondWith(
    fetch(req.url, { mode: "cors", credentials: "omit", cache: req.cache })
      .then((res) => {
        // opaque 响应改不了 header，原样放回
        if (res.status === 0) return res;
        const headers = new Headers(res.headers);
        headers.set("Cross-Origin-Embedder-Policy", "credentialless");
        headers.set("Cross-Origin-Opener-Policy", "same-origin");
        return new Response(res.body, {
          status: res.status,
          statusText: res.statusText,
          headers,
        });
      })
      .catch(() => fetch(req))
  );
});
