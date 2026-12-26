#!/bin/sh
# Alpine Web 轻量系统初始化（由 /etc/inittab 的 sysinit 调用）
# 替代 OpenRC 的 sysinit/boot/default 阶段：只完成必须的挂载、9p 共享、DHCP 与系统信息代理，
# 让串口尽快进入登录 Shell。OpenRC 及其服务仍完整保留，需要时可手动使用（如 rc-service sshd start）。
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

mkdir -p /proc /sys /dev /run /tmp /mnt/host /dev/pts /dev/shm
mountpoint -q /proc 2>/dev/null || mount -t proc proc /proc
mountpoint -q /sys 2>/dev/null || mount -t sysfs sysfs /sys
mountpoint -q /dev 2>/dev/null || mount -t devtmpfs -o mode=0755 devtmpfs /dev
mountpoint -q /dev/pts 2>/dev/null || mount -t devpts devpts /dev/pts
mountpoint -q /dev/shm 2>/dev/null || mount -t tmpfs -o mode=1777,size=8m tmpfs /dev/shm
mountpoint -q /run 2>/dev/null || mount -t tmpfs -o mode=0755,size=16m tmpfs /run
mountpoint -q /tmp 2>/dev/null || mount -t tmpfs -o mode=1777,size=32m tmpfs /tmp

printf 'AW-BOOT services\n'
hostname alpine 2>/dev/null || true

# 9p 文件共享与 virtio 网卡模块（按依赖顺序）
for m in netfs 9pnet 9pnet_virtio 9p failover net_failover virtio_net; do
  modprobe "$m" 2>/dev/null || true
done

# 共享目录 /mnt/host（对应浏览器「文件」面板）
mountpoint -q /mnt/host || mount -t 9p -o trans=virtio,version=9p2000.L,rw,msize=131072,access=any host9p /mnt/host 2>/dev/null || true

# 网络：后台 DHCP；最多等 1.5 秒让地址就绪，不阻塞登录
ip link set lo up 2>/dev/null || true
if ip link show eth0 >/dev/null 2>&1; then
  ip link set eth0 up 2>/dev/null || true
  udhcpc -i eth0 -b -s /usr/share/udhcpc/default.script >/dev/null 2>&1 &
  i=0
  while [ $i -lt 15 ]; do
    ip -4 addr show eth0 2>/dev/null | grep -q 'inet ' && break
    sleep 0.1
    i=$((i + 1))
  done
fi

# 系统信息代理：每 2 秒把指标写入 /mnt/host/.aw-sysinfo
[ -x /usr/local/bin/aw-agent.sh ] && start-stop-daemon -S -b -x /usr/local/bin/aw-agent.sh >/dev/null 2>&1

printf 'AW-BOOT sysinit-done\n'
