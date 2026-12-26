# 部署到哔哩哔哩 Toy（B 站 Toy）— 打包与接入说明

Alpine Web 是**纯静态站点**，不依赖任何后端、Service Worker 或浏览器扩展，可直接放入 B 站 Toy 的静态托管 / iframe / WebView 容器中运行。

## 1. 打包产物

在项目根目录执行：

```bash
./build-toy.sh
```

生成：

| 产物 | 说明 |
| --- | --- |
| `dist/alpine-web/` | 标准静态目录，入口为 `index.html`（所有引用均为相对路径） |
| `dist/alpine-web-toy.zip` | 上述目录的压缩包（保留 `alpine-web/` 顶层目录，解压即用） |
| `dist/SHA256SUMS.txt` | 文件校验值 |

静态目录内容（约 192 MB，主要是 Alpine 根盘镜像；zip 约 88 MB）：

```
alpine-web/
├── index.html                 # 唯一入口（含 CSP meta、SVG 图标、全部界面结构）
├── css/style.css              # 明/暗双主题、活动栏 + 卡片布局、响应式、移动端底部弹层与虚拟按键
├── js/app.js                  # 应用逻辑（启动、终端、面板、剪贴板、选区、设置、IndexedDB 文件持久化）
├── assets/{seabios,vgabios}.bin
├── images/alpine.img          # Alpine Linux 3.25.1 i686 根盘（ext4，320 MB，稀疏）
├── images/vmlinuz-virt        # Alpine linux-virt 7.3.11 内核
├── images/initramfs-virt      # 极简 initramfs（约 1.36 MB：BusyBox + musl 加载器 + ext4/sd_mod 等 5 个模块）
├── vendor/libv86.js, v86.wasm, v86-fallback.wasm
├── vendor/xterm/*             # xterm.js 6 + fit / search addon
├── vendor/fonts/*             # Inter / JetBrains Mono（本地字体）
└── README-TOY.md              # 本说明
```

> 不要直接双击 `index.html`（`file://`）打开：页面用 `fetch` / Range 读取 WASM、内核与磁盘镜像，必须通过 HTTP(S) 访问。

## 2. 平台接入要求

| 项目 | 要求 / 说明 |
| --- | --- |
| 静态托管 | 支持 HTTP(S) 即可；**强烈建议支持 `Range` 请求**（v86 按 1 MB 分块按需读取 320 MB 磁盘镜像，主流 CDN / 对象存储均支持） |
| 入口 | `index.html` |
| 缓存头（建议） | `images/`、`vendor/`、`assets/`：`Cache-Control: public, max-age=86400`；`index.html`：`no-cache` |
| iframe | 允许 `allow="fullscreen"` 时启用原生全屏；不允许时自动降级为 **专注模式（Zen）**，不依赖全屏权限 |
| sandbox（若使用） | 至少允许 `allow-scripts allow-same-origin allow-downloads`；不要禁用 WebAssembly 与 WebSocket。`allow-same-origin` 缺失时 `localStorage` 读写会被降级忽略（设置不持久化），IndexedDB 也不可用（文件持久化自动关闭，状态芯片显示「持久化不可用」），终端、联网与文件面板仍可正常使用（文件仅本次会话存在） |
| 存储 | 共享目录 `/mnt/host` 自动保存到本机 IndexedDB（库 `alpine-web-fs`，单文件 ≤ 64 MB、总量 ≤ 192 MB，仅本地、不上传）；不需要时可在「设置 → 文件持久化」关闭。清除站点数据会清空已保存文件 |
| 网络 | 需要允许 `ws:` / `wss:` 出站（自定义中继、公共中继）；若平台完全禁止 WebSocket，可在「设置 → 中继模式 → 关闭网络」离线运行，或直接忽略横幅继续使用本地终端与 apk 镜像缓存 |
| 弹窗 | 不使用 `alert / confirm / prompt`；不使用 `window.top`、`window.open`、`target=_blank`；不自动下载、不自动跳转 |
| 剪贴板 | 不强制依赖 Clipboard API；权限被 iframe / WebView 限制时自动降级（见 §4） |

示例嵌入页见 `docs/toy-embed-example.html`（宿主页与 `alpine-web/` 同域或跨域均可）。

## 3. 网络（中继）配置

启动时「自动」模式按以下顺序选择中继：

1. 探测同源 `ws(s)://<当前域名>/relay`（用 `server.js` / 自建反代部署时可用）→ 成功则使用；
2. 本机 `localhost` / `127.0.0.1` 开发时 → `ws://localhost:8086/`（`./start.sh`）；
3. 其他纯静态部署 → 回退到公共中继 `wss://relay.widgetry.org/`。

