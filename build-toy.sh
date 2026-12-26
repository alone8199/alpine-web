#!/usr/bin/env bash
# 构建哔哩哔哩 Toy 可用的纯静态打包产物
#   dist/alpine-web/          标准静态目录（入口 index.html）
#   dist/alpine-web-toy.zip   压缩包（顶层目录 alpine-web/）
#   dist/SHA256SUMS.txt       校验值
set -euo pipefail
cd "$(dirname "$0")"

OUT="dist/alpine-web"
ZIP="dist/alpine-web-toy.zip"

for f in index.html css/style.css js/app.js vendor/libv86.js vendor/v86.wasm \
         vendor/xterm/xterm.js vendor/xterm/xterm.css vendor/xterm/addon-fit.js \
         vendor/xterm/addon-search.js assets/seabios.bin assets/vgabios.bin \
         images/alpine.img images/vmlinuz-virt images/initramfs-virt; do
  [ -f "$f" ] || { echo "缺少文件: $f" >&2; exit 1; }
done

echo "[build-toy] 清理旧产物…"
rm -rf "$OUT" "$ZIP"
mkdir -p "$OUT/css" "$OUT/js" "$OUT/vendor/xterm" "$OUT/vendor/fonts" "$OUT/assets" "$OUT/images"

cp index.html "$OUT/"
cp css/style.css "$OUT/css/"
cp js/app.js "$OUT/js/"
cp vendor/libv86.js vendor/v86.wasm vendor/v86-fallback.wasm "$OUT/vendor/"
cp vendor/xterm/xterm.js vendor/xterm/xterm.css vendor/xterm/addon-fit.js vendor/xterm/addon-search.js "$OUT/vendor/xterm/"
cp vendor/fonts/* "$OUT/vendor/fonts/"
cp assets/seabios.bin assets/vgabios.bin "$OUT/assets/"
cp images/alpine.img images/vmlinuz-virt images/initramfs-virt "$OUT/images/"
cp docs/TOY.md "$OUT/README-TOY.md"

# 静态检查：入口与脚本里不允许出现本地绝对路径
if grep -nE '(/workspace|/root/|/home/|file://)' "$OUT/index.html" "$OUT/css/style.css" "$OUT/js/app.js" >/dev/null; then
  echo "[build-toy] 警告：发现可疑的本地绝对地址，请人工确认" >&2
  grep -nE '(/workspace|/root/|/home/|file://)' "$OUT/index.html" "$OUT/css/style.css" "$OUT/js/app.js" >&2 || true
fi

echo "[build-toy] 压缩 zip（可能需要数十秒）…"
( cd dist && zip -q -9 -r "alpine-web-toy.zip" alpine-web )

echo "[build-toy] 生成校验值…"
( cd dist && sha256sum $(cd alpine-web && find . -type f | sort | sed 's#^\./#alpine-web/#') > SHA256SUMS.txt && sha256sum alpine-web-toy.zip >> SHA256SUMS.txt )

echo
echo "[build-toy] 完成："
du -sh "$OUT" "$ZIP"
ls -lh "$ZIP"
