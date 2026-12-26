#!/usr/bin/env python3
"""
Alpine Web - 本地开发服务器
支持 HTTP Range 请求（v86 异步按需加载磁盘镜像必需）、正确 MIME 类型与 no-cache。

用法:
    python3 serve.py            # http://localhost:8080
    python3 serve.py 9000       # 指定端口
    python3 serve.py 9000 .     # 指定端口与目录
"""
import os
import re
import sys
import mimetypes
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.abspath(sys.argv[2] if len(sys.argv) > 2 else os.path.dirname(os.path.abspath(__file__)))

MIME = {
    ".html": "text/html; charset=utf-8",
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
    ".ico": "image/x-icon",
    ".txt": "text/plain; charset=utf-8",
    ".md": "text/plain; charset=utf-8",
}


def guess_type(path: str) -> str:
    ext = os.path.splitext(path)[1].lower()
    if ext in MIME:
        return MIME[ext]
    return mimetypes.guess_type(path)[0] or "application/octet-stream"


def cache_control_for(full: str) -> str:
    top = os.path.relpath(full, ROOT).split(os.sep)[0]
    if top in ("images", "vendor", "assets"):
        return "public, max-age=86400"
    return "no-cache"


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        sys.stderr.write("[serve] %s %s\n" % (self.address_string(), fmt % args))

    def _resolve(self):
        path = self.path.split("?", 1)[0]
        path = re.sub(r"/+", "/", path)
        rel = os.path.normpath(path).lstrip("/")
        if rel in ("", "."):
            rel = "index.html"
        full = os.path.abspath(os.path.join(ROOT, rel))
        if not (full == ROOT or full.startswith(ROOT + os.sep)):
            return None
        if os.path.isdir(full):
            full = os.path.join(full, "index.html")
        return full

    def _send_headers(self, status, ctype, extra=None, cache="no-cache"):
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Cache-Control", cache)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "credentialless")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()

    def do_HEAD(self):
        self._serve(head=True)

    def do_GET(self):
        self._serve(head=False)

    def _serve(self, head: bool):
        full = self._resolve()
        if full is None or not os.path.isfile(full):
            body = b"404 not found\n"
            self._send_headers(404, "text/plain; charset=utf-8", {"Content-Length": str(len(body))})
            if not head:
                self.wfile.write(body)
            return

        size = os.path.getsize(full)
        ctype = guess_type(full)
        rng = self.headers.get("Range")
        start, end = 0, size - 1
        status = 200
        if rng:
            m = re.match(r"bytes=(\d*)-(\d*)$", rng.strip())
            if m and (m.group(1) or m.group(2)):
                if m.group(1) == "":
                    n = int(m.group(2))
                    start, end = max(0, size - n), size - 1
                else:
                    start = int(m.group(1))
                    end = int(m.group(2)) if m.group(2) else size - 1
                end = min(end, size - 1)
                if start > end or start >= size:
                    self._send_headers(416, "text/plain", {"Content-Range": f"bytes */{size}"})
                    return
                status = 206
        length = end - start + 1
        extra = {"Content-Length": str(length)}
        if status == 206:
            extra["Content-Range"] = f"bytes {start}-{end}/{size}"
        self._send_headers(status, ctype, extra, cache_control_for(full))
        if head:
            return
        try:
            with open(full, "rb") as f:
                f.seek(start)
                remaining = length
                while remaining > 0:
                    chunk = f.read(min(262144, remaining))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    remaining -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    srv = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    print(f"Alpine Web dev server: http://localhost:{port}  (root: {ROOT})", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