> **注意**：公共中继是第三方免费服务，可用性不受本项目控制（可能出现证书过期 / 503）。纯静态托管下若中继不可用：
> - 启动后可正常使用终端、文件面板、共享目录与离线功能；
> - 顶部会持续显示「网络中继连接中断」横幅，提供 **重试 / 切换网络 / 重启系统**；
> - 在「网络」面板可改为 **自定义中继**（任意兼容 v86 wsproxy 的 `ws(s)://` 地址）；
> - 官方 `relay/` 目录是完整的 RootlessRelay，可部署到任意 Node.js + WSS 主机；`server.js` 可在单端口同时托管静态文件与 `/relay`（推荐自托管时使用）。

guest 网络使用说明：`/etc/apk/repositories` 默认已使用**阿里云镜像**，无需联网即可完成别的工作时请放心离线；网络恢复后 `apk update` 即可安装软件。

## 4. 容器受限时的降级策略

| 受限场景 | 自动降级方式 |
| --- | --- |
| `navigator.clipboard` 不可用或被 iframe 权限策略拒绝 | **复制**：隐藏 textarea + `document.execCommand('copy')`（提示「兼容模式」）；仍失败则弹出可手动复制的导出弹窗。**粘贴**：`execCommand('paste')` → 失败则显示可见的「粘贴助手」输入框，长按/粘贴文本后点「发送到终端」 |
| 全屏 API 被拒绝 | 进入专注模式（隐藏顶栏/底栏/侧栏，右上角「退出专注」或 `Esc` 退出） |
| `<a download>` 被拦截 | 文件名点击始终打开「导出」弹窗，可一键复制文本或 Base64 |
| 页面内禁止新窗口 | 所有外链仅作为文字显示；不自动打开任何地址 |
| 移动端软键盘顶起视口 | 监听 `visualViewport` 实时更新 `--app-height`，终端自动 `fit()`；底部弹层/弹窗采用 `position:fixed` 贴底 + `env(safe-area-inset-bottom)` |
| 页面切到后台 | 默认自动 `vm.stop()` 暂停（可在设置关闭），返回页面自动恢复并提示 |
| 网络断线 | 顶部横幅 + 网络面板状态（红点），25 秒巡检自动探测恢复 |
| IndexedDB 不可用（隐私模式 / 沙箱禁用存储） | 文件持久化自动关闭并在状态栏芯片提示，文件面板与终端仍可用，文件仅本次会话存在 |

## 5. 性能与体积

- **启动**：极简 initramfs（1.36 MB）+ 轻量 `aw-sysinit.sh`（只做挂载、9p、后台 DHCP 与系统信息代理），本地实测 **8–10 秒**进入 Shell（旧 OpenRC 方案 32–45 秒）；启动页为控制台风格（步骤清单 `[ok]/[..]` + 实时串口日志）；
- **首屏优先**：先渲染界面与控制台启动页，下一帧才解析中继并创建虚拟机；
- **分块读取**：磁盘镜像以 `1 MB` 分块按 Range 预取，不必等待整盘下载；
- **默认内存 512 MB**（v86 `memory_size`），VGA 8 MB；
- **后台节流**：标签页隐藏时暂停 VM、统计与系统信息轮询；中继巡检 25 秒一次；终端未处于前台视图时不刷新 VGA 画布；持久化扫描 2.6 秒一次，仅对新增 / 变化文件写 IndexedDB（≤ 512 KB 用内容指纹判断同尺寸改写）；
- **交互**：终端输出批量刷新（每帧一次），面板 DOM 按需更新；触摸选区高亮只在几何变化时重绘，无闪烁。

## 6. 安全与合规

- 内置严格 CSP（`index.html` meta）：`script-src 'self' 'wasm-unsafe-eval'`，无 `unsafe-eval`、无内联脚本、无远程脚本；`object-src 'none'`；`base-uri 'self'`；`connect-src 'self' ws: wss:`；`worker-src 'self' blob:`（v86 解压 worker）。
- 不使用 `eval` / `new Function` / 远程 CDN / 统计脚本 / Cookie；不收集任何用户数据；无硬编码密钥。
- 共享目录仅限 v86 9p 的 `/mnt/host`；文件面板所有路径先经 `normalizeSharedPath` 归一化并拒绝 `..` 穿越，上传文件名经白名单清洗，单文件限制 64 MB；导出路径同样校验。
- 平台注入更严格 CSP 时，至少需放行：`'wasm-unsafe-eval'`、`blob:`（worker/图片）、`ws: wss:`（中继）、`'unsafe-inline'`（xterm 的行内样式与动态高亮）。

