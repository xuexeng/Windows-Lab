// 零依赖静态服务器：npm start 即可。带 Range 支持，方便浏览器流式加载大镜像。
import http from "node:http";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 8123;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".bin": "application/octet-stream",
  ".iso": "application/octet-stream",
  ".img": "application/octet-stream",
  ".raw": "application/octet-stream",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".md": "text/markdown; charset=utf-8",
};

const safeJoin = (base, target) => {
  const p = path.normalize(path.join(base, target));
  return p.startsWith(base) ? p : null;
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === "/") pathname = "/index.html";

  const filePath = safeJoin(ROOT, pathname);
  if (!filePath) {
    res.writeHead(403).end("Forbidden");
    return;
  }

  let stat;
  try {
    stat = await fsp.stat(filePath);
    if (stat.isDirectory()) {
      res.writeHead(302, { Location: pathname.replace(/\/?$/, "/") + "index.html" }).end();
      return;
    }
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("404 没有这个文件：" + pathname);
    return;
  }

  const type = MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream";
  const headers = {
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    "Cache-Control": /\.(wasm|iso|img|bin|raw)$/i.test(filePath) ? "public, max-age=3600" : "no-cache",
  };

  // Range 请求（大镜像拖动进度时有用）
  const range = req.headers.range;
  if (range && /bytes=/.test(range)) {
    const [startStr, endStr] = range.replace(/bytes=/, "").split("-");
    const start = Number(startStr) || 0;
    const end = endStr ? Math.min(Number(endStr), stat.size - 1) : stat.size - 1;
    if (start >= stat.size || start > end) {
      res.writeHead(416, { "Content-Range": `bytes */${stat.size}` }).end();
      return;
    }
    headers["Content-Range"] = `bytes ${start}-${end}/${stat.size}`;
    headers["Content-Length"] = end - start + 1;
    res.writeHead(206, headers);
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  headers["Content-Length"] = stat.size;
  res.writeHead(200, headers);
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, "0.0.0.0", () => {
  const nets = os.networkInterfaces();
  console.log("\n  Debian10.0 · WebAssembly 已启动\n");
  console.log(`  本机：   http://localhost:${PORT}`);
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family === "IPv4" && !net.internal) {
        console.log(`  局域网： http://${net.address}:${PORT}`);
      }
    }
  }
  console.log("\n  手机同 WiFi 时用上面局域网地址；要给外网/别人看，自己开隧道即可：");
  console.log("    npx cloudflared tunnel --url http://localhost:" + PORT);
  console.log("    npx localtunnel --port " + PORT + "\n");
});
