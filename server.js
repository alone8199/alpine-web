#!/usr/bin/env node
/*
 * Alpine Web — 单端口发布入口
 *
 * 一个端口同时提供：
 *   1. 静态文件（HTML / JS / WASM / 内核 / 磁盘镜像，支持 HTTP Range 按需读取）
 *   2. 同源 WebSocket 中继  ws(s)://<host>/relay  →  内部 RootlessRelay 进程
 *
 * 用法:
 *   PORT=8080 node server.js
 *
 * 说明:
 *   - 内部中继监听 127.0.0.1 的随机端口（WS_PORT=0），不直接暴露到公网；
 *     admin / reverse-proxy 同样只监听回环地址，仅作为依赖启动。
 *   - 适用于只允许暴露单个 HTTP 端口的环境（云沙箱、反向代理、PaaS 等）。
 *   - 本地开发仍可使用 ./start.sh（静态 8080 + 中继 8086 分开）。
 */
"use strict";

const http = require("http");
const fs = require("fs");
const net = require("net");
const path = require("path");
const { spawn } = require("child_process");

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 8080;
const RELAY_SCRIPT = path.join(ROOT, "relay", "relay.js");
const RELAY_ENABLED = process.env.RELAY_DISABLED !== "1" && fs.existsSync(RELAY_SCRIPT);

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".img": "application/octet-stream",
  ".bin": "application/octet-stream",
  ".iso": "application/octet-stream",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
};

/* ── 启动内部 RootlessRelay（仅监听回环随机端口） ───────────────── */

let relayWsPort = 0;
let relayProc = null;

function startRelay() {
  if (!RELAY_ENABLED) return;
  const env = Object.assign({}, process.env, {
    ENABLE_WSS: "false",
    WS_PORT: "0",
    WS_BIND_ADDRESS: "127.0.0.1",
    ADMIN_PORT: "0",
    ADMIN_BIND_ADDRESS: "127.0.0.1",
    PROXY_PORT: "0",
    PROXY_BIND_ADDRESS: "127.0.0.1",
    RATE_LIMIT_KBPS: process.env.RATE_LIMIT_KBPS || "4096",
    MAX_CONNECTIONS_PER_IP: process.env.MAX_CONNECTIONS_PER_IP || "256",
    LOG_LEVEL: "0",
  });
  relayProc = spawn(process.execPath, [RELAY_SCRIPT], {
    cwd: path.join(ROOT, "relay"),
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });

  let buf = "";
  const onData = (chunk) => {
    buf += chunk.toString();
    const lines = buf.split(/\r?\n/);
    buf = lines.pop() || "";
    for (const line of lines) {
      if (!/WebSocket VPN server listening|Admin UI listening|Proxy server listening|Error|error|EADDRINUSE|throw/.test(line)) continue;
      if (process.env.DEBUG_RELAY === "1") console.log("[relay]", line);
      const m = /WebSocket VPN server listening on [\d.]+:(\d+)/.exec(line);
      if (m) {
        relayWsPort = Number(m[1]);
        console.log(`[server] internal relay ready on 127.0.0.1:${relayWsPort}`);
      }
    }
    // 只保留最后一段，避免长日志占内存
    if (buf.length > 4096) buf = buf.slice(-1024);
  };
  relayProc.stdout.on("data", onData);
  relayProc.stderr.on("data", onData);
  relayProc.on("exit", (code, sig) => {
    console.error(`[server] relay exited code=${code} signal=${sig}`);
    relayWsPort = 0;
    if (code !== 0 && !serverClosed) {
      // 非正常退出时稍后重启（限速）
      setTimeout(startRelay, 1500);
    }
  });
  relayProc.on("error", (err) => console.error("[server] relay spawn failed:", err.message));
}

/* ── 静态文件服务 ─────────────────────────────────────────────── */

const MIME_BY_PATH = (full) => {
  const ext = path.extname(full).toLowerCase();
  return MIME[ext] || "application/octet-stream";
};

function resolvePath(urlPath) {
  let p = String(urlPath || "/").split("?")[0];
  try { p = decodeURIComponent(p); } catch (e) { /* keep raw */ }
  if (!p.startsWith("/")) return null;
  const rel = path.normalize(p).replace(/^(\.\.(\/|\\|$))+/, "").replace(/^\/+/, "");
  if (rel.split(/[\\/]/).some((seg) => seg === "..")) return null;
  let full = path.join(ROOT, rel);
  const rootWithSep = ROOT.endsWith(path.sep) ? ROOT : ROOT + path.sep;
  if (full !== ROOT && !full.startsWith(rootWithSep)) return null;
  try {
    if (fs.statSync(full).isDirectory()) full = path.join(full, "index.html");
  } catch (e) { /* 交由调用方处理 404 */ }
  return full;
}