## 7. 验收对照（本地自动化实测）

| # | 验收项 | 结果 |
| --- | --- | --- |
| 1 | 桌面 1440×900 / 移动 390×844 及跨域 iframe 内显示正常，无横向滚动 | ✅ `docSW == innerWidth`；活动栏 / 终端卡片 / 可折叠工作台 / 状态栏；移动端底栏两行虚拟按键、工作台为底部弹层 |
| 2 | 启动进入 Alpine Shell | ✅ 本地 8.1–9.7 s，跨域 iframe 内 8.9–9.7 s（旧 OpenRC 方案 32–45 s） |
| 3 | `ip a` / `ping 10.0.2.2` / `apk update` | ✅ `ip -4 addr show eth0` 见 10.0.2.15/24，ping 网关通过，apk update 约 9–11 s |
| 4 | 安装并运行 fastfetch | ✅ `apk add --no-cache fastfetch` + `fastfetch` 正常输出（阿里云源） |
| 5 | 虚拟按键在移动端输入命令 | ✅ Esc/Tab/^C/方向键/符号/回车序列逐一核对；Ctrl 粘滞 + 软键盘字母可用；粘贴键 + 回车可执行命令 |
| 6 | 文件面板查看 `/mnt/host` | ✅ 面包屑显示 `/mnt/host`，列表、子目录、上传、拖拽上传、文本导入、新建文件夹、重命名、删除（两步确认）、下载 / 导出均可 |
| 7 | 中继异常有明确提示与重试 | ✅ 指向不可用中继：网络芯片变红、面板「无法连接」、顶部横幅含重试/切换/重启；重试提示失败；切回自动后 8.1 s 恢复并 ping 通过 |
| 8 | 桌面复制/粘贴；移动端一键复制/粘贴；权限受限降级 | ✅ 桌面 clipboard API；iframe 内自动降级 `execCommand` 复制 + 粘贴助手；移动端选区工具一键复制/粘贴；`Ctrl/⌘+V` 事件只输入一次 |
| 9 | 左键拖动选区高亮正常、不被遮挡、不闪烁、可复制 | ✅ 16 个 2x 截图与 DOM 实测：`.xterm-selection` 高亮层可见，`selTools` 显示，复制内容与选区一致；移动端长按 420 ms 后拖动自绘高亮层 |
| 10 | 文件持久化（刷新 / 重启 / 清空） | ✅ 上传、guest 追加、同尺寸改写、guest 新建、UI 新建 / 重命名 / 删除均同步 IndexedDB；刷新与重启后自动恢复；两步确认清空后 guest 与 IndexedDB 均为空 |
| 11 | 打包产物符合 Toy 静态要求 | ✅ `dist/alpine-web/` 全相对路径、无绝对路径、无 SW/扩展、无新窗口/弹窗，见 §1–§6 |

## 8. 已知限制

1. **公共中继**：`wss://relay.widgetry.org/` 为第三方服务，可能不可用；生产使用请自建中继（`relay/` 或 `server.js`）。
2. **9p 共享目录权限**：浏览器上传 / 导入的文件与文件面板新建的目录 owner=root，guest 可直接读写；但 guest 终端里自行 `mkdir` 的子目录（755、owner 非 root）与 guest 自建文件（644）受 v86 共享层限制，guest 无法再次写入或 chmod——请先在文件面板新建文件夹 / 文件，再进终端编辑。
3. **持久化范围**：只有 `/mnt/host` 保存到本机 IndexedDB，刷新 / 重启后恢复；guest 根盘的其余改动（`apk add` 安装的软件、`/etc` 修改等）仍是会话级，刷新即恢复出厂镜像。单文件上限 64 MB、总量 192 MB；清除站点数据会清空持久化文件。
4. **OpenRC 不随启动运行**：为把启动压到 10 秒内，默认由 `/usr/local/sbin/aw-sysinit.sh` 完成最小初始化，`rc-update` 的服务不会自动启动；需要 sshd 等请在 guest 内手动 `rc-service sshd start`。
5. **截图**：提供终端视口 PNG 截图与终端文本导出；网页级整页截图依赖平台/浏览器能力，未内置。
6. **VGA 视图**：tty1 仅作为只读文本显示器查看（点击可捕获键盘），主交互请使用 ttyS0 终端视图。
