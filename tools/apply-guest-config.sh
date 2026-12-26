#!/usr/bin/env bash
# 将 tools/guest/ 下的轻量启动配置写入 guest rootfs 并重新生成 ext4 根盘镜像
# 用法：tools/apply-guest-config.sh <rootfs 目录>
set -euo pipefail
cd "$(dirname "$0")/.."
ROOTFS="${1:?请传入 rootfs 目录，例如 /path/to/rootfs}"

[ -d "$ROOTFS/etc" ] || { echo "不是有效的 rootfs: $ROOTFS" >&2; exit 1; }

install -m 0644 tools/guest/inittab "$ROOTFS/etc/inittab"
mkdir -p "$ROOTFS/usr/local/sbin"
install -m 0755 tools/guest/aw-sysinit.sh "$ROOTFS/usr/local/sbin/aw-sysinit.sh"
install -m 0755 tools/guest/aw-init /tmp/aw-init.build
chmod 0755 "$ROOTFS/usr/local/bin/aw-agent.sh" 2>/dev/null || true

python3 tools/build-initramfs.py "$ROOTFS" images/initramfs-virt

echo "[guest] 重新生成 images/alpine.img（320 MB ext4）…"
rm -f images/alpine.img
truncate -s 320M images/alpine.img
mke2fs -q -F -t ext4 -L alpine -d "$ROOTFS" images/alpine.img
stat -c "alpine.img: %s bytes" images/alpine.img
