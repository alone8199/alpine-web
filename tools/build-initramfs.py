#!/usr/bin/env python3
"""
构建 Alpine Web 极简 initramfs（无需 cpio 工具，直接输出 gzip 压缩的 newc cpio）。

用法：
    python3 tools/build-initramfs.py <rootfs 目录> <输出文件，默认 images/initramfs-virt>

内容仅包含：busybox + musl 动态库 + /init 脚本 + 挂载 ext4 所需的 5 个内核模块压缩包。
相比 Alpine 官方 initramfs（8.4 MB，运行 nlplug-findfs/mdev 探测），挂载根盘只需约 1–2 秒。
"""
import gzip
import os
import stat
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.dirname(HERE)
KVER = "7.3.11-0-virt"

MODULES = [
    "drivers/scsi/sd_mod.ko.gz",
    "lib/crc/crc16.ko.gz",
    "fs/mbcache.ko.gz",
    "fs/jbd2/jbd2.ko.gz",
    "fs/ext4/ext4.ko.gz",
]


def newc_entry(name, mode, data=b"", ino=0, nlink=1, rdev=(0, 0), mtime=0):
    name_b = name.encode() + b"\0"
    hdr = b"070701" + b"".join(
        f"{x:08x}".encode()
        for x in (
            ino, mode, 0, 0, nlink, mtime, len(data),
            0, 0, rdev[0], rdev[1], len(name_b), 0,
        )
    )
    out = hdr + name_b
    out += b"\0" * ((-len(out)) % 4)
    out += data
    out += b"\0" * ((-len(data)) % 4)
    return out


def main():
    rootfs = sys.argv[1] if len(sys.argv) > 1 else "/rootfs"
    out_path = sys.argv[2] if len(sys.argv) > 2 else os.path.join(PROJECT, "images", "initramfs-virt")
    rootfs = os.path.abspath(rootfs)
    kdir = os.path.join(rootfs, "lib", "modules", KVER)
    mtime = int(time.time())

    entries = []  # (name, mode, data, rdev, nlink)
    for d in ("bin", "lib", "lib/modules", "dev", "proc", "sys", "newroot", "tmp"):
        entries.append((d, stat.S_IFDIR | 0o755, b"", (0, 0), 2))
    entries.append(("init", stat.S_IFREG | 0o755, open(os.path.join(HERE, "guest", "aw-init"), "rb").read(), (0, 0), 1))
    entries.append(("bin/busybox", stat.S_IFREG | 0o755, open(os.path.join(rootfs, "bin", "busybox"), "rb").read(), (0, 0), 1))
    entries.append(("bin/sh", stat.S_IFLNK | 0o777, b"busybox", (0, 0), 1))
    entries.append(("lib/ld-musl-i386.so.1", stat.S_IFREG | 0o755,
                    open(os.path.join(rootfs, "lib", "ld-musl-i386.so.1"), "rb").read(), (0, 0), 1))
    entries.append(("dev/console", stat.S_IFCHR | 0o600, b"", (5, 1), 1))
    entries.append(("dev/null", stat.S_IFCHR | 0o666, b"", (1, 3), 1))

    found = 0
    for rel in MODULES:
        src = os.path.join(kdir, "kernel", rel)
        if not os.path.exists(src):
            sys.exit(f"缺少模块: {src}")
        raw = gzip.open(src, "rb").read()
        name = "lib/modules/" + os.path.basename(rel)[:-3]
        entries.append((name, stat.S_IFREG | 0o644, raw, (0, 0), 1))
        found += 1

    blob = b""
    for i, (name, mode, data, rdev, nlink) in enumerate(entries, start=1):
        blob += newc_entry(name, mode, data, ino=i, nlink=nlink, rdev=rdev, mtime=mtime)
    blob += newc_entry("TRAILER!!!", 0, b"", ino=0, nlink=1, mtime=0)

    data = gzip.compress(blob, compresslevel=9, mtime=0)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "wb") as f:
        f.write(data)
    print(f"[initramfs] {out_path}: {len(data)} bytes ({len(entries)} entries, {found} modules)")


if __name__ == "__main__":
    main()
