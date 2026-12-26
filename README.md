# Alpine Web

**在浏览器里运行的完整 Alpine Linux** — 真实 Linux 内核、真实 ext4 磁盘、真实的 apk 包管理器与网络，
由 WebAssembly（v86）驱动，不需要任何后端虚拟机。
针对 **哔哩哔哩 Toy（iframe / WebView 容器）** 做了完整的兼容、降级与打包。

<p align="center">
  <img src="docs/screenshot.png" alt="Alpine Web 桌面端界面" width="920">
</p>
<p align="center">
  <img src="docs/screenshot-mobile.png" alt="Alpine Web 移动端界面" width="260">
</p>

---

## 它是什么

不是把几个 wasm 玩具拼在一起的“模拟器”，而是一台**真机级别的 Linux 机器**被塞进了浏览器标签页：

| 能力 | 实现 |
| --- | --- |
| 处理器 | v86 0.5.504，x86 → WebAssembly 运行时 JIT（约 Pentium 4 指令集） |
| 内核 | Alpine 官方 `linux-virt` 7.3.11，`bzImage` 由 v86 直接引导（无需 bootloader） |
| 根文件系统 | 真实 ext4 磁盘镜像（320 MB 整盘，`root=/dev/sda`），`mke2fs -d` 填充 |
| 启动 | **极简 initramfs**（1.36 MB：BusyBox + `ld-musl-i386.so.1` + ext4/sd_mod 等 5 个模块）+ 自写 `/init` 与轻量 `aw-sysinit.sh`，不再等待 OpenRC 启动阶段；本地实测约 **8–10 秒**进入 Shell（旧方案 32–45 秒） |
| 发行版 | Alpine Linux 3.25.1 **x86 (i686)**，musl + BusyBox + OpenRC + apk |
| 终端 | 两套真实 tty：**tty1** 文本控制台（VGA 80×25，只读显示器）与 **ttyS0** 串口（xterm.js，115200 8n1），均自动登录 `root` |
| 网络 | virtio-net + wsproxy 中继。内置 [RootlessRelay](https://github.com/obegron/rootlessRelay)（用户态 TCP/IP 栈，**无需 root / TUN**），DHCP、DNS、TCP、UDP 全通 |
| 文件传输 | virtio-9p 共享目录：浏览器 ⇄ guest `/mnt/host` 双向传输；浏览器侧与 guest 的改动自动保存到 IndexedDB，刷新 / 重启后自动恢复 |
| 打包 | 纯静态站点，`./build-toy.sh` 一键生成 Toy 可用的 `alpine-web/` 目录与 zip |

预装软件：`busybox`、`OpenRC`、`apk-tools`、`openssh`（sshd 已安装但默认不启动，需要时 `rc-service sshd start`）、`python3`、`git`、`curl`、
`vim`、`nano`、`htop`、`tmux`、`bash`、`iproute2`、`e2fsprogs` 等；其余软件在 guest 里 `apk add` 实时安装（默认阿里云源）。

## 界面与功能

界面参考 **VS Code / GitHub Codespaces** 的桌面版布局与配色（Dark Modern：`#181818` 标题栏 / 活动栏 / 侧栏、`#1f1f1f` 工作区、`#007acc` 状态栏、`#cccccc` 文字，2–4 px 圆角与 1 px 边框），终端区为 WebVM / v86 式的纯黑全幅等宽终端；整体不使用渐变、发光或玻璃拟态，UI 字体走系统字体栈，只有终端与日志用等宽字体。明暗双主题（亮色为 VS Code Light 配色）。桌面端终端优先 + 右侧面板，移动端为底部弹层工作台 + 两行虚拟按键。

| 区域 | 说明 |
| --- | --- |
| 标题栏（35 px） | 扁平蓝色山形 Logo（与 favicon 一致）+ `Alpine Web` / `Alpine Linux 3.25.1 · i686 · v86`；状态指示（准备中 / 启动中 / 运行中 / 已暂停 / 已停止 / 启动失败）、网络状态（可用性 + 延迟，点击进入网络面板）；右侧图标按钮：截图、明暗主题、全屏 / 专注、帮助、设置 |
| 左侧活动栏（48 px） | **快捷 / 文件 / 网络 / 系统** 四个图标入口，选中项左侧 2 px 蓝条；再次点击当前项收起 / 展开侧栏；底部 `v86` 字样 |
| 终端区 | 顶部 35 px 标签栏（`终端` + `root@alpine · ttyS0 · 115200 8n1`，蓝色底线）+ 工具按钮：搜索、清屏、复制选区、粘贴；右侧「终端 / VGA」分段切换（tty1 只读文本控制台）；黑色终端全幅铺满，选区工具条、粘贴助手、xterm 搜索栏以浮层显示 |
| 侧栏（默认 300 px） | 可拖拽 280–520 px、双击复位；小号大写分组标题（如 `EXPLORER` 风格），面板内容为扁平列表行 / 1 px 分隔的键值表 / 输入框与低矮按钮，无卡片阴影；标题与副标题随标签变化。移动端在底部弹层内用标签条切换 |
| 状态栏（22 px，`#007acc`） | 暂停 / 继续、重启、MIPS / 内存 / 磁盘空闲 / 运行时长、持久化状态（`已存 N 个文件`，点击直达文件面板）、截图、工作台开关、折叠操作栏；移动端为操作行 + 虚拟按键两行 |
| 启动页（控制台风格） | 纯黑全幅等宽文本：`Alpine Web` 头部、当前阶段与百分比、2 px 进度条、五行 `[ok]/[..]/[ ]` 步骤清单（加载模拟器 → 内核与 initramfs → 挂载根文件系统 → 启动 9p 共享与网络 → 进入 Shell）、实时串口日志（有输出才显示）；失败时提供「重试 / 离线启动」 |
| 弹窗 | VS Code 式方角对话框（6 px 圆角 + 45 px 边框）：设置（含文件持久化开关与本机占用）、帮助、截图预览、新建文本、重命名 / 新建文件夹、导出 |

**快捷命令**：系统信息、磁盘与内存、网络信息、切换 apk 国内源、查看共享目录、安装常用工具、fastfetch、查看进程等预设，以及保存在本地的自定义命令（`localStorage`）。

**文件面板**：`/mnt/host` 浏览（面包屑 + 目录 / 文件图标）、上传（点击 / 拖拽）、新建文本、新建文件夹、重命名、下载、两步确认删除（首次点击变为「确认删除」，3.2 秒后自动复位）、按 guest 路径读取；顶部「本地持久化」状态条显示已存文件数与体积，可两步确认「清空」。

**网络面板**：显示 `eth0` IP、网关、DNS、中继地址与延迟、中继状态；「一键检查」依次执行网关 ping、DNS 解析、HTTPS 连通、`apk update`；可切换阿里云 / 清华大学 / 中科大镜像源并立即写入 `/etc/apk/repositories` 与刷新索引。

**会话稳定性**：暂停 / 继续 / 重启（销毁并重建 v86 实例，并从 IndexedDB 恢复共享目录）/ 全屏（被 iframe 拒绝时降级为专注模式）；页面切到后台自动暂停、返回自动恢复；中继断开顶部横幅提示并提供重试 / 切换网络 / 重启系统。

## 文件持久化（IndexedDB）

共享目录 `/mnt/host` 中的文件会自动保存到**本机浏览器的 IndexedDB**（库 `alpine-web-fs`，对象仓库 `nodes`，以路径为主键），刷新页面、关闭重开或点击「重启」后自动恢复；数据只留在当前浏览器，不上传服务器。可在「设置 → 文件持久化」关闭（关闭后仅本次会话有效，已有本地数据保留）。

| 能力 | 实现 |
| --- | --- |
| 自动同步 | 每 2.6 秒扫描 `/mnt/host`：新增、修改、删除、重命名同步到 IndexedDB；≤ 512 KB 的文件用 FNV-1a 指纹识别「同尺寸内容改写」 |
| 触发时机 | 启动完成后先把 IndexedDB 内容恢复到 `/mnt/host`，再开始扫描；重启前、页面隐藏（`visibilitychange`）与 `pagehide` 时强制全量扫描并写入 |
| 浏览器侧操作 | 上传、新建文本、新建文件夹、重命名、删除同时写 9p 与 IndexedDB；删除 / 重命名使用 `fs.Rename` 与递归 `fs.Unlink`（规避压缩版 `DeleteNode` 缺陷） |
| 配额 | 单文件 ≤ 64 MB，本地总量 ≤ 192 MB；超出或配额不足时在状态条与 Toast 提示，不影响本次会话使用 |
| 清空 | 文件面板「清空」（两步确认）同时删除 `/mnt/host` 内容与 IndexedDB 记录 |
| 不持久化的内容 | `/mnt/host` 以外的 guest 根盘仍是会话级（刷新恢复出厂镜像）；`.aw-*` 内部文件（系统信息）不保存 |

> 隐私模式下或容器禁止 IndexedDB 时，持久化会自动不可用（状态芯片显示「持久化不可用」），其余功能不受影响。

## 仓库说明

本仓库保存源码与构建脚本，**不包含**生成物：`dist/`（`./build-toy.sh` 产物）与 `images/alpine.img`（320 MB，超过 GitHub 单文件 100 MB 限制）。克隆后按下方「可复现的镜像构建要点」生成根盘镜像（并把 `vmlinuz-virt`、`initramfs-virt` 放入 `images/`），再运行 `./build-toy.sh` 即可得到完整的 Toy 打包产物。

## 快速开始

环境要求：**Python 3**（任意版本）、可选 **Node.js 18+**（用于本地联网中继）。不需要 Docker、不需要 root、不需要 `npm install`。

```bash
cd alpine-web

# 方式一：一键启动（静态服务器 :8080 + RootlessRelay 中继 :8086）
./start.sh
# 打开 http://localhost:8080

# 方式二：只启动静态服务器（本机网络连接本地中继 :8086，或离线）
python3 serve.py 8080

# 方式三：单端口部署（静态资源 + 同源内置中继 /relay，适合云沙箱 / 反向代理 / PaaS / 公网）
PORT=8080 node server.js

# 方式四：构建哔哩哔哩 Toy 打包产物（dist/alpine-web/ 与 dist/alpine-web-toy.zip）
./build-toy.sh
```

> **必须通过 HTTP(S) 访问**：页面用 `fetch` 加载 WASM / 内核 / 镜像，直接双击 `index.html`（`file://`）无法工作。
> `serve.py` 支持 HTTP Range 请求（v86 按需读取磁盘镜像所必需），静态托管也建议支持 Range 并配置 `application/wasm`。

### 启动之后

启动遮罩会在约 **8–12 秒**后消失进入 shell（本地实测 8–10 秒；首次需要下载约 20 MB 的 WASM、内核、initramfs 与按需读取的镜像块，公网耗时取决于带宽），进入 shell 后可直接输入：

```sh
uname -a                        # Linux alpine 7.3.11-0-virt ... i686 Linux
cat /etc/os-release
fastfetch                        # 需先 apk add --no-cache fastfetch
ip -4 addr show eth0             # 10.0.2.15/24
ping -c 2 10.0.2.2               # 网关
apk update && apk add htop
echo hi > /mnt/host/hi.txt       # 在「文件」里下载 /mnt/host/hi.txt；刷新页面后自动恢复
```

- 登录用户：`root`（tty1 / ttyS0 自动登录），root 密码：`alpine`；sshd 已安装但默认不启动，需要时在 guest 内执行 `rc-service sshd start`
- 共享目录 `/mnt/host` 的内容会自动保存到浏览器 IndexedDB（见上一节），刷新 / 重启后恢复；guest 根盘其他改动不持久化
- 终端焦点：点击终端输入送往 ttyS0；点击显示器后键盘输入送往 tty1
- 移动端：点底栏虚拟按键输入特殊键；长按终端约 0.4 秒后拖动可选中文本，松手弹出「复制 / 粘贴 / 取消」工具条

## 目录结构

```
alpine-web/
├── index.html                页面结构（顶栏 / 活动栏 / 终端卡片 / 工作台 / 状态栏 / 遮罩 / 弹窗）+ 内联 SVG 图标 + CSP meta
├── css/style.css             全部样式（暗/亮主题变量、卡片布局、活动栏、响应式、移动端虚拟键与底部弹层、选区层）
├── js/app.js                 应用逻辑（v86 生命周期、终端、面板、剪贴板、选区交互、设置、IndexedDB 文件持久化）
├── serve.py                  本地静态服务器（HTTP Range、MIME、COOP/COEP）
├── start.sh                  一键启动（静态服务 + 中继 :8086）
├── server.js                 单端口部署入口（静态资源 + 同源 /relay 中继转发，内部拉起 relay/relay.js）
├── build-toy.sh              打包脚本 → dist/alpine-web/、dist/alpine-web-toy.zip、dist/SHA256SUMS.txt
├── images/
│   ├── vmlinuz-virt          Alpine linux-virt 内核（bzImage）
│   ├── initramfs-virt        极简 initramfs（约 1.36 MB：BusyBox + musl 加载器 + ext4/sd_mod 等 5 个模块）
│   └── alpine.img            ext4 根文件系统镜像（320 MB，稀疏）
├── tools/
│   ├── apply-guest-config.sh 一键写入轻量启动配置并重建 initramfs 与 alpine.img
│   ├── build-initramfs.py    用 Python 生成 newc cpio + gzip 的极简 initramfs（无需 cpio / mkinitfs）
│   └── guest/
│       ├── aw-init           极简 /init：挂载 devtmpfs/proc/sys → 加载 ext4 模块 → 挂载 /dev/sda → switch_root
│       ├── aw-sysinit.sh     轻量系统初始化：挂载点、9p 共享目录、virtio-net 模块、DHCP、aw-agent
│       └── inittab           sysinit 指向 aw-sysinit.sh；ttyS0 / tty1 自动登录
├── vendor/
│   ├── libv86.js, v86.wasm, v86-fallback.wasm
│   ├── xterm/                xterm.js 6 + addon-fit + addon-search
│   └── fonts/                Inter / JetBrains Mono（含 OFL 许可证）
├── assets/                   seabios.bin, vgabios.bin
├── relay/                    RootlessRelay（relay.js、协议栈模块、内置 node_modules/ws、LICENSE）
├── docs/
│   ├── TOY.md                Toy 打包产物、接入要求、中继/镜像配置、降级策略、验收与已知限制
│   ├── toy-embed-example.html  宿主页 iframe 嵌入示例
│   ├── screenshot.png        桌面端截图
│   └── screenshot-mobile.png 移动端截图
└── README.md
```

运行 `./build-toy.sh` 后新增 `dist/alpine-web/`（纯静态目录，含 `README-TOY.md`）、`dist/alpine-web-toy.zip`（顶层目录 `alpine-web/`）与 `dist/SHA256SUMS.txt`。

## 网络与中继配置

中继地址在创建虚拟机时确定，修改后需「保存并重启」（重建 v86 实例）。模式：

| 模式 | 行为 |
| --- | --- |
| 自动（默认） | 依次尝试：① 同源 `ws(s)://<当前域名>/relay`（`server.js` / 自建反代）→ ② 本机 `localhost` 时用 `ws://localhost:8086/`（`start.sh`）→ ③ 公共中继 `wss://relay.widgetry.org/` |
| 自定义 | 任意兼容 v86 wsproxy 的 `ws(s)://` 地址（设置面板或网络面板填写） |
| 关闭 | 不连接中继，离线使用终端、文件与已缓存软件包 |

```bash
# 单独启动本地中继（start.sh 会自动启动它）；同一端口托管静态与 /relay 用 server.js
ENABLE_WSS=false WS_PORT=8086 RATE_LIMIT_KBPS=4096 MAX_CONNECTIONS_PER_IP=256 node relay/relay.js
PORT=8080 node server.js
```

> **公共中继说明**：`wss://relay.widgetry.org/` 是第三方免费服务，可用性不受控制（实测已出现证书过期 / 502）。纯静态托管下若中继不可用：
> guest 仍可正常启动与使用终端、文件面板、共享目录；顶部出现「网络中继连接中断」横幅，含 **重试 / 切换网络 / 重启系统**；网络面板显示原因与延迟失败状态，并每 25 秒自动巡检恢复。
> 生产使用请自建中继：`relay/` 是完整的 RootlessRelay，可部署到任意 Node.js + WSS 主机；`server.js` 可在单端口同时提供静态文件与 `/relay`（页面「自动」模式直接命中）。
>
> `start.sh` 还通过 `HOST_PORTS` 把宿主机 `:8080` 映射到网关：guest 里可直接 `wget http://10.0.2.2:8080/README.md` 读取本站文件。
> 公网暴露中继等于为访客提供网络出口，请用 `RATE_LIMIT_KBPS`、`MAX_CONNECTIONS_PER_IP` 限流并仅用于可信环境。

## apk 镜像源配置

镜像在 guest 的 `/etc/apk/repositories` 中配置，浏览器侧只保存“偏好”，启动完成后自动写入并 `apk update`：

| 键 | 名称 | 地址 |
| --- | --- | --- |
| `aliyun`（默认 / 内置镜像默认值） | 阿里云 | `https://mirrors.aliyun.com/alpine/v3.25` |
| `tuna` | 清华大学 | `https://mirrors.tuna.tsinghua.edu.cn/alpine/v3.25` |
| `ustc` | 中科大 | `https://mirrors.ustc.edu.cn/alpine/v3.25` |

- 切换入口：工作台「网络 → apk 镜像源」下拉 + 「应用并刷新索引」；「快捷 → 切换 apk 国内源」；「设置 → apk 镜像源」
- 写入命令为 `printf '%s/main\n%s/community\n' <base> <base> > /etc/apk/repositories`，随后执行 `apk update`，通过串口回显 + 标记行确认成功/失败并 Toast 提示
- `/etc/apk/repositories` 写入为 `main` 与 `community` 两行；修改镜像不需要重启虚拟机（设置里修改会在下次启动自动应用）

## 复制粘贴与选区设计

**复制/粘贴链路（都由 `js/app.js` 实现，终端始终是输入目的地，不会丢换行、不会重复输入）：**

1. 优先 `navigator.clipboard.writeText / readText`（安全上下文 + 有权限时，Toast 显示「已复制 / 已粘贴」）
2. 失败则降级为隐藏 `<textarea>` + `document.execCommand('copy' / 'paste')`（Toast 标注「兼容模式」）
3. `execCommand('paste')` 也失败（常见于 iframe / WebView）→ 弹出可见的**粘贴助手**输入框，用户长按/手动粘贴后点「发送到终端」，发送后自动把焦点还给终端
4. 复制仍失败时（极少数容器）→ 弹出导出/复制弹窗，文本可手动全选复制

- 桌面快捷键：`Ctrl/Cmd+C`（有选区时复制）、`Ctrl/Cmd+Shift+C`、`Ctrl/Cmd+V`、`Ctrl/Cmd+Shift+V`、`Ctrl/Cmd+Shift+A` 全选；在捕获阶段监听 `paste` 事件并 `preventDefault()`，粘贴只经 `term.paste()` 一次写入串口（不双重触发）；若 xterm 自己未处理 `Ctrl+V`，则在 `keydown` 补发一次并去重
- 右键菜单：复制、粘贴、全选、清屏、搜索、导出文本；选中文本后自动出现浮动工具条（复制 / 粘贴 / 取消；可在设置开启“选中即复制”）
- 粘贴内容经 `\r\n → \r` 归一化后通过 `term.paste()` 交给串口，不经过键盘布局；粘贴后把焦点恢复到 `.xterm-helper-textarea`

**选区高亮（左键拖动 & 移动端长按拖动）：**

- 不使用全局 `user-select:none`、不在全局 `mousedown` 上 `preventDefault`；xterm 自身 DOM 选区正常工作，高亮层 `.xterm-selection` 的 `selectionBackground` 暗色 `rgba(91,157,255,.42)` / 亮色 `rgba(37,99,235,.28)`，确保清晰可见且不被任何覆盖层压住
- 鼠标在终端内按住左键拖动 = 交给 xterm 原生选区；拖到终端边缘（上下 28 px）自动滚动并持续扩展选区；松开后弹选区工具条（不抢焦点）
- 触摸屏：不依赖 xterm 的触摸手势（其长按延迟 700 ms 且行为不稳定），自绘 `.touch-sel-layer`（位于 `.xterm-screen` 内、`pointer-events:none`、z-index 3）：轻触 420 ms 触发按词选中，继续拖动按单元格扩展，边缘自动滚动；高亮按行生成 `<i>` 方块，只在几何变化时重绘，无闪烁；单击空白取消并保持键盘不弹出（长按后 `blur` 辅助 textarea）
- 自定义拖拽（分栏调整、侧栏宽度）与终端选区互不干扰；侧栏/弹窗打开时终端不可选

## 移动端与响应式

- 断点 900 px：窄屏下工作台改为**底部弹层**（带遮罩、可滚动、关闭后恢复），终端占满主区；不出现横向滚动（`docSW == innerWidth` 在 390×844、390×520 下均验证）
- 底栏虚拟按键两行自适应换行：Esc / Tab / Ctrl / Alt / ↑ ↓ ← → / `-` `/` `|` `~` / Enter；Ctrl、Alt 为**粘滞修饰键**（点亮后下一次按键附带 `Ctrl-` / `Alt-` 并自动释放），Ctrl 也可与系统软键盘字母组合（如 Ctrl+C）
- 软键盘不遮挡输入：监听 `visualViewport` 实时写入 CSS 变量 `--app-height` / `--app-top` 并触发终端 `fit()`；弹层与弹窗 `position:fixed` 贴底并使用 `env(safe-area-inset-bottom)` 适配安全区
- 长按选择不弹系统键盘、轻触可滚动终端历史（`touch-action` 与手势区分阈值 9 px 才判定为拖动）
- 顶栏在窄屏自动收紧（900 px 以下隐藏截图 / 全屏按钮；≤ 480 px 品牌精简为「Alpine」并恢复「网络」芯片文字；≤ 350 px 只保留 Logo）；终端卡片标题条保留「终端 / VGA」分段切换

## 哔哩哔哩 Toy 兼容与打包

```bash
./build-toy.sh   # → dist/alpine-web/（约 192 MB）+ dist/alpine-web-toy.zip（约 88 MB）+ dist/SHA256SUMS.txt
```

- **纯静态**：零后端请求、无 Service Worker、无浏览器扩展、无 `eval` / 远程脚本；所有资源本地化，所有引用均为相对路径（地址不含 `/workspace`、`/root` 等本机绝对路径）
- **容器兼容**：不使用 `window.top`、`window.open`、`target=_blank`、`alert/confirm/prompt`；不自动下载、不自动跳转、不强制全屏（全屏被拒时进入专注模式）；桌面与移动视口均可；适配 `env(safe-area-inset-*)`
- **CSP**（`index.html` meta）：`default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' ws: wss:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'`
- **性能**：先渲染界面与启动卡片，下一帧再创建虚拟机；WASM / 镜像分块按需加载（1 MB Range）；默认内存 512 MB、VGA 8 MB；页面隐藏时自动暂停 VM 并停止统计与系统信息轮询，返回自动恢复；中继巡检 25 秒一次；VGA 仅在其视图可见时刷新
- **安全**：共享目录只开放 v86 9p 的 `/mnt/host`；文件面板路径经 `normalizeSharedPath` 归一化并拒绝 `..` 穿越，上传文件名白名单清洗、单文件 ≤ 64 MB；不收集任何用户数据、无 Cookie/统计、无硬编码密钥
- **平台受限时的降级**：见 [docs/TOY.md](docs/TOY.md) §4（剪贴板、全屏、下载、弹层、后台、断线）与 §2（sandbox / iframe allow 要求）

嵌入示例见 [docs/toy-embed-example.html](docs/toy-embed-example.html)。

## 性能与架构

```
┌────────────────────────────── 浏览器标签页 ──────────────────────────────┐
│  UI (index.html / css / js)                                              │
│   ├─ 顶栏 · 活动栏 · 终端卡片 · 工作台（快捷/文件/网络/系统）· 状态栏    │
│   ├─ 虚拟键（移动端）· 启动遮罩 · IndexedDB(alpine-web-fs)               │
│   ├─ #screenContainer ← v86 ScreenAdapter（tty1 文本控制台，只读显示）   │
│   └─ xterm.js ← serial0-output-byte ── serial0_send ── serial0-input     │
│                                                                          │
│  v86 (vendor/v86.wasm + libv86.js)  —  x86 CPU + 内存 + 设备模拟          │
│   ├─ bzimage: images/vmlinuz-virt   (Alpine linux-virt 7.3.11)           │
│   ├─ initrd : images/initramfs-virt (极简 1.36 MB：busybox + musl + ext4)│
│   ├─ hda    : images/alpine.img     (ext4 320 MB, HTTP Range 1 MB 分块)  │
│   ├─ 9p     : virtio-9p ←→ create_file / read_file（/mnt/host）          │
│   └─ NIC    : virtio-net ←→ WebSocket ←→ relay (RootlessRelay) ←→ 互联网  │
└──────────────────────────────────────────────────────────────────────────┘
```

**启动流程**：`v86.wasm` 就绪 → 加载 bzImage + 极简 initramfs → v86 option ROM 跳入内核 →
cmdline `rw root=/dev/sda rootfstype=ext4 console=ttyS0,115200 tsc=reliable nomodeset quiet loglevel=3 mitigations=off` →
极简 `/init` 挂载 devtmpfs/proc/sys、`insmod` ext4 / sd_mod / crc16 / mbcache / jbd2 → 挂载 `/dev/sda` → `switch_root` → BusyBox init 读取 `/etc/inittab` →
`aw-sysinit.sh`（挂载 devpts/shm/run/tmp、加载 9p 与 virtio_net 模块、挂载 `/mnt/host`、后台 `udhcpc` 最多等 1.5 s、启动 `aw-agent.sh`）→ `agetty --autologin root`（tty1 / ttyS0）→ shell。
OpenRC 及其脚本完整保留在镜像里，但不在启动路径上；需要时可在 guest 内手动 `rc-service <服务> start`。

**启动优化做了什么**：

| 优化 | 旧方案 | 新方案 |
| --- | --- | --- |
| initramfs | Alpine 官方 `mkinitfs` 产物约 8.4 MB，加载大量无关模块 | 自写 `tools/build-initramfs.py`：仅 BusyBox + musl 动态加载器 + 5 个必需模块，**1.36 MB** |
| init 阶段 | 官方 initramfs 脚本逐模块扫描、等待设备 | 极简 `/init` 直接 `insmod` 并挂载 `/dev/sda`，串口输出 `AW-BOOT init / rootfs` 标记 |
| 系统初始化 | OpenRC 依次启动 devfs/mdev/modules/hwclock/seedrng/syslog/networking/sshd/local（约 20 秒） | `aw-sysinit.sh` 只做必须的挂载、9p、DHCP（后台、最多等 1.5 s）与 `aw-agent`，SSH 需要时再手动启动 |
| 内核参数 | 默认详细日志、`console=tty0` 同时输出 | `quiet loglevel=3 mitigations=off console=ttyS0`，减少控制台与安全缓解开销 |
| 实测 | 首个 init 标记 5.7–6.2 s → 登录 38–39 s，booted 38.8–39.7 s | `aw-init` 3.8 s → 登录 8.2 s，booted 8.6–9.7 s |

**系统指标**：guest 内 `/usr/local/bin/aw-agent.sh`（由 `aw-sysinit.sh` 用 `start-stop-daemon` 后台启动）每 2 秒把 uptime、进程数、内存、磁盘、IP、网关、DNS、内核、负载写入 `/mnt/host/.aw-sysinfo`，浏览器用 `vm.read_file("/.aw-sysinfo")` 读取并更新状态栏/系统面板（该文件不参与持久化）；MIPS 取自 `vm.get_instruction_counter()`。

## 自定义与扩展

- **改虚拟机配置**：`js/app.js` 顶部 `CFG`（`memory`、`vgaMemory`、`diskSize`、`cmdline`、`publicRelay`、`localRelay`、`diskChunk`）；`diskSize` 必须等于 `alpine.img` 字节数
- **换镜像 / 内核**：替换 `images/` 下三个文件并同步 `CFG`；若镜像带分区表，将 `root=/dev/sda` 改为 `root=/dev/sda1`；v86 仅支持 32 位 x86
- **镜像源**：`MIRRORS` 对象（`js/app.js`）新增键即可出现在下拉中；默认值 `DEFAULT_SETTINGS.apkMirror`
- **中继**：替换 `CFG.publicRelay` / `CFG.localRelay`，或在网络面板填自定义地址；自建可用 `relay/relay.js` 或 `server.js`
- **设置存储**：`localStorage` 键 `alpine-web:settings:v1`（设置）、`alpine-web:shortcuts:v1`（自定义快捷命令）；不可用时静默降级为会话内生效
- **文件持久化**：IndexedDB 库 `alpine-web-fs` / 仓库 `nodes`（字段 `path`、`kind`、`data`、`size`、`sig`、`updatedAt`）；配额常量 `PERSIST_MAX_FILE` / `PERSIST_MAX_TOTAL` / `PERSIST_HASH_LIMIT` 位于 `js/app.js` 持久化小节；「设置 → 文件持久化」可关闭
- **改启动配置 / 重建镜像**：修改 `tools/guest/aw-init`、`aw-sysinit.sh` 或 `inittab` 后，对 guest rootfs 目录执行 `tools/apply-guest-config.sh <rootfs>`，会重新生成 `images/initramfs-virt` 与 `images/alpine.img`（需要宿主机有 `mke2fs` 与 Python 3）

## 已知限制

1. **公共中继不可用**：`wss://relay.widgetry.org/` 为第三方服务（实测证书过期）；Toy 纯静态部署无同源中继时联网不可用，但离线终端/文件/已缓存 apk 仍可用；推荐自建中继 + 自定义地址。
2. **9p 共享目录权限**：浏览器上传 / 导入的文件与通过「文件」面板新建的目录由浏览器侧（v86 fs）创建，owner=root、guest 可直接读写；但在 guest 终端里自行 `mkdir` 的子目录（owner 非 root、755）与 guest 创建的文件（644）受 v86 共享层限制，**guest 无法再次写入 / chmod**（`access=any` 等挂载选项无效）——需要编辑目录内文件时请先在文件面板新建文件夹，再进终端编辑。
3. **持久化范围**：只有 `/mnt/host`（以及浏览器里的 IndexedDB）在刷新 / 重启后保留；guest 根盘的其余改动（如 `apk add` 安装的软件、`/etc` 修改）仍是会话级，刷新即恢复出厂镜像。单文件上限 64 MB、本地总量 192 MB；清除浏览器站点数据会同时清空持久化文件；IndexedDB 不可用时自动降级为会话内文件。
4. **启动与 OpenRC**：为提速，启动阶段不再运行 OpenRC（`rc-update` 的服务不会自动启动），sshd 等需要时手动 `rc-service sshd start`；如需恢复传统启动，可把 `/etc/inittab` 的 `sysinit` 改回 `/sbin/openrc sysinit` 等行并重建镜像。
5. **速度**：apk 的 TLS 由模拟 CPU 解密，公网下载较慢（`apk update` 约 10 秒，`apk add` 视包大小数十秒）；宿主单核越强越快。
6. **重启**：v86 CPU 级复位会触发未实现的 `#GP`，因此“重启”是销毁并重建实例（恢复初始磁盘与网络配置，共享目录从 IndexedDB 恢复）。
7. **截图**：内置终端视口 PNG 截图（无用户手势时自动降级为打开预览弹窗）与终端文本导出；不依赖网页级截图 API。
8. **VGA 视图**：tty1 仅作只读文本显示器（点击可捕获键盘），主交互用 ttyS0 终端。

## 验证记录（本地无头 Chromium 自动化）

| 验收项 | 结果 |
| --- | --- |
| 界面布局（桌面 1440×900 / 移动 390×844 / 跨域 iframe 1200×760） | ✅ 无横向滚动（`docSW == innerWidth`），无溢出元素；活动栏、侧栏、蓝色状态栏、移动端底部弹层与标签条均正常 |
| 启动进入 Alpine shell | ✅ 本地 8.1–9.7 s（多次实测），跨域 iframe 内 8.9–9.7 s；旧方案 32–45 s |
| 文件持久化（刷新 / 重启 / 清空） | ✅ 上传、guest 追加、同尺寸改写（哈希检测）、guest 新建、UI 新建文件夹 / 文本 / 重命名 / 两步删除均同步 IndexedDB；刷新后恢复（启动 9.0 s）；重启后仍恢复；清空后 guest 与 IndexedDB 均为空，再次刷新仍为空 |
| `ip` / `ping 10.0.2.2` / `apk update` / fastfetch | ✅ 10.0.2.15/24、ping 网关通过、`apk update` 约 10 s、`apk add --no-cache fastfetch` 后正常输出 |
| 界面交互 | ✅ 活动栏切换 / 收起、持久化状态跳转文件面板、侧栏拖宽 300→383 与双击复位 300、明暗主题与终端配色同步、设置新增持久化开关与占用、搜索、截图、暂停、折叠操作栏 |
| 复制粘贴 + 选区 | ✅ 桌面拖动选区 75 字符高亮与工具条、clipboard 复制、`Ctrl+Shift+C`、粘贴执行；iframe 内 `execCommand` + 粘贴助手；移动端长按自绘高亮 44 字符与一键复制 / 粘贴 |
| 虚拟按键输入命令 | ✅ Esc/Tab/^C/方向键/符号/回车序列核对；粘滞 Ctrl + 软键盘字母；粘贴键 + 回车执行命令 |
| 中继失败提示 + 重试 | ✅ 自定义不可用地址：网络芯片变红、面板「无法连接」、横幅含重试 / 切换 / 重启；切回自动后 8.1 s 恢复并 ping 通过 |
| 附加功能 | ✅ 自定义快捷命令增删并本地保存、文本导入、拖拽上传、复制链接 / 运行状态、导出终端文本、帮助、全屏 / 专注、后台自动暂停与恢复 |
| CSP / 运行错误 | ✅ 无 CSP 告警、无 `pageerror` / console error |

## 技术栈与许可

- [v86](https://github.com/copy/v86) — BSD-2-Clause（`vendor/libv86.js`、`v86*.wasm`、`assets/*.bin`）
- [Alpine Linux](https://alpinelinux.org) — 各软件包遵循各自许可（GPL/MIT/BSD 等）
- [xterm.js](https://xtermjs.org) — MIT（`vendor/xterm/` 含 `@xterm/addon-fit`、`@xterm/addon-search`）
- [RootlessRelay](https://github.com/obegron/rootlessRelay) — MIT（`relay/`，依赖 `ws` 为 MIT）
- 字体：JetBrains Mono、Inter — SIL Open Font License 1.1（`vendor/fonts/LICENSE-*.txt`）

本项目自身的 HTML / CSS / JS / Python / Shell 代码可自由使用与修改。

### 可复现的镜像构建要点

1. 解压 `alpine-minirootfs-3.25.1-x86.tar.gz`，写入 `/etc/apk/arch = x86`，添加 `v3.25/main` 与 `v3.25/community`（阿里云源）
2. `apk add alpine-base linux-virt mkinitfs agetty alpine-conf linux-firmware-none openssh openssh-keygen curl nano vim htop tmux bash git python3 iproute2 e2fsprogs ncurses-terminfo-base`
3. 配置 network/interfaces（DHCP）、`/etc/modules`、root 密码、`ssh-keygen -A` 预生成主机密钥，准备 `aw-agent.sh`（系统信息代理）
4. 用本仓库 `tools/apply-guest-config.sh <rootfs>` 写入轻量启动配置：安装 `tools/guest/inittab` 与 `tools/guest/aw-sysinit.sh`，用 `tools/build-initramfs.py` 生成 `images/initramfs-virt`（BusyBox + `ld-musl-i386.so.1` + sd_mod/crc16/mbcache/jbd2/ext4 模块 + 极简 `/init`，gzip newc cpio，约 1.36 MB）
5. 同一脚本用 `truncate -s 320M images/alpine.img && mke2fs -q -F -t ext4 -L alpine -d rootfs images/alpine.img` 重新生成根盘；旧的 `mkinitfs` initramfs 不再使用