function cacheControlFor(full) {
  const top = path.relative(ROOT, full).split(path.sep)[0];
  if (top === "images" || top === "vendor" || top === "assets") return "public, max-age=86400";
  return "no-cache";
}

function sendHeaders(res, status, ctype, extra, cache) {
  const headers = Object.assign({
    "Content-Type": ctype,
    "Cache-Control": cache || "no-cache",
    "Accept-Ranges": "bytes",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Embedder-Policy": "credentialless",
  }, extra || {});
  res.writeHead(status, headers);
}

function serveStatic(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8", Allow: "GET, HEAD" });
    res.end("405 method not allowed\n");
    return;
  }
  const full = resolvePath(req.url);
  let stat = null;
  try {
    if (full) stat = fs.statSync(full);
  } catch (e) { /* 404 */ }
  if (!full || !stat || !stat.isFile()) {
    sendHeaders(res, 404, "text/plain; charset=utf-8", { "Content-Length": "16" });
    res.end("404 not found\n");
    return;
  }

  const size = stat.size;
  let start = 0;
  let end = size - 1;
  let status = 200;
  const rng = req.headers.range;
  if (rng) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(rng).trim());
    if (m && (m[1] || m[2])) {
      if (m[1] === "") {
        const n = Number(m[2]);
        start = Math.max(0, size - n);
      } else {
        start = Number(m[1]);
        end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      }
      if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= size) {
        sendHeaders(res, 416, "text/plain; charset=utf-8", { "Content-Range": `bytes */${size}` });
        res.end();
        return;
      }
      status = 206;
    }
  }
  const length = end - start + 1;
  const extra = { "Content-Length": String(length) };
  if (status === 206) extra["Content-Range"] = `bytes ${start}-${end}/${size}`;
  sendHeaders(res, status, MIME_BY_PATH(full), extra, cacheControlFor(full));
  if (req.method === "HEAD") return;

  const stream = fs.createReadStream(full, { start, end, highWaterMark: 256 * 1024 });
  stream.on("error", () => { try { res.destroy(); } catch (e) { /* ignore */ } });
  res.on("close", () => stream.destroy());
  stream.pipe(res);
}

/* ── HTTP 服务器 + WebSocket 升级转发 ─────────────────────────── */

const server = http.createServer((req, res) => {
  serveStatic(req, res);
});

server.on("upgrade", (req, socket, head) => {
  const pathname = String(req.url || "").split("?")[0];
  const okPath = pathname === "/relay" || pathname === "/relay/" || pathname === "/ws";
  if (!okPath) {
    socket.write("HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
    socket.destroy();
    return;
  }
  if (!relayWsPort) {
    socket.write("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
    socket.destroy();
    return;
  }

  const upstream = net.connect({ port: relayWsPort, host: "127.0.0.1" });
  let closed = false;
  const closeBoth = () => {
    if (closed) return;
    closed = true;
    try { socket.destroy(); } catch (e) { /* ignore */ }
    try { upstream.destroy(); } catch (e) { /* ignore */ }
  };

  upstream.on("connect", () => {
    // 原样转发初始升级请求（含 Sec-WebSocket-* 与子协议头）
    let raw = `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n`;
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      raw += `${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}\r\n`;
    }
    upstream.write(raw + "\r\n");
    if (head && head.length) upstream.write(head);
    socket.pipe(upstream);
    upstream.pipe(socket);
    socket.setNoDelay(true);
    upstream.setNoDelay(true);
  });
  upstream.on("error", closeBoth);
  socket.on("error", closeBoth);
  upstream.on("close", closeBoth);
  socket.on("close", closeBoth);
});

/* ── 启动 ─────────────────────────────────────────────────────── */

let serverClosed = false;

startRelay();

server.keepAliveTimeout = 65000;
server.headersTimeout = 70000;
server.requestTimeout = 0; // 大文件 / Range 下载不设请求超时

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[server] Alpine Web listening on http://0.0.0.0:${PORT}`);
  console.log(`[server] static root: ${ROOT}`);
  console.log(`[server] relay endpoint: ws(s)://<host>/relay`);
});

function shutdown(sig) {
  serverClosed = true;
  if (relayProc) { try { relayProc.kill("SIGTERM"); } catch (e) { /* ignore */ } }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
