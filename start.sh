#!/usr/bin/env bash
# Alpine Web 一键启动：静态服务器 (:8080) + RootlessRelay 中继 (:8086)
set -euo pipefail
cd "$(dirname "$0")"

PORT="${PORT:-8080}"
RELAY_PORT="${RELAY_PORT:-8086}"
RELAY_PID=""

cleanup() {
  if [ -n "$RELAY_PID" ] && kill -0 "$RELAY_PID" 2>/dev/null; then
    kill "$RELAY_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

if command -v node >/dev/null 2>&1; then
  if timeout 1 bash -c "echo > /dev/tcp/127.0.0.1/${RELAY_PORT}" 2>/dev/null; then
    echo "[start] 中继端口 ${RELAY_PORT} 已被占用，跳过启动 relay"
  else
    echo "[start] 启动 RootlessRelay 中继 → ws://localhost:${RELAY_PORT}（日志: ${TMPDIR:-/tmp}/alpine-web-relay.log）"
    ENABLE_WSS=false \
    WS_PORT="${RELAY_PORT}" \
    ADMIN_PORT="${ADMIN_PORT:-18001}" \
    PROXY_PORT="${PROXY_PORT:-18080}" \
    HOST_PORTS="${PORT}:${PORT}" \
    MAX_CONNECTIONS_PER_IP="${MAX_CONNECTIONS_PER_IP:-16}" \
    TCP_WINDOW_SIZE="${TCP_WINDOW_SIZE:-65535}" \
    RATE_LIMIT_KBPS="${RATE_LIMIT_KBPS:-4096}" \
    TCP_PACING_MODE="${TCP_PACING_MODE:-off}" \
    TCP_SEND_BURST_SEGMENTS="${TCP_SEND_BURST_SEGMENTS:-32}" \
    TCP_SEND_BURST_MAX_SEGMENTS="${TCP_SEND_BURST_MAX_SEGMENTS:-64}" \
    TCP_SEND_BURST_INTERVAL_MS="${TCP_SEND_BURST_INTERVAL_MS:-0}" \
      node relay/relay.js > "${TMPDIR:-/tmp}/alpine-web-relay.log" 2>&1 &
    RELAY_PID=$!
    sleep 0.5
  fi
else
  echo "[start] 未检测到 node，跳过中继（虚拟机将离线运行，仍可通过公共中继联网）"
fi

echo "[start] Alpine Web: http://localhost:${PORT}"
exec python3 serve.py "${PORT}" .
