/* ═══════════════════════════════════════════════════════════════
   Alpine Web — 应用逻辑
   v86 (x86→WASM) + Alpine Linux 3.25 (i686) + xterm.js + 9p + RootlessRelay
   ─ 终端为主界面 · 工作台侧栏（快捷/文件/网络/系统）· 明暗主题
   ─ 健壮的复制粘贴与选区交互 · 移动端虚拟键 · 哔哩哔哩 Toy 兼容
   ═══════════════════════════════════════════════════════════════ */
(() => {
  "use strict";

  /* ── 常量与工具 ─────────────────────────────────────── */
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  const CFG = {
    memory: 512 * 1024 * 1024,
    vgaMemory: 8 * 1024 * 1024,
    diskSize: 320 * 1024 * 1024,
    cmdline: "rw root=/dev/sda rootfstype=ext4 console=ttyS0,115200 tsc=reliable nomodeset quiet loglevel=3 mitigations=off",
    publicRelay: "wss://relay.widgetry.org/",
    localRelay: "ws://localhost:8086/",
    diskChunk: 1024 * 1024,
    storeKey: "alpine-web:settings:v1",
    shortcutsKey: "alpine-web:shortcuts:v1",
  };

  const TERM_THEMES = {
    dark: {
      background: "#000000", foreground: "#d4d4d4", cursor: "#ffffff", cursorAccent: "#000000",
      selectionBackground: "rgba(38,79,120,.95)",
      black: "#000000", red: "#cd3131", green: "#0dbc79", yellow: "#e5e510",
      blue: "#2472c8", magenta: "#bc3fbc", cyan: "#11a8cd", white: "#e5e5e5",
      brightBlack: "#666666", brightRed: "#f14c4c", brightGreen: "#23d18b", brightYellow: "#f5f543",
      brightBlue: "#3b8eea", brightMagenta: "#d670d6", brightCyan: "#29b8db", brightWhite: "#e5e5e5",
    },
    light: {
      background: "#ffffff", foreground: "#333333", cursor: "#333333", cursorAccent: "#ffffff",
      selectionBackground: "rgba(173,214,255,.9)",
      black: "#000000", red: "#cd3131", green: "#00bc00", yellow: "#949800",
      blue: "#0451a5", magenta: "#bc05bc", cyan: "#0598bc", white: "#555555",
      brightBlack: "#666666", brightRed: "#cd3131", brightGreen: "#14ce14", brightYellow: "#b5ba00",
      brightBlue: "#0451a5", brightMagenta: "#bc05bc", brightCyan: "#0598bc", brightWhite: "#a5a5a5",
    },
  };

  const MIRRORS = {
    aliyun: { name: "阿里云", base: "https://mirrors.aliyun.com/alpine/v3.25" },
    tuna: { name: "清华大学", base: "https://mirrors.tuna.tsinghua.edu.cn/alpine/v3.25" },
    ustc: { name: "中科大", base: "https://mirrors.ustc.edu.cn/alpine/v3.25" },
  };

  const DEFAULT_SETTINGS = {
    theme: "dark",
    fontSize: 13,
    netMode: "auto",
    customRelay: "",
    apkMirror: "aliyun",
    autoStart: true,
    autoCopy: false,
    pauseOnHidden: true,
    persistFiles: true,
    view: "term",
    sidebar: null,
    sidebarWidth: 300,
    dockCollapsed: false,
    tab: "quick",
  };

  const isLocalHost = () =>
    ["localhost", "127.0.0.1", "::1", "[::1]"].includes(location.hostname) || location.protocol === "file:";
  const isMobileLayout = () => window.matchMedia("(max-width: 900px)").matches;
  const isEditable = (t) => !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /* 同源内置中继：由 server.js 在同一端口以 /relay 提供（跟随页面 sharecode 等查询参数） */
  function sameOriginRelay() {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    return proto + "//" + location.host + "/relay" + (location.search || "");
  }
  const isSameOriginRelay = (url) => {
    try {
      const u = new URL(url);
      return u.host === location.host && (u.pathname === "/relay" || u.pathname === "/relay/" || u.pathname === "/ws");
    } catch (e) { return false; }
  };

  const stripAnsi = (s) => s
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
    .replace(/\x1b[()][A-Za-z0-9]/g, "")
    .replace(/\x1b[@-Z\\-_]/g, "");
  const stripForMatch = (s) => stripAnsi(s).replace(/\r/g, "");

  const fmtBytes = (n) => {
    if (!Number.isFinite(n)) return "—";
    if (n < 1024) return n + " B";
    if (n < 1048576) return (n / 1024).toFixed(1) + " KB";
    if (n < 1073741824) return (n / 1048576).toFixed(1) + " MB";
    return (n / 1073741824).toFixed(2) + " GB";
  };
  const fmtClock = (sec) => {
    sec = Math.max(0, Math.floor(sec || 0));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const p = (x) => String(x).padStart(2, "0");
    return h > 0 ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
  };

  /* ── DOM 引用 ───────────────────────────────────────── */
  const el = {};
  const IDS = [
    "app", "statusPill", "statusText", "netChip", "netChipText", "metricMips", "metricMem", "metricDisk", "metricUptime",
    "btnShot", "btnTheme", "themeIcon", "btnFullscreen", "btnSettingsTop", "btnSidebarTop",
    "netBanner", "netBannerTitle", "netBannerDetail", "bannerRetry", "bannerSwitch", "bannerRestart", "bannerClose",
    "main", "stage", "termPane", "screenPane", "termWrap", "terminal", "screenContainer", "screenWrap", "screenHint",
    "btnSearch", "btnClear", "btnCopyTool", "btnPasteTool",
    "termSearch", "searchInput", "searchCount", "searchPrev", "searchNext", "searchClose",
    "selTools", "selCount", "selCopy", "selPaste", "pasteHelper", "pasteHelperInput", "pasteHelperSend", "pasteHelperCancel",
    "sidebar", "sidebarResizer", "sidebarBackdrop", "btnSidebarClose", "sideTabs", "tabNetDot", "quickList", "quickForm", "quickName", "quickCmd",
    "sidebarTitle", "sidebarSub", "rail", "persistChip", "persistChipText",
    "fileCrumbs", "btnFileRefresh", "fileList", "fileEmptyHint", "dropzone", "fileInput", "btnTextImport", "btnNewFolder", "persistBar", "persistStatus", "btnPersistClear", "guestPath", "btnGuestRead",
    "netStateLabel", "netCurrent", "netLatency", "btnNetProbe", "btnNetRestart", "netModes", "netCustomField", "netCustomUrl",
    "gIp", "gGw", "gDns", "btnNetRefresh", "diagList", "btnNetDiagAll", "mirrorSelect", "btnMirrorApply",
    "statMips", "statUptime", "statMem", "statMemPct", "statDisk", "statDiskPct", "statProcs", "statLoad", "sysKernel", "sysVmState", "btnSysRefresh",
    "btnPause", "pauseIcon", "pauseLabel", "btnRestart", "btnShot2", "btnHelp", "btnSidebarDock", "dock", "dockCollapse", "dockExpand", "vkeys", "vkPaste",
    "bootOverlay", "bootLauncher", "bootProgress", "bootStage", "bootBar", "bootPercent", "bootDetail", "bootSteps", "bootLog", "bootActions", "btnLaunch", "btnRetryBoot", "btnBootOffline",
    "ctxMenu", "zenExit",
    "modalSettings", "settingsSave", "setTheme", "fontDec", "fontInc", "fontVal", "setAutoCopy", "setPauseHidden", "setPersist", "persistUsage",
    "setNetMode", "setCustomRelay", "setMirror", "setAutoStart", "btnCopyLink", "btnCopyStatus", "btnExportText",
    "modalName", "nameTitle", "nameSub", "nameInput", "nameConfirm",
    "modalHelp", "modalShot", "shotImg", "btnShotDownload", "modalExport", "exportTitle", "exportSub", "exportText", "exportCopy", "exportDownload",
    "modalImport", "importName", "importText", "importSave", "toast",
  ];
  IDS.forEach((id) => { el[id] = document.getElementById(id); });
  el.viewBtns = $$("#viewSwitch .seg-btn, #viewSwitchScreen .seg-btn");
  el.setThemeBtns = $$("#setTheme [data-set-theme]");
  el.bootSteps = $$("#bootSteps .step");
  el.netRadios = $$('#netModes input[name="netmode"]');
  el.ctxItems = $$("#ctxMenu .ctx-item");
  el.tabBtns = $$("#sideTabs .tab");
  el.tabPanels = $$("#tab-system, #tab-quick, #tab-files, #tab-network");

  /* ── 运行时状态 ─────────────────────────────────────── */
  let vm = null;
  let term = null;
  let fitAddon = null;
  let searchAddon = null;
  let booted = false;
  let booting = false;
  let paused = false;
  let autoPaused = false;
  let pendingStart = false;   // 点了启动但中继尚未解析完成
  let offlineOnce = false;
  let bootDoneAt = 0;
  let progress = 0;
  let progressRaw = 0;
  let stageIndex = -1;
  let serialDecoded = "";
  let termQueue = [];
  let termFlushTimer = 0;
  let logLineBuf = "";
  let bootLogLines = [];
  let statsPrev = { counter: 0, time: 0 };
  let toastTimer = 0;
  let fitScreenRaf = 0;
  let screenFocused = false;
  let mipsNow = 0;
  let sysinfo = null;
  let sysPollBusy = false;
  let sysPollTimer = 0;
  let relayOk = null;
  let relayMs = 0;
  let netBannerDismissed = false;
  let resolvedAutoRelay = null;
  let autoRelayTried = false;
  let netWatchTimer = 0;
  let cmdSeq = 0;
  let diagRunning = false;
  let diagState = {
    gw: { state: "idle", detail: "未检测" },
    dns: { state: "idle", detail: "未检测" },
    https: { state: "idle", detail: "未检测" },
    apk: { state: "idle", detail: "未检测" },
  };
  let fileCwd = "/";
  let fileEntries = [];
  let currentExport = null;
  let shotBlob = null;
  let shotUrl = "";
  let layerStack = [];
  let settingsDraft = null;
  let settingsDraftActive = false;
  let sidebarOpen = false;
  let zen = false;
  let lastMobileLayout = isMobileLayout();
  let lastCopyMethod = "";
  let lastPasteMethod = "";
  let dragSel = false;
  let dragPointerType = "mouse";
  let autoScrollDir = 0;
  let autoScrollTimer = 0;
  let selToolsTimer = 0;
  let quickItems = [];
  let customShortcuts = [];
  let stickyCtrl = false;
  let stickyAlt = false;
  let switchGen = 0;

  /* ── 设置读写 ───────────────────────────────────────── */
  function loadSettings() {
    let raw = {};
    try { raw = JSON.parse(localStorage.getItem(CFG.storeKey) || "{}") || {}; } catch (e) { raw = {}; }
    const s = Object.assign({}, DEFAULT_SETTINGS);
    if (raw && typeof raw === "object") {
      if (["dark", "light"].includes(raw.theme)) s.theme = raw.theme;
      if (Number.isFinite(raw.fontSize)) s.fontSize = clamp(Math.round(raw.fontSize), 12, 18);
      if (["auto", "public", "local", "custom", "off"].includes(raw.netMode)) s.netMode = raw.netMode;
      if (typeof raw.customRelay === "string") s.customRelay = raw.customRelay.slice(0, 300);
      if (MIRRORS[raw.apkMirror]) s.apkMirror = raw.apkMirror;
      if (typeof raw.autoStart === "boolean") s.autoStart = raw.autoStart;
      if (typeof raw.autoCopy === "boolean") s.autoCopy = raw.autoCopy;
      if (typeof raw.pauseOnHidden === "boolean") s.pauseOnHidden = raw.pauseOnHidden;
      if (typeof raw.persistFiles === "boolean") s.persistFiles = raw.persistFiles;
      if (["term", "screen"].includes(raw.view)) s.view = raw.view;
      if (typeof raw.sidebar === "boolean" || raw.sidebar === null) s.sidebar = raw.sidebar;
      if (Number.isFinite(raw.sidebarWidth)) s.sidebarWidth = clamp(Math.round(raw.sidebarWidth), 280, 520);
      if (typeof raw.dockCollapsed === "boolean") s.dockCollapsed = raw.dockCollapsed;
      if (["quick", "files", "network", "system"].includes(raw.tab)) s.tab = raw.tab;
    }
    return s;
  }
  const settings = loadSettings();
  function persistSettings() {
    try { localStorage.setItem(CFG.storeKey, JSON.stringify(settings)); } catch (e) { /* ignore */ }
  }

  function loadCustomShortcuts() {
    try {
      const arr = JSON.parse(localStorage.getItem(CFG.shortcutsKey) || "[]");
      if (!Array.isArray(arr)) return [];
      return arr.filter((x) => x && typeof x.name === "string" && typeof x.cmd === "string" && x.cmd.trim())
        .slice(0, 30).map((x) => ({ name: x.name.slice(0, 30) || x.cmd.slice(0, 24), cmd: x.cmd.slice(0, 500) }));
    } catch (e) { return []; }
  }
  function persistShortcuts() {
    try { localStorage.setItem(CFG.shortcutsKey, JSON.stringify(customShortcuts)); } catch (e) { /* ignore */ }
  }

  /* ── 主题与字号 ─────────────────────────────────────── */
  function applyTheme(theme) {
    const th = theme === "light" ? "light" : "dark";
    document.documentElement.dataset.theme = th;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", th === "light" ? "#f3f3f3" : "#181818");
    if (el.themeIcon) {
      const use = el.themeIcon.querySelector("use");
      if (use) use.setAttribute("href", th === "light" ? "#i-moon" : "#i-sun");
      el.themeIcon.parentElement.title = th === "light" ? "切换到暗色主题" : "切换到亮色主题";
    }
    if (term) term.options.theme = TERM_THEMES[th];
  }
  function applyFontSize(size) {
    const n = clamp(Number(size) || 13, 12, 18);
    if (el.fontVal) el.fontVal.textContent = String(n);
    if (term) {
      term.options.fontSize = n;
      fitTerm();
    }
  }

  /* ── Toast ──────────────────────────────────────────── */
  function showToast(msg, ms = 2600) {
    if (!el.toast) return;
    el.toast.textContent = msg;
    el.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove("show"), ms);
  }

  /* ═══════════════════════════════════════════════════════
     剪贴板：navigator.clipboard 优先，降级 execCommand
     ═══════════════════════════════════════════════════════ */
  function execCopy(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
    document.body.appendChild(ta);
    let ok = false;
    try {
      ta.focus({ preventScroll: true });
      ta.select();
      ta.setSelectionRange(0, text.length);
      ok = document.execCommand("copy");
    } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }
  async function copyText(text) {
    if (typeof text !== "string" || text.length === 0) return null;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      try {
        await navigator.clipboard.writeText(text);
        return "clipboard";
      } catch (e) { /* fallthrough */ }
    }
    try { if (execCopy(text)) return "execCommand"; } catch (e) { /* ignore */ }
    return null;
  }
  function copySelection() {
    if (!term) return Promise.resolve(false);
    const txt = selText();
    if (!txt) { showToast("没有选中的内容"); return Promise.resolve(false); }
    return copyText(txt).then((method) => {
      lastCopyMethod = method || "fail";
      if (method) showToast(`已复制 ${txt.length} 个字符${method === "execCommand" ? "（兼容模式）" : ""}`);
      else {
        showToast("复制被浏览器拦截，已打开手动复制弹窗");
        openExportModal("选中文本", "selection.txt", txt, { isText: true, noDownload: true });
      }
      if (document.activeElement && el.termWrap.contains(document.activeElement)) term.focus({ preventScroll: true });
      return !!method;
    });
  }
  function tryExecPaste() {
    let got = null;
    const ta = document.createElement("textarea");
    ta.value = "";
    ta.style.cssText = "position:fixed;left:50%;top:44%;width:120px;height:28px;opacity:0.01;z-index:200;";
    const prev = document.activeElement;
    const onPaste = (ev) => {
      try { got = (ev.clipboardData && ev.clipboardData.getData("text/plain")) || ta.value; } catch (e) { /* ignore */ }
    };
    document.body.appendChild(ta);
    ta.addEventListener("paste", onPaste, true);
    let ok = false;
    try { ta.focus(); ta.select(); ok = document.execCommand("paste"); } catch (e) { ok = false; }
    const val = got != null ? got : (ok ? ta.value : null);
    ta.remove();
    try { if (prev && typeof prev.focus === "function" && prev !== document.body) prev.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    return (typeof val === "string" && val.length) ? val : null;
  }
  function pasteIntoTerm(text) {
    if (typeof text !== "string" || !text.length) return false;
    if (!vm || !booted || paused) {
      showToast(paused ? "虚拟机已暂停，请先继续运行" : "系统尚未就绪，请稍候");
      return false;
    }
    const norm = text.replace(/\r\n?/g, "\n");
    if (typeof term.paste === "function") term.paste(norm);
    else sendToGuest(norm.replace(/\n/g, "\r"));
    term.focus({ preventScroll: true });
    hidePasteHelper();
    return true;
  }
  function pasteResult(method, text) {
    lastPasteMethod = method;
    const ok = pasteIntoTerm(text);
    if (ok) showToast(`已粘贴 ${text.length} 个字符${method === "execCommand" ? "（兼容模式）" : ""}`);
    return ok;
  }
  async function pasteFromClipboard() {
    // 1) 异步剪贴板 API
    if (navigator.clipboard && typeof navigator.clipboard.readText === "function") {
      try {
        const t = await navigator.clipboard.readText();
        if (typeof t === "string" && t.length) return pasteResult("clipboard", t);
        if (typeof t === "string") { showToast("剪贴板为空"); return false; }
      } catch (e) { /* 权限或 iframe 限制 → 降级 */ }
    }
    // 2) 隐藏 textarea + execCommand('paste')
    const got = tryExecPaste();
    if (got != null) return pasteResult("execCommand", got);
    // 3) 可见兜底输入框（系统粘贴菜单可用）
    openPasteHelper();
    lastPasteMethod = "helper";
    return false;
  }
  function openPasteHelper() {
    el.pasteHelper.hidden = false;
    el.pasteHelperInput.value = "";
    setTimeout(() => { try { el.pasteHelperInput.focus(); } catch (e) { /* ignore */ } }, 30);
  }
  function hidePasteHelper() {
    if (el.pasteHelper && !el.pasteHelper.hidden) {
      el.pasteHelper.hidden = true;
      el.pasteHelperInput.value = "";
    }
  }
  function sendPasteHelper() {
    const text = el.pasteHelperInput.value;
    if (!text) { hidePasteHelper(); return; }
    lastPasteMethod = "helper";
    pasteIntoTerm(text);
  }

  /* ═══════════════════════════════════════════════════════
     终端（xterm.js）
     ═══════════════════════════════════════════════════════ */
  function initTerminal() {
    term = new window.Terminal({
      fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
      fontSize: settings.fontSize,
      lineHeight: 1.26,
      letterSpacing: 0,
      cursorBlink: true,
      cursorStyle: "block",
      scrollback: 5000,
      convertEol: true,
      theme: TERM_THEMES[settings.theme],
    });
    fitAddon = new window.FitAddon.FitAddon();
    term.loadAddon(fitAddon);
    if (window.SearchAddon && typeof window.SearchAddon.SearchAddon === "function") {
      try {
        searchAddon = new window.SearchAddon.SearchAddon();
        term.loadAddon(searchAddon);
        if (typeof searchAddon.onDidChangeResults === "function") {
          searchAddon.onDidChangeResults((res) => updateSearchCount(res));
        }
      } catch (e) { searchAddon = null; }
    }
    term.open(el.terminal);
    if (typeof term.onRender === "function") {
      term.onRender(() => { if (touchSel) renderTouchSel(); });
    }
    term.onData((data) => {
      if (!vm || !booted || paused) return;
      vm.serial0_send(consumeMods(data));
    });
    if (typeof term.onSelectionChange === "function") {
      term.onSelectionChange(handleSelectionChange);
    }
    fitTerm();
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(() => fitTerm());
      ro.observe(el.termWrap);
    }
  }
  function fitTerm() {
    if (!fitAddon || !term) return;
    try {
      if (!el.termPane.hidden && el.termWrap.clientWidth > 20 && el.termWrap.clientHeight > 20) fitAddon.fit();
    } catch (e) { /* ignore */ }
  }

  /* ── 选区：悬浮工具条 / 自动复制 / 自动滚动 ─────────── */
  /* ── 选区：悬浮工具条 / 自动复制 / 自动滚动 / 触摸长按选区 ── */
  let touchSel = null;          // 触摸选区 { anchor:{line,col}, end:{line,col}, text, range }
  let touchLayer = null;
  let touchRenderKey = "";
  function selText() {
    if (touchSel && touchSel.text) return touchSel.text;
    return term && typeof term.getSelection === "function" ? (term.getSelection() || "") : "";
  }
  function handleSelectionChange() {
    if (!term) return;
    if (touchSel) { // 触摸选区由自身逻辑维护，忽略原生选区事件
      if (el.btnCopyTool) el.btnCopyTool.disabled = !touchSel.text;
      return;
    }
    const has = typeof term.hasSelection === "function" && term.hasSelection();
    if (el.btnCopyTool) el.btnCopyTool.disabled = !has;
    if (!has) { hideSelTools(); return; }
    const sel = term.getSelection();
    if (el.selCount) el.selCount.textContent = `${sel.length} 字符`;
    clearTimeout(selToolsTimer);
    if (!dragSel) {
      selToolsTimer = setTimeout(() => { if (!touchSel && term.hasSelection()) showSelTools(); }, 140);
    }
  }
  function showSelTools() {
    const txt = selText();
    if (!txt) return;
    el.selTools.hidden = false;
    if (el.selCount) el.selCount.textContent = `${txt.length} 字符`;
  }
  function hideSelTools() {
    if (el.selTools) el.selTools.hidden = true;
  }
  function clearTouchSel(silent = false) {
    touchSel = null;
    touchRenderKey = "";
    if (touchLayer) touchLayer.textContent = "";
    if (!silent) {
      const has = !!(term && typeof term.hasSelection === "function" && term.hasSelection());
      if (el.btnCopyTool) el.btnCopyTool.disabled = !has;
      if (!has) hideSelTools();
    }
  }
  /* 屏幕坐标 ↔ 终端缓冲区单元格（用于触摸长按选区） */
  function screenMetrics() {
    if (!term) return null;
    const screen = el.terminal && el.terminal.querySelector(".xterm-screen");
    if (!screen) return null;
    const r = screen.getBoundingClientRect();
    const cols = term.cols, rows = term.rows;
    if (!cols || !rows || r.width < 4 || r.height < 4) return null;
    return { screen, rect: r, cols, rows, cellW: r.width / cols, cellH: r.height / rows };
  }
  function ensureTouchLayer(screen) {
    if (!touchLayer || touchLayer.parentElement !== screen) {
      if (touchLayer && touchLayer.parentElement) touchLayer.remove();
      touchLayer = document.createElement("div");
      touchLayer.className = "touch-sel-layer";
      touchLayer.setAttribute("aria-hidden", "true");
      screen.appendChild(touchLayer);
      touchRenderKey = "";
    }
    return touchLayer;
  }
  function cellAtPoint(x, y, m) {
    const col = clamp(Math.floor((x - m.rect.left) / m.cellW), 0, m.cols - 1);
    const row = clamp(Math.floor((y - m.rect.top) / m.cellH), 0, m.rows - 1);
    return { line: term.buffer.active.viewportY + row, col, row };
  }
  function wordAt(lineIdx, col) {
    const ln = term.buffer.active.getLine(lineIdx);
    if (!ln) return { start: col, end: col };
    const s = ln.translateToString(true);
    if (!s) return { start: 0, end: 0 };
    const c = clamp(col, 0, s.length - 1);
    if (/\s/.test(s[c])) return { start: col, end: col };
    let a = c, b = c;
    while (a > 0 && !/\s/.test(s[a - 1])) a--;
    while (b + 1 < s.length && !/\s/.test(s[b + 1])) b++;
    return { start: a, end: b };
  }
  function computeTouchSel() {
    if (!term || !touchSel) return;
    const buf = term.buffer.active;
    let a = touchSel.anchor, b = touchSel.end;
    if (a.line > b.line || (a.line === b.line && a.col > b.col)) { const t = a; a = b; b = t; }
    touchSel.range = { start: { line: a.line, col: a.col }, end: { line: b.line, col: b.col } };
    const parts = [];
    const last = Math.min(b.line, buf.length - 1);
    for (let ln = Math.max(0, a.line); ln <= last; ln++) {
      const line = buf.getLine(ln);
      const s = line ? line.translateToString(true) : "";
      const from = ln === a.line ? Math.min(a.col, s.length) : 0;
      const to = ln === b.line ? Math.min(b.col + 1, s.length) : s.length;
      let seg = s.slice(from, Math.max(from, to));
      if (ln !== b.line) seg = seg.replace(/\s+$/, "");
      parts.push(seg);
    }
    touchSel.text = parts.join("\n");
  }
  function renderTouchSel(force = false) {
    if (!term || !touchSel) { if (touchLayer) touchLayer.textContent = ""; touchRenderKey = ""; return; }
    const m = screenMetrics();
    if (!m) return;
    const layer = ensureTouchLayer(m.screen);
    const vp = term.buffer.active.viewportY;
    const rg = touchSel.range;
    if (!rg) return;
    const key = `${vp}|${m.cols}|${m.rows}|${Math.round(m.rect.width)}|${Math.round(m.rect.height)}|${rg.start.line},${rg.start.col}|${rg.end.line},${rg.end.col}`;
    if (!force && key === touchRenderKey) return;
    touchRenderKey = key;
    let html = "";
    const buf = term.buffer.active;
    for (let ln = rg.start.line; ln <= rg.end.line; ln++) {
      const row = ln - vp;
      if (row < 0 || row >= m.rows) continue;
      const lineObj = buf.getLine(ln);
      const len = lineObj ? lineObj.translateToString(true).length : 0;
      const c0 = ln === rg.start.line ? rg.start.col : 0;
      let c1 = ln === rg.end.line ? Math.min(rg.end.col + 1, Math.max(c0, len)) : m.cols;
      c1 = Math.min(c1, m.cols);
      if (c1 <= c0) continue;
      html += `<i style="left:${(c0 * m.cellW).toFixed(2)}px;top:${(row * m.cellH).toFixed(2)}px;width:${((c1 - c0) * m.cellW).toFixed(2)}px;height:${m.cellH.toFixed(2)}px"></i>`;
    }
    layer.innerHTML = html;
  }
  let touchScrollTimer = 0, touchScrollDir = 0, touchLastPoint = null;
  function stopTouchScroll() {
    if (touchScrollTimer) { clearInterval(touchScrollTimer); touchScrollTimer = 0; }
    touchScrollDir = 0;
  }
  function updateTouchSelectionFromPoint(x, y) {
    if (!touchSel || !term) return;
    const m = screenMetrics();
    if (!m) return;
    let row;
    if (y < m.rect.top) { row = 0; touchScrollDir = -1; }
    else if (y >= m.rect.bottom) { row = m.rows - 1; touchScrollDir = 1; }
    else { row = clamp(Math.floor((y - m.rect.top) / m.cellH), 0, m.rows - 1); touchScrollDir = 0; }
    const col = clamp(Math.floor((x - m.rect.left) / m.cellW), 0, m.cols - 1);
    touchSel.end = { line: term.buffer.active.viewportY + row, col };
    computeTouchSel(); renderTouchSel(); showSelTools();
    if (touchScrollDir) {
      if (!touchScrollTimer) {
        touchScrollTimer = setInterval(() => {
          if (!touchSel || !touchScrollDir) { stopTouchScroll(); return; }
          try { term.scrollLines(touchScrollDir); } catch (e) { /* ignore */ }
          const vp = term.buffer.active.viewportY;
          const maxLine = term.buffer.active.length - 1;
          touchSel.end = { line: clamp(vp + (touchScrollDir > 0 ? m.rows - 1 : 0), 0, maxLine), col: touchSel.end.col };
          computeTouchSel(); renderTouchSel(); showSelTools();
        }, 60);
      }
    } else stopTouchScroll();
  }
  function startTouchSelection(x, y) {
    if (!term) return false;
    const m = screenMetrics();
    if (!m) return false;
    const cell = cellAtPoint(x, y, m);
    const ae = document.activeElement;
    if (ae && ae.classList && ae.classList.contains("xterm-helper-textarea")) {
      try { ae.blur(); } catch (e) { /* ignore */ }
    }
    try { term.clearSelection(); } catch (e) { /* ignore */ }
    const w = wordAt(cell.line, cell.col);
    touchSel = { anchor: { line: cell.line, col: w.start }, end: { line: cell.line, col: w.end }, text: "", range: null };
    computeTouchSel(); renderTouchSel(true); showSelTools();
    return true;
  }
  function initSelectionUX() {
    let dragging = false;
    let touchPending = null, touchTimer = 0, touchSelecting = false;
    const onUi = (t) => !!(t && t.closest && t.closest(".sel-tools,.term-search,.paste-helper,.pane-bar"));
    el.termWrap.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (onUi(e.target)) return;
      if (!(e.target.closest && e.target.closest(".xterm"))) return;
      if (e.pointerType !== "touch" && touchSel) clearTouchSel();
      dragging = true;
      dragPointerType = e.pointerType || "mouse";
      dragSel = true;
      hideSelTools();
    });
    window.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      if (dragPointerType === "touch") return; // 触摸选区由 touch 事件处理
      const r = el.termWrap.getBoundingClientRect();
      const edge = 28;
      if (e.clientY < r.top + edge) autoScrollDir = -1;
      else if (e.clientY > r.bottom - edge) autoScrollDir = 1;
      else autoScrollDir = 0;
      if (autoScrollDir && !autoScrollTimer) autoScrollTimer = setInterval(autoScrollTick, 55);
    });
    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      dragSel = false;
      autoScrollDir = 0;
      if (autoScrollTimer) { clearInterval(autoScrollTimer); autoScrollTimer = 0; }
      if (touchSel) {
        if (touchSel.text) showSelTools();
        else hideSelTools();
        return;
      }
      if (term && typeof term.hasSelection === "function" && term.hasSelection()) {
        showSelTools();
        if (settings.autoCopy) copySelection();
      } else {
        hideSelTools();
      }
    };
    window.addEventListener("pointerup", endDrag);
    window.addEventListener("pointercancel", endDrag);
    function autoScrollTick() {
      if (!dragging || !autoScrollDir || !term) return;
      try { term.scrollLines(autoScrollDir); } catch (e) { /* ignore */ }
    }
    /* 触摸：长按 ~420ms 进入选区，拖动调整范围；拖到上下边缘自动滚动 */
    el.termWrap.addEventListener("touchstart", (e) => {
      if (e.touches.length !== 1) { clearTimeout(touchTimer); touchTimer = 0; touchPending = null; return; }
      if (onUi(e.target)) return;
      if (!(e.target.closest && e.target.closest(".xterm"))) return;
      const t = e.touches[0];
      touchPending = { x: t.clientX, y: t.clientY, moved: false };
      clearTimeout(touchTimer);
      touchTimer = setTimeout(() => {
        touchTimer = 0;
        if (!touchPending || touchPending.moved) return;
        if (startTouchSelection(touchPending.x, touchPending.y)) {
          touchSelecting = true;
          touchLastPoint = { x: touchPending.x, y: touchPending.y };
        }
      }, 420);
    }, { passive: true });
    el.termWrap.addEventListener("touchmove", (e) => {
      const t = e.touches[0];
      if (!t) return;
      if (touchSelecting) {
        if (e.cancelable) e.preventDefault();
        touchLastPoint = { x: t.clientX, y: t.clientY };
        updateTouchSelectionFromPoint(t.clientX, t.clientY);
        return;
      }
      if (touchPending) {
        if (Math.hypot(t.clientX - touchPending.x, t.clientY - touchPending.y) > 9) {
          touchPending.moved = true;
          clearTimeout(touchTimer); touchTimer = 0;
        }
      }
    }, { passive: false });
    const endTouch = (e) => {
      clearTimeout(touchTimer); touchTimer = 0;
      stopTouchScroll();
      if (touchSelecting) {
        touchSelecting = false;
        touchPending = null;
        if (e.cancelable) e.preventDefault(); // 阻止合成鼠标事件/聚焦，避免误弹键盘
        if (touchSel && touchSel.text) {
          showSelTools();
          if (settings.autoCopy) copySelection();
        } else hideSelTools();
        return;
      }
      if (touchPending && !touchPending.moved) clearTouchSel(); // 轻点终端：清除触摸选区
      touchPending = null;
    };
    el.termWrap.addEventListener("touchend", endTouch, { passive: false });
    el.termWrap.addEventListener("touchcancel", () => {
      clearTimeout(touchTimer); touchTimer = 0;
      touchSelecting = false; touchPending = null; stopTouchScroll();
    }, { passive: true });
  }

  /* ── 右键菜单 ───────────────────────────────────────── */
  function showCtx(x, y) {
    if (!term) return;
    const copyBtn = el.ctxItems.find((b) => b.dataset.act === "copy");
    if (copyBtn) copyBtn.disabled = !(term.hasSelection && term.hasSelection());
    el.ctxMenu.hidden = false;
    const r = el.ctxMenu.getBoundingClientRect();
    const px = clamp(x, 4, Math.max(4, window.innerWidth - r.width - 4));
    const py = clamp(y, 4, Math.max(4, window.innerHeight - r.height - 4));
    el.ctxMenu.style.left = px + "px";
    el.ctxMenu.style.top = py + "px";
  }
  function hideCtx() { if (el.ctxMenu) el.ctxMenu.hidden = true; }
  function runCtxAction(act) {
    switch (act) {
      case "copy": copySelection(); break;
      case "paste": pasteFromClipboard(); break;
      case "selectAll":
        clearTouchSel(true);
        if (term && typeof term.selectAll === "function") { term.selectAll(); showSelTools(); }
        break;
      case "search": openSearch(); break;
      case "clear": clearTerminal(); break;
    }
  }
  function initContextMenu() {
    if (!el.termWrap || !el.ctxMenu) return;
    el.termWrap.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      showCtx(e.clientX, e.clientY);
    });
    el.ctxItems.forEach((b) => {
      b.addEventListener("pointerdown", (e) => e.preventDefault());
      b.addEventListener("click", () => { const act = b.dataset.act; hideCtx(); runCtxAction(act); });
    });
    document.addEventListener("pointerdown", (e) => {
      if (!el.ctxMenu.hidden && !el.ctxMenu.contains(e.target)) hideCtx();
    }, true);
    window.addEventListener("blur", hideCtx);
    window.addEventListener("resize", hideCtx);
    el.termWrap.addEventListener("scroll", hideCtx, true);
  }

  /* ── 搜索 ───────────────────────────────────────────── */
  function openSearch() {
    if (!term) return;
    el.termSearch.hidden = false;
    hideSelTools();
    el.searchInput.focus();
    el.searchInput.select();
  }
  function closeSearch() {
    el.termSearch.hidden = true;
    el.searchCount.textContent = "";
    if (searchAddon && typeof searchAddon.clearDecorations === "function") {
      try { searchAddon.clearDecorations(); } catch (e) { /* ignore */ }
    }
    if (term) term.focus({ preventScroll: true });
  }
  function updateSearchCount(res) {
    if (!el.searchCount) return;
    if (!res || !res.resultCount) { el.searchCount.textContent = "无结果"; return; }
    if (res.resultIndex >= 0) el.searchCount.textContent = `${res.resultIndex + 1}/${res.resultCount}`;
    else el.searchCount.textContent = `${res.resultCount} 个结果`;
  }
  function simpleSearch(query, direction) {
    if (!term) return;
    const buf = term.buffer.active;
    const q = query.toLowerCase();
    const total = buf.length;
    let idx = buf.viewportY + (direction > 0 ? 1 : -1);
    for (let n = 0; n < total; n++) {
      idx = ((idx % total) + total) % total;
      const line = buf.getLine(idx);
      if (line && line.translateToString(true).toLowerCase().includes(q)) {
        term.scrollToLine(idx);
        el.searchCount.textContent = "1/1";
        return;
      }
      idx += direction > 0 ? 1 : -1;
    }
    el.searchCount.textContent = "0/0";
  }
  function runSearch(direction) {
    const q = el.searchInput.value;
    if (!q) { el.searchCount.textContent = ""; return; }
    if (searchAddon) {
      // decorations:true 才会触发 onDidChangeResults 并高亮全部匹配
      const opts = { caseSensitive: false, incremental: true, decorations: true };
      try {
        if (direction > 0) searchAddon.findNext(q, opts);
        else searchAddon.findPrevious(q, opts);
        return;
      } catch (e) { /* fallthrough */ }
    }
    simpleSearch(q, direction);
  }
  function initSearch() {
    el.btnSearch.addEventListener("click", openSearch);
    el.searchClose.addEventListener("click", closeSearch);
    el.searchInput.addEventListener("input", () => runSearch(1));
    el.searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); runSearch(e.shiftKey ? -1 : 1); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeSearch(); }
    });
    el.searchNext.addEventListener("click", () => runSearch(1));
    el.searchPrev.addEventListener("click", () => runSearch(-1));
  }
  function clearTerminal() {
    if (!term) return;
    clearTouchSel(true);
    try { term.clear(); } catch (e) { /* ignore */ }
    term.focus({ preventScroll: true });
  }

  /* ═══════════════════════════════════════════════════════
     启动遮罩与进度
     ═══════════════════════════════════════════════════════ */
  const STAGE_TEXT = {
    0: "加载 WASM 模拟器（v86.wasm）…",
    1: "加载 Linux 内核与极简 initramfs…",
    2: "挂载 ext4 根文件系统…",
    3: "启动 9p 共享与网络服务…",
    4: "进入 Shell…",
  };
  function setStep(idx, label) {
    stageIndex = Math.max(stageIndex, idx);
    el.bootSteps.forEach((s, i) => {
      s.classList.toggle("done", i < stageIndex);
      s.classList.toggle("active", i === stageIndex);
    });
    if (label) el.bootStage.textContent = label;
    else if (STAGE_TEXT[stageIndex]) el.bootStage.textContent = STAGE_TEXT[stageIndex];
  }
  function setProgress(p, detail) {
    p = clamp(p, 0, 100);
    if (booting && p > progress) progress = p;
    el.bootBar.style.width = progress + "%";
    el.bootPercent.textContent = Math.round(progress) + "%";
    if (detail !== undefined) el.bootDetail.textContent = detail;
  }
  function resetBootUI() {
    booted = false;
    booting = true;
    bootDoneAt = 0;
    progress = 0;
    progressRaw = 0;
    stageIndex = -1;
    bootLogLines = [];
    logLineBuf = "";
    serialDecoded = "";
    statsPrev = { counter: 0, time: 0 };
    mipsNow = 0;
    sysinfo = null;
    el.bootLog.textContent = "";
    el.bootOverlay.classList.remove("done", "error");
    el.bootOverlay.hidden = false;
    el.bootLauncher.hidden = true;
    el.bootProgress.hidden = false;
    el.bootActions.hidden = true;
    el.btnPause.disabled = true;
    el.btnRestart.disabled = true;
    setStep(0);
    setProgress(0, "准备中");
    setStatus("loading", "启动中");
    el.metricMips.textContent = "—";
    el.metricUptime.textContent = "00:00";
    el.statMips.textContent = "—";
    el.statUptime.textContent = "00:00";
  }
  function bootError(message) {
    booting = false;
    booted = false;
    el.bootOverlay.hidden = false;
    el.bootOverlay.classList.add("error");
    el.bootOverlay.classList.remove("done");
    el.bootStage.textContent = message || "启动失败";
    el.bootDetail.textContent = "请查看下方日志";
    el.bootActions.hidden = false;
    setStatus("error", "启动失败");
    el.bootSteps.forEach((s) => { s.classList.remove("active"); });
    pushBootLogLine("[error] " + (message || "unknown error"));
    el.btnPause.disabled = true;
    el.btnRestart.disabled = true;
  }
  function pushBootLogLine(line) {
    const clean = stripAnsi(line).replace(/\r/g, "").trimEnd();
    if (!clean) return;
    bootLogLines.push(clean);
    if (bootLogLines.length > 40) bootLogLines.splice(0, bootLogLines.length - 40);
    el.bootLog.textContent = bootLogLines.slice(-8).join("\n");
  }
  function feedBootLog(chunk) {
    logLineBuf += chunk;
    if (logLineBuf.length > 4000) logLineBuf = logLineBuf.slice(-3000);
    const parts = logLineBuf.split("\n");
    logLineBuf = parts.pop() || "";
    parts.forEach(pushBootLogLine);
    const cur = stripAnsi(logLineBuf).replace(/\r/g, "").replace(/\s+$/, "");
    if (cur) {
      const preview = bootLogLines.slice(-7);
      el.bootLog.textContent = preview.concat("▌ " + cur).join("\n");
    }
  }
  const MARKERS = [
    { re: /AW-BOOT init/, p: 42, step: 1, label: "内核已启动，initramfs 正在挂载根文件系统…", detail: "minimal initramfs" },
    { re: /AW-BOOT rootfs/, p: 58, step: 2, label: "根文件系统已挂载（/dev/sda，ext4）", detail: "rootfs mounted" },
    { re: /AW-BOOT services/, p: 66, step: 3, label: "正在挂载 9p 共享目录与网络…", detail: "9p · dhcp" },
    { re: /AW-BOOT sysinit-done/, p: 80, step: 3, detail: "services ready" },
    { re: /alpine login:/, p: 90, step: 4, label: "正在进入 Shell…", detail: "getty autologin" },
    { re: /Kernel panic|AW-BOOT rootfs-fail/, p: 100, step: 3, label: "内核启动失败", detail: "boot error" },
  ];
  function detectBootStage() {
    if (booted || !booting) return;
    const plain = stripAnsi(serialDecoded);
    for (const m of MARKERS) {
      if (m.p > progressRaw && m.re.test(plain)) {
        progressRaw = m.p;
        setStep(m.step, m.label);
        setProgress(m.p, m.detail);
      }
    }
    if (/alpine:~#\s*$/.test(plain.slice(-40)) || /alpine:~#\s/.test(plain.slice(-40))) {
      progressRaw = 100;
      setStep(4);
      setProgress(100, "ready");
      finishBoot();
    }
  }
  function finishBoot() {
    if (booted) return;
    booted = true;
    booting = false;
    bootDoneAt = Date.now();
    paused = false;
    autoPaused = false;
    progressRaw = 100;
    setStep(4, "Alpine Linux 已就绪");
    setProgress(100, "shell ready");
    el.bootSteps.forEach((s) => { s.classList.remove("active"); s.classList.add("done"); });
    el.bootBar.style.width = "100%";
    setStatus("running", "运行中");
    el.btnPause.disabled = false;
    el.btnRestart.disabled = false;
    statsPrev = { counter: 0, time: performance.now() };
    setTimeout(() => {
      el.bootOverlay.classList.add("done");
      setTimeout(() => { el.bootOverlay.hidden = true; }, 500);
    }, 380);
    setTimeout(() => {
      if (document.activeElement === document.body && !el.termPane.hidden) term.focus({ preventScroll: true });
      fitScreen();
    }, 560);
    showToast("Alpine Linux 已就绪 · 试试输入 htop 或 fastfetch");
    refreshNetStatus({ quiet: true });
    pollSysinfo(true);
    ensureFsDB().then((ok) => { if (ok && booted && vm) restorePersisted(); });
    if (settings.tab === "files" && sidebarOpen) refreshFiles();
    // 如果用户此前在设置里选了非默认镜像源，重启后自动写回 guest
    if (settings.apkMirror && settings.apkMirror !== "aliyun" && MIRRORS[settings.apkMirror]) {
      setTimeout(() => { if (booted && vm) applyMirror(settings.apkMirror, { withUpdate: false, silent: true }); }, 1200);
    }
  }
  function showLauncher() {
    booting = false;
    booted = false;
    el.bootOverlay.hidden = false;
    el.bootOverlay.classList.remove("done", "error");
    el.bootLauncher.hidden = false;
    el.bootProgress.hidden = true;
    setStatus("standby", "待启动");
  }

  /* ═══════════════════════════════════════════════════════
     串口数据 → 终端 + 启动检测
     ═══════════════════════════════════════════════════════ */
  function onSerialByte(byte) {
    termQueue.push(byte);
    if (!termFlushTimer) termFlushTimer = setTimeout(flushTerm, 24);
    const ch = String.fromCharCode(byte);
    serialDecoded += ch;
    if (serialDecoded.length > 48000) serialDecoded = serialDecoded.slice(-32000);
    if (booting) {
      feedBootLog(ch);
      detectBootStage();
    }
  }
  function flushTerm() {
    termFlushTimer = 0;
    if (!term || !termQueue.length) return;
    const data = new Uint8Array(termQueue);
    termQueue = [];
    term.write(data);
  }

  /* ═══════════════════════════════════════════════════════
     状态与指标
     ═══════════════════════════════════════════════════════ */
  function setStatus(state, text) {
    el.statusPill.dataset.state = state;
    el.statusText.textContent = text;
    const map = { loading: "启动中", running: "运行中", paused: "已暂停", error: "启动失败", standby: "待启动" };
    if (el.sysVmState) el.sysVmState.textContent = map[state] || text;
  }
  function updatePauseBtn() {
    if (!el.btnPause) return;
    el.btnPause.classList.toggle("pressed", paused && !autoPaused);
    el.pauseLabel.textContent = paused ? "继续" : "暂停";
    const use = el.pauseIcon.querySelector("use");
    if (use) use.setAttribute("href", paused ? "#i-play" : "#i-pause");
  }
  function updateStats() {
    if (!vm || !booted) return;
    if (paused || document.hidden) return;
    const now = performance.now();
    const counter = vm.get_instruction_counter();
    if (statsPrev.counter && now > statsPrev.time) {
      const mips = (counter - statsPrev.counter) / 1e6 / ((now - statsPrev.time) / 1000);
      if (Number.isFinite(mips) && mips >= 0) {
        mipsNow = mips;
        el.metricMips.textContent = mips >= 100 ? String(Math.round(mips)) : mips.toFixed(1);
        el.statMips.textContent = mips >= 100 ? String(Math.round(mips)) : mips.toFixed(1);
      }
    }
    statsPrev = { counter, time: now };
    let up = bootDoneAt ? (Date.now() - bootDoneAt) / 1000 : 0;
    if (sysinfo && Number.isFinite(parseFloat(sysinfo.uptime))) up = parseFloat(sysinfo.uptime);
    const upText = fmtClock(up);
    el.metricUptime.textContent = upText;
    el.statUptime.textContent = upText;
  }

  /* ═══════════════════════════════════════════════════════
     网络：中继选择 / 探测 / 横幅
     ═══════════════════════════════════════════════════════ */
  function probeRelay(url, timeout = 3500) {
    return new Promise((resolve) => {
      if (!url) return resolve({ ok: false, ms: 0 });
      const t0 = performance.now();
      let done = false;
      let ws;
      const finish = (ok) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { ws.close(); } catch (e) { /* ignore */ }
        resolve({ ok, ms: Math.round(performance.now() - t0) });
      };
      try { ws = new WebSocket(url); } catch (e) { return resolve({ ok: false, ms: 0 }); }
      const timer = setTimeout(() => finish(false), timeout);
      ws.onopen = () => finish(true);
      ws.onerror = () => finish(false);
      ws.onclose = () => { if (!done) finish(false); };
    });
  }
  function effectiveRelay() {
    switch (settings.netMode) {
      case "off": return null;
      case "local": return CFG.localRelay;
      case "public": return CFG.publicRelay;
      case "custom": return (settings.customRelay || "").trim() || CFG.localRelay;
      default: return resolvedAutoRelay || (isLocalHost() ? CFG.localRelay : CFG.publicRelay);
    }
  }
  function relayLabel(url) {
    if (!url) return "未启用";
    if (url === CFG.localRelay) return "本地中继 · " + url;
    if (url === CFG.publicRelay) return "公共中继 · " + url;
    if (isSameOriginRelay(url)) return "内置中继 · " + url;
    return "自定义 · " + url;
  }
  async function resolveAutoRelay() {
    if (autoRelayTried) return resolvedAutoRelay;
    autoRelayTried = true;
    if (location.protocol === "file:") { resolvedAutoRelay = null; return null; }
    // 1) 同源内置中继（node server.js 部署）：直接做一次 WebSocket 探测
    const same = sameOriginRelay();
    const pr = await probeRelay(same, 1500);
    if (pr.ok) { resolvedAutoRelay = same; return same; }
    // 2) 本机开发：本地中继
    if (isLocalHost()) { resolvedAutoRelay = CFG.localRelay; return resolvedAutoRelay; }
    // 3) 其他纯静态部署：公共中继
    resolvedAutoRelay = CFG.publicRelay;
    return resolvedAutoRelay;
  }
  function updateNetUI() {
    const url = effectiveRelay();
    const state = !url ? "off" : (relayOk === null ? "unknown" : (relayOk ? "ok" : "fail"));
    if (el.netChip) {
      el.netChip.dataset.state = state;
      el.netChip.title = !url ? "网络已关闭" : (relayOk ? `中继可连接（${relayMs} ms）：${url}` : (relayOk === false ? `无法连接中继：${url}` : `正在探测中继：${url}`));
    }
    if (el.netChipText) el.netChipText.textContent = "网络";
    if (el.tabNetDot) el.tabNetDot.className = "tab-dot" + (state === "ok" ? " on" : (state === "fail" ? " off" : ""));
    if (el.netStateLabel) {
      el.netStateLabel.dataset.state = state;
      el.netStateLabel.textContent = !url ? "已关闭" : (relayOk === null ? "检测中…" : (relayOk ? "已连接" : "无法连接"));
    }
    if (el.netCurrent) el.netCurrent.textContent = relayLabel(url);
    if (el.netLatency) {
      el.netLatency.textContent = !url ? "未挂载网卡，离线运行" : (relayOk === true ? `延迟 ${relayMs} ms · 中继可用` : (relayOk === false ? "连接失败：超时或被拒绝" : "探测中…"));
    }
  }
  function showNetBanner(url) {
    if (!el.netBanner) return;
    el.netBannerTitle.textContent = url ? "网络中继连接中断" : "网络已关闭";
    el.netBannerDetail.textContent = url ? `无法连接 ${url} · guest 暂时无法访问外网` : "guest 以离线模式运行";
    el.netBanner.hidden = false;
  }
  function hideNetBanner() { if (el.netBanner) el.netBanner.hidden = true; }
  async function refreshNetStatus(opts = {}) {
    const quiet = !!opts.quiet;
    const url = effectiveRelay();
    if (!url) {
      relayOk = false; relayMs = 0; updateNetUI(); hideNetBanner();
      return { ok: false, off: true };
    }
    if (!quiet) { relayOk = null; updateNetUI(); }
    const res = await probeRelay(url);
    if (effectiveRelay() !== url) return res;
    const prev = relayOk;
    relayOk = res.ok;
    relayMs = res.ms;
    updateNetUI();
    if (res.ok) {
      if (prev === false) {
        hideNetBanner();
        netBannerDismissed = false;
        showToast("中继连接已恢复");
      }
    } else if (booted) {
      if (prev === true || prev === null || !netBannerDismissed) showNetBanner(url);
    }
    return res;
  }

  /* ═══════════════════════════════════════════════════════
     创建 / 销毁虚拟机
     ═══════════════════════════════════════════════════════ */
  function resetScreenContainer() {
    el.screenContainer.innerHTML =
      '<div style="white-space: pre; font: 14px monospace; line-height: 14px"></div>' +
      '<canvas style="display: none"></canvas>';
  }
  function buildOptions() {
    const relay = offlineOnce ? null : effectiveRelay();
    const options = {
      wasm_path: "vendor/v86.wasm",
      memory_size: CFG.memory,
      vga_memory_size: CFG.vgaMemory,
      screen_container: el.screenContainer,
      bios: { url: "assets/seabios.bin" },
      vga_bios: { url: "assets/vgabios.bin" },
      bzimage: { url: "images/vmlinuz-virt" },
      initrd: { url: "images/initramfs-virt" },
      cmdline: CFG.cmdline,
      hda: { url: "images/alpine.img", size: CFG.diskSize, async: true, fixed_chunk_size: CFG.diskChunk },
      filesystem: {},
      autostart: true,
      disable_mouse: true,
      disable_speaker: true,
    };
    if (relay) options.net_device = { type: "virtio", relay_url: relay };
    return options;
  }
  function bootVM() {
    flushTerm();
    resetBootUI();
    resetPersistForBoot();
    resetScreenContainer();
    fitScreen();
    refreshNetStatus({ quiet: true });

    const downloadState = new Map();
    try {
      vm = new window.V86(buildOptions());
    } catch (e) {
      bootError("无法创建虚拟机：" + (e && e.message ? e.message : e));
      vm = null;
      return;
    }
    el.btnPause.disabled = true;
    el.btnRestart.disabled = true;

    vm.add_listener("download-progress", (e) => {
      if (!e || !e.file_name) return;
      const name = String(e.file_name).split("/").pop();
      downloadState.set(e.file_index, { name, loaded: e.loaded, total: e.total });
      let loaded = 0, total = 0; const names = [];
      downloadState.forEach((f) => { loaded += f.loaded || 0; total += f.total || 0; if (!names.includes(f.name)) names.push(f.name); });
      if (total > 0) {
        const ratio = Math.min(1, loaded / total);
        setProgress(Math.max(progress, 8 + ratio * 26), `加载资源 · ${names.join(", ").slice(0, 40)}`);
      }
    });
    vm.add_listener("download-error", (e) => {
      const f = e && e.file_name ? String(e.file_name).split("/").pop() : "文件";
      bootError(`资源加载失败：${f}（请确认通过 HTTP 服务器访问本页面）`);
    });
    vm.add_listener("emulator-ready", () => {
      setStep(1, "加载 Linux 内核与 initramfs…");
      setProgress(Math.max(progress, 16), "v86 已就绪");
    });
    vm.add_listener("emulator-loaded", () => {
      setStep(1, "Linux 内核启动中…");
      setProgress(Math.max(progress, 26), "bzImage · initramfs 已载入");
    });
    vm.add_listener("emulator-started", () => { fitScreen(); });
    vm.add_listener("serial0-output-byte", onSerialByte);
    vm.add_listener("screen-set-size", () => { fitScreen(); });
    try { vm.keyboard_set_enabled(false); } catch (e) { /* ignore */ }
    offlineOnce = false;
  }
  async function destroyVM() {
    if (!vm) return;
    const old = vm;
    vm = null;
    flushTerm();
    try { old.remove_listener("serial0-output-byte", onSerialByte); } catch (e) { /* ignore */ }
    try { await old.destroy(); } catch (e) { /* ignore */ }
  }
  async function restartVM(reason) {
    if (booting) return;
    // 重启会清空 9p 内存共享目录：先把 guest 中的最新文件同步到 IndexedDB，重启后自动恢复
    try { await scanGuestFiles(true); } catch (e) { /* ignore */ }
    hideSelTools(); hideCtx(); closeSearch2();
    await destroyVM();
    term.writeln("\r\n\x1b[2m── 正在重新启动 Alpine Linux" + (reason ? "（" + reason + "）" : "") + " ──\x1b[0m");
    bootVM();
  }
  function closeSearch2() {
    if (!el.termSearch.hidden) { el.termSearch.hidden = true; el.searchCount.textContent = ""; }
  }
  async function togglePause() {
    if (!vm || !booted) return;
    if (!paused) {
      paused = true;
      autoPaused = false;
      try { await vm.stop(); } catch (e) { /* ignore */ }
      setStatus("paused", "已暂停");
    } else {
      paused = false;
      autoPaused = false;
      try { await vm.run(); } catch (e) { /* ignore */ }
      setStatus("running", "运行中");
      statsPrev = { counter: 0, time: performance.now() };
    }
    updatePauseBtn();
  }
  function enterZen() {
    zen = true;
    document.body.classList.add("zen");
    setTimeout(() => { fitScreen(); fitTerm(); }, 80);
    showToast("已进入专注模式 · 点击右上角或按 Esc 退出");
  }
  function exitZen() {
    zen = false;
    document.body.classList.remove("zen");
    setTimeout(() => { fitScreen(); fitTerm(); }, 80);
    showToast("已退出专注模式");
  }
  async function toggleFullscreen() {
    if (zen) { exitZen(); return; }
    if (document.fullscreenElement) {
      try { await document.exitFullscreen(); } catch (e) { /* ignore */ }
      return;
    }
    const target = el.termPane && !el.termPane.hidden ? el.termPane : (el.screenPane && !el.screenPane.hidden ? el.screenPane : document.documentElement);
    const req = target.requestFullscreen || target.webkitRequestFullscreen;
    if (req) {
      try {
        await req.call(target);
        setTimeout(() => { fitScreen(); fitTerm(); }, 80);
        return;
      } catch (e) { /* iframe 内可能被 Permissions Policy 拒绝 → 降级专注模式 */ }
    }
    enterZen(); // iframe / 不支持全屏时的降级
  }

  /* ═══════════════════════════════════════════════════════
     VGA 屏幕适配与焦点
     ═══════════════════════════════════════════════════════ */
  function fitScreen() {
    if (fitScreenRaf) cancelAnimationFrame(fitScreenRaf);
    fitScreenRaf = requestAnimationFrame(() => {
      fitScreenRaf = 0;
      if (el.screenPane.hidden) return;
      const sc = el.screenContainer;
      const wrap = el.screenWrap;
      if (!sc || !wrap || !wrap.clientWidth || !wrap.clientHeight) return;
      const cw = sc.offsetWidth || 1;
      const ch = sc.offsetHeight || 1;
      const availW = wrap.clientWidth - 26;
      const availH = wrap.clientHeight - 22;
      let scale = Math.min(availW / cw, availH / ch);
      scale = clamp(scale, 0.3, 2.0);
      if (Math.abs(scale - 1) < 0.035) scale = 1;
      sc.style.transform = scale === 1 ? "none" : `scale(${scale})`;
    });
  }
  function focusScreen() {
    try { el.screenPane.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }
  function blurScreen() {
    if (!screenFocused) return;
    try { el.screenPane.blur(); } catch (e) { /* ignore */ }
  }
  function initScreenFocus() {
    el.screenPane.addEventListener("mousedown", (e) => {
      if (e.target.closest && e.target.closest("button")) return;
      if (e.button !== 0 && e.pointerType === "mouse") return;
      e.preventDefault();
      focusScreen();
    });
    el.screenPane.addEventListener("focus", () => {
      if (el.screenPane.hidden) { el.screenPane.blur(); return; }
      screenFocused = true;
      el.screenPane.classList.add("screen-focused");
      el.screenHint.textContent = "键盘已捕获 → VGA tty1 · 点击其他区域释放";
      if (vm) { try { vm.keyboard_set_enabled(true); } catch (e) { /* ignore */ } }
    });
    el.screenPane.addEventListener("blur", () => {
      screenFocused = false;
      el.screenPane.classList.remove("screen-focused");
      el.screenHint.textContent = "点击屏幕捕获键盘";
      if (vm) { try { vm.keyboard_set_enabled(false); } catch (e) { /* ignore */ } }
    });
  }

  /* ═══════════════════════════════════════════════════════
     视图切换 / 布局 / 侧栏 / 弹层
     ═══════════════════════════════════════════════════════ */
  function setView(view, persist = true) {
    if (!["term", "screen"].includes(view)) view = "term";
    el.termPane.hidden = view !== "term";
    el.screenPane.hidden = view !== "screen";
    el.viewBtns.forEach((b) => b.classList.toggle("active", b.dataset.view === view));
    if (persist) { settings.view = view; persistSettings(); }
    if (view === "term") {
      if (screenFocused) blurScreen();
    } else {
      closeSearch2(); hideSelTools();
    }
    setTimeout(() => {
      fitScreen();
      fitTerm();
      if (view === "screen") fitScreen();
    }, 40);
  }
  function setSidebar(open, persist = true) {
    const mobile = isMobileLayout();
    sidebarOpen = !!open;
    el.main.classList.toggle("sidebar-open", sidebarOpen && !mobile);
    document.body.classList.toggle("sheet-open", !!(sidebarOpen && mobile));
    el.sidebar.classList.toggle("open", sidebarOpen);
    if (el.sidebarBackdrop) {
      el.sidebarBackdrop.hidden = !(sidebarOpen && mobile);
      el.sidebarBackdrop.classList.toggle("open", sidebarOpen && mobile);
    }
    if (persist && !mobile) { settings.sidebar = sidebarOpen; persistSettings(); }
    setTimeout(() => { fitScreen(); fitTerm(); }, 60);
    if (sidebarOpen) {
      const active = settings.tab || "quick";
      if (active === "files" && booted) refreshFiles();
      else if (active === "network") { syncNetForm(); if (booted) { refreshNetStatus({ quiet: true }); pollSysinfo(true); } }
      else if (active === "system") pollSysinfo(true);
    }
  }
  function openModal(id) {
    hideCtx();
    const node = document.getElementById(id);
    if (!node) return;
    if (!layerStack.includes(id)) layerStack.push(id);
    node.classList.add("open");
    node.setAttribute("aria-hidden", "false");
    if (screenFocused) blurScreen();
  }
  function closeModal(id) {
    if (id === "modalSettings" && settingsDraftActive) {
      settingsDraftActive = false;
      settingsDraft = null;
      applyTheme(settings.theme);
      applyFontSize(settings.fontSize);
    }
    const node = document.getElementById(id);
    if (!node) return;
    node.classList.remove("open");
    node.setAttribute("aria-hidden", "true");
    layerStack = layerStack.filter((x) => x !== id);
    if (id === "modalExport") currentExport = null;
    if (id === "modalName") nameModalAction = null;
  }
  function closeTopLayer() {
    if (sidebarOpen && isMobileLayout()) { setSidebar(false, false); return; }
    const top = layerStack[layerStack.length - 1];
    if (top) closeModal(top);
  }
  function anyLayerOpen() {
    return layerStack.length > 0 || (sidebarOpen && isMobileLayout());
  }
  const TAB_META = {
    quick: ["快捷命令", "系统信息、网络与常用操作"],
    files: ["文件", "共享目录 /mnt/host · 自动持久化"],
    network: ["网络", "中继连接、连通性诊断与 apk 镜像源"],
    system: ["系统", "资源占用与运行信息"],
  };
  function setTab(tab) {
    if (!["quick", "files", "network", "system"].includes(tab)) tab = "quick";
    settings.tab = tab;
    persistSettings();
    el.tabBtns.forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    if (el.rail) $$(".rail-btn[data-rail-tab]", el.rail).forEach((b) => b.classList.toggle("active", b.dataset.railTab === tab));
    const meta = TAB_META[tab] || TAB_META.quick;
    if (el.sidebarTitle) el.sidebarTitle.textContent = meta[0];
    if (el.sidebarSub) el.sidebarSub.textContent = meta[1];
    el.tabPanels.forEach((p) => p.classList.toggle("active", p.dataset.panel === tab));
    if (tab === "files") refreshFiles();
    else if (tab === "network") {
      syncNetForm();
      if (booted) { refreshNetStatus({ quiet: true }); pollSysinfo(true); }
      updateDiagUI();
    } else if (tab === "system") {
      pollSysinfo(true);
    } else if (tab === "quick") {
      renderQuickList();
    }
  }

  /* ═══════════════════════════════════════════════════════
     串口命令：快捷命令 / 检测 / 镜像源
     ═══════════════════════════════════════════════════════ */
  function sendToGuest(data) {
    if (!vm || !booted || paused) return false;
    try { vm.serial0_send(data); return true; } catch (e) { return false; }
  }
  function sendCommand(cmd) {
    if (!vm || !booted) { showToast("系统尚未就绪，请稍候"); return false; }
    if (paused) { showToast("虚拟机已暂停，请先继续运行"); return false; }
    return sendToGuest(String(cmd).replace(/\r?\n/g, " ").trim() + "\r");
  }
  function serialCheck(cmd, timeout = 8000) {
    return new Promise((resolve) => {
      if (!vm || !booted || paused) return resolve({ ok: false, ms: 0, reason: "not-ready" });
      const nonce = (++cmdSeq).toString(36);
      const okMark = `AW_${nonce}_OK`;
      const failMark = `AW_${nonce}_FAIL`;
      const line = `( ${cmd} ) >/dev/null 2>&1 && echo ${okMark} || echo ${failMark}`;
      const t0 = performance.now();
      if (!sendToGuest(line + "\r")) return resolve({ ok: false, ms: 0, reason: "not-ready" });
      const timer = setInterval(() => {
        const plain = stripForMatch(serialDecoded);
        const lines = plain.split("\n");
        // 必须以独立成行的形式匹配，避免命中命令回显里的标记字符串
        if (lines.some((l) => l.trim() === okMark)) {
          clearInterval(timer);
          resolve({ ok: true, ms: Math.round(performance.now() - t0) });
        } else if (lines.some((l) => l.trim() === failMark)) {
          clearInterval(timer);
          resolve({ ok: false, ms: Math.round(performance.now() - t0) });
        } else if (performance.now() - t0 > timeout) {
          clearInterval(timer);
          resolve({ ok: false, ms: timeout, timeout: true });
        }
      }, 100);
    });
  }
  function mirrorCmd(key) {
    const base = (MIRRORS[key] || MIRRORS.aliyun).base;
    return `printf '%s\\n' '${base}/main' '${base}/community' > /etc/apk/repositories`;
  }
  function syncMirrorUI() {
    if (el.mirrorSelect) el.mirrorSelect.value = settings.apkMirror;
    if (el.setMirror) el.setMirror.value = settings.apkMirror;
  }
  async function applyMirror(key, opts = {}) {
    if (!MIRRORS[key]) key = "aliyun";
    const withUpdate = !!opts.withUpdate;
    const silent = !!opts.silent;
    settings.apkMirror = key;
    persistSettings();
    syncMirrorUI();
    renderQuickList();
    if (!vm || !booted) {
      if (!silent) showToast(`已选择 ${MIRRORS[key].name} 镜像源，启动后生效`);
      return { ok: false, deferred: true };
    }
    if (paused) {
      if (!silent) showToast("虚拟机已暂停，请先继续运行");
      return { ok: false };
    }
    if (!silent) showToast(`正在写入 ${MIRRORS[key].name} 镜像源…`);
    const r = await serialCheck(mirrorCmd(key), 6000);
    if (!r.ok) {
      if (!silent) showToast("写入镜像源失败，请查看终端输出");
      return { ok: false };
    }
    if (!silent) showToast(`已切换为 ${MIRRORS[key].name} 镜像源`);
    if (withUpdate) {
      showToast("正在 apk update（索引较大，请稍候）…", 5000);
      const u = await serialCheck("apk update", 150000);
      if (u.ok) { showToast("apk update 完成，索引已更新"); return { ok: true, update: true, ms: u.ms }; }
      showToast(u.timeout ? "apk update 超时（网络较慢）" : "apk update 失败，请查看终端");
      return { ok: true, update: false, ms: u.ms };
    }
    return { ok: true };
  }

  /* ── 快捷命令 ───────────────────────────────────────── */
  function presetCommands() {
    return [
      { id: "sysinfo", name: "系统信息", cmd: "uname -a && cat /etc/os-release" },
      { id: "disk", name: "磁盘与内存", cmd: "df -h / && free -m" },
      { id: "netinfo", name: "网络信息", cmd: "ip -4 addr show eth0 | grep inet; ip route | head -3; cat /etc/resolv.conf" },
      { id: "mirror", name: "切换 apk 国内源", cmd: "__MIRROR__" },
      { id: "hostls", name: "查看共享目录", cmd: "ls -la /mnt/host" },
      { id: "tools", name: "安装常用工具", cmd: "apk update && apk add --no-cache fastfetch figlet htop curl" },
      { id: "fastfetch", name: "安装并运行 fastfetch", cmd: "apk add --no-cache fastfetch && fastfetch" },
      { id: "procs", name: "查看进程列表", cmd: "ps" },
    ];
  }
  function buildQuickItems() {
    const items = presetCommands().map((p) => Object.assign({}, p, { custom: false }));
    customShortcuts.forEach((c, idx) => items.push({ id: "custom-" + idx, name: c.name, cmd: c.cmd, custom: true, idx }));
    return items;
  }
  function renderQuickList() {
    if (!el.quickList) return;
    quickItems = buildQuickItems();
    el.quickList.textContent = "";
    quickItems.forEach((item) => {
      const displayCmd = item.cmd === "__MIRROR__"
        ? `printf … > /etc/apk/repositories  (${(MIRRORS[settings.apkMirror] || MIRRORS.aliyun).name})`
        : item.cmd.split("\n")[0];
      const li = document.createElement("li");
      li.className = "cmd-item";
      const runBtn = document.createElement("button");
      runBtn.type = "button";
      runBtn.className = "cmd-run";
      runBtn.title = "点击向终端发送命令";
      const nm = document.createElement("span");
      nm.className = "cmd-name";
      nm.textContent = item.name;
      const cd = document.createElement("span");
      cd.className = "cmd-code";
      cd.textContent = displayCmd;
      runBtn.append(nm, cd);
      runBtn.addEventListener("click", () => runQuickCommand(item));
      li.append(runBtn);
      if (item.custom) {
        const del = document.createElement("button");
        del.type = "button";
        del.className = "cmd-del";
        del.title = "删除自定义命令";
        del.setAttribute("aria-label", "删除 " + item.name);
        del.textContent = "×";
        del.addEventListener("click", () => {
          customShortcuts.splice(item.idx, 1);
          persistShortcuts();
          renderQuickList();
          showToast("已删除自定义命令");
        });
        li.append(del);
      }
      el.quickList.append(li);
    });
  }
  function runQuickCommand(item) {
    if (!vm || !booted) { showToast("系统尚未就绪，请稍候"); return; }
    if (paused) { showToast("虚拟机已暂停，请先继续运行"); return; }
    if (item.cmd === "__MIRROR__") {
      const cmd = mirrorCmd(settings.apkMirror);
      sendToGuest(cmd + "\r");
      showToast(`已发送 ${(MIRRORS[settings.apkMirror] || MIRRORS.aliyun).name} 源配置命令`);
      if (!el.termPane.hidden) term.focus({ preventScroll: true });
      return;
    }
    const lines = item.cmd.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    lines.forEach((l, i) => setTimeout(() => { if (vm && booted && !paused) sendToGuest(l + "\r"); }, i * 40));
    showToast(`已发送：${item.name}`, 1600);
    if (!el.termPane.hidden) term.focus({ preventScroll: true });
  }
  function initQuickCommands() {
    el.quickForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const name = el.quickName.value.trim().slice(0, 30);
      const cmd = el.quickCmd.value.trim().slice(0, 500);
      if (!cmd) { showToast("请填写命令内容"); el.quickCmd.focus(); return; }
      if (customShortcuts.length >= 30) { showToast("自定义命令数量已达上限（30 条）"); return; }
      customShortcuts.push({ name: name || cmd.slice(0, 24), cmd });
      persistShortcuts();
      renderQuickList();
      el.quickName.value = "";
      el.quickCmd.value = "";
      showToast("已添加自定义命令");
    });
    renderQuickList();
  }

  /* ── 网络面板：模式、检测、镜像 ─────────────────────── */
  function syncNetForm() {
    const mode = settings.netMode || "auto";
    el.netRadios.forEach((r) => { r.checked = r.value === mode; });
    if (el.netCustomUrl) el.netCustomUrl.value = settings.customRelay || "";
    if (el.netCustomField) el.netCustomField.hidden = mode !== "custom";
    syncMirrorUI();
    updateNetUI();
  }
  function updateDiagUI() {
    Object.keys(diagState).forEach((key) => {
      const row = el.diagList ? el.diagList.querySelector(`[data-check="${key}"]`) : null;
      if (row) row.dataset.state = diagState[key].state;
      const d = document.getElementById("diag-" + key);
      if (d) d.textContent = diagState[key].detail;
    });
    const busy = diagRunning;
    $$("#diagList [data-run]").forEach((b) => { b.disabled = busy; });
    if (el.btnNetDiagAll) { el.btnNetDiagAll.disabled = busy; el.btnNetDiagAll.textContent = busy ? "检测中…" : "一键检测全部"; }
  }
  const DIAG_DEFS = {
    gw: { cmd: "ping -c 1 -W 2 10.0.2.2", timeout: 7000 },
    dns: { cmd: "nslookup example.com", timeout: 9000 },
    https: { cmd: "wget -q -T 10 -O /dev/null https://example.com", timeout: 22000 },
    apk: { cmd: "apk update", timeout: 150000 },
  };
  async function runCheck(key) {
    const def = DIAG_DEFS[key];
    if (!def) return { ok: false };
    if (!vm || !booted) {
      diagState[key] = { state: "fail", detail: "系统未就绪" };
      updateDiagUI();
      return { ok: false };
    }
    diagState[key] = { state: "running", detail: "检测中…" };
    updateDiagUI();
    const res = await serialCheck(def.cmd, def.timeout);
    if (res.reason === "not-ready") diagState[key] = { state: "fail", detail: "系统未就绪" };
    else if (res.ok) diagState[key] = { state: "ok", detail: res.ms + " ms" };
    else diagState[key] = { state: "fail", detail: res.timeout ? `超时（${Math.round(res.ms / 1000)}s）` : `失败（${res.ms} ms）` };
    updateDiagUI();
    return res;
  }
  async function runAllChecks() {
    if (diagRunning) return;
    if (!vm || !booted) { showToast("系统尚未就绪，请稍候"); return; }
    diagRunning = true;
    updateDiagUI();
    const results = {};
    for (const key of ["gw", "dns", "https", "apk"]) {
      results[key] = await runCheck(key);
    }
    diagRunning = false;
    updateDiagUI();
    const passed = Object.values(diagState).filter((d) => d.state === "ok").length;
    showToast(`检测完成：${passed}/4 项通过`);
    return results;
  }
  function initNetworkPanel() {
    el.netRadios.forEach((r) => r.addEventListener("change", () => {
      const mode = el.netRadios.find((x) => x.checked)?.value || "auto";
      el.netCustomField.hidden = mode !== "custom";
    }));
    el.btnNetProbe.addEventListener("click", async () => {
      const res = await refreshNetStatus();
      if (!effectiveRelay()) showToast("网络已关闭");
      else if (res && res.ok) showToast(`中继可用（${res.ms} ms）`);
      else showToast("仍无法连接中继，可切换模式或地址");
    });
    el.btnNetRestart.addEventListener("click", async () => {
      const mode = el.netRadios.find((x) => x.checked)?.value || "auto";
      const custom = (el.netCustomUrl.value || "").trim();
      if (mode === "custom" && !/^wss?:\/\//i.test(custom)) {
        showToast("自定义中继地址需以 ws:// 或 wss:// 开头");
        el.netCustomUrl.focus();
        return;
      }
      const changed = mode !== settings.netMode || (mode === "custom" && custom !== settings.customRelay);
      settings.netMode = mode;
      settings.customRelay = custom;
      persistSettings();
      if (screenFocused) blurScreen();
      if (changed || !vm) {
        showToast("网络设置已保存，正在按新配置重启…");
        await restartVM("应用网络设置");
      } else {
        showToast("网络设置未变化");
      }
    });
    el.diagList.addEventListener("click", (e) => {
      const b = e.target.closest("[data-run]");
      if (!b || diagRunning) return;
      if (b.dataset.run === "apk" && !diagRunning) {
        diagRunning = true;
        updateDiagUI();
        runCheck(b.dataset.run).finally(() => { diagRunning = false; updateDiagUI(); });
      } else {
        runCheck(b.dataset.run);
      }
    });
    el.btnNetDiagAll.addEventListener("click", () => { runAllChecks(); });
    el.btnMirrorApply.addEventListener("click", () => {
      applyMirror(el.mirrorSelect.value, { withUpdate: true });
    });
    el.btnNetRefresh.addEventListener("click", () => pollSysinfo(true));
  }

  /* ═══════════════════════════════════════════════════════
     系统信息（guest 内 aw-agent 写入 9p 共享目录）
     ═══════════════════════════════════════════════════════ */
  async function readSysinfo() {
    if (!vm || !booted) return null;
    try {
      const data = await vm.read_file("/.aw-sysinfo");
      if (!data || !data.length) return null;
      const txt = new TextDecoder().decode(data);
      const obj = {};
      txt.split(/\r?\n/).forEach((line) => {
        const i = line.indexOf("=");
        if (i > 0) obj[line.slice(0, i).trim()] = line.slice(i + 1).trim();
      });
      if (!obj.kernel && !obj.mem && !obj.ip) return null;
      return obj;
    } catch (e) { return null; }
  }
  function updateSysUI() {
    const info = sysinfo;
    if (info) {
      const mem = (info.mem || "").split(/\s+/).map(Number);
      const memTotalKb = mem[0] || 0, memAvailKb = mem[1] || 0;
      if (memTotalKb > 0) {
        const usedKb = Math.max(0, memTotalKb - memAvailKb);
        const pct = Math.round((usedKb / memTotalKb) * 100);
        el.metricMem.textContent = fmtBytes(usedKb * 1024);
        el.metricMem.title = `已用 ${fmtBytes(usedKb * 1024)} / 共 ${fmtBytes(memTotalKb * 1024)}`;
        el.statMem.textContent = `${fmtBytes(usedKb * 1024)} / ${fmtBytes(memTotalKb * 1024)}`;
        el.statMemPct.textContent = `${pct}% 已用`;
      }
      const disk = (info.disk || "").split(/\s+/).map(Number);
      const diskUsedKb = disk[0] || 0, diskTotalKb = disk[1] || 0, diskAvailKb = disk[2] || 0;
      if (diskTotalKb > 0) {
        const pct = Math.round((diskUsedKb / diskTotalKb) * 100);
        el.metricDisk.textContent = fmtBytes(diskAvailKb * 1024) + " 空闲";
        el.metricDisk.title = `已用 ${fmtBytes(diskUsedKb * 1024)} / 共 ${fmtBytes(diskTotalKb * 1024)}`;
        el.statDisk.textContent = fmtBytes(diskAvailKb * 1024);
        el.statDiskPct.textContent = `${pct}% 已用 · 共 ${fmtBytes(diskTotalKb * 1024)}`;
      }
      if (info.procs) el.statProcs.textContent = String(info.procs);
      if (info.load) el.statLoad.textContent = info.load.split(/\s+/).slice(0, 2).map((n) => Number(n).toFixed(2)).join(" ");
      if (info.kernel) el.sysKernel.textContent = "Linux " + info.kernel;
      if (el.gIp) el.gIp.textContent = info.ip || "未获取（等待 DHCP）";
      if (el.gGw) el.gGw.textContent = info.gw || "—";
      if (el.gDns) el.gDns.textContent = info.dns || "—";
    }
  }
  async function pollSysinfo(force = false) {
    if (document.hidden && !force) return;
    if (!vm || !booted) { updateSysUI(); return; }
    if (sysPollBusy) return;
    sysPollBusy = true;
    try {
      const info = await readSysinfo();
      if (info) { sysinfo = info; updateSysUI(); }
    } finally {
      sysPollBusy = false;
    }
  }

  /* ═══════════════════════════════════════════════════════
     文件面板（9p 共享目录）
     ═══════════════════════════════════════════════════════ */
  function join9p(dir, name) {
    const d = dir === "/" ? "" : String(dir).replace(/\/+$/, "");
    return d + "/" + name;
  }
  function sanitizeName(name) {
    return String(name || "")
      .replace(/[\/\\\0-\x1f\x7f]/g, "_")
      .replace(/^\.+/, "")
      .slice(0, 120) || "file";
  }
  function normalizeSharedPath(input) {
    let p = String(input || "").trim();
    if (!p) return null;
    p = p.replace(/^\/mnt\/host(?=\/|$)/, "");
    if (!p.startsWith("/")) p = "/" + p;
    p = p.replace(/\/+/g, "/");
    if (p.includes("\0")) return null;
    if (p.split("/").some((seg) => seg === "..")) return null;
    return p === "" ? "/" : p;
  }
  async function listDir(dir) {
    if (!vm || !booted || !vm.fs9p) return null;
    try {
      const names = vm.fs9p.read_dir(dir) || [];
      const out = [];
      for (const name of names) {
        if (!name || name === "." || name === ".." || name === ".aw-sysinfo") continue;
        const p = join9p(dir, name);
        let isDir = false, size = null;
        try {
          const sp = vm.fs9p.SearchPath(p);
          if (sp && sp.id !== -1) {
            isDir = typeof vm.fs9p.IsDirectory === "function" ? vm.fs9p.IsDirectory(sp.id) : false;
            if (!isDir) {
              const ino = vm.fs9p.GetInode(sp.id);
              if (ino && typeof ino.size === "number") size = ino.size;
            }
          }
        } catch (e) { /* ignore */ }
        out.push({ name, path: p, isDir, size });
      }
      out.sort((a, b) => (a.isDir === b.isDir) ? a.name.localeCompare(b.name) : (a.isDir ? -1 : 1));
      return out;
    } catch (e) { return null; }
  }
  function renderCrumbs() {
    el.fileCrumbs.textContent = "";
    const root = document.createElement("button");
    root.type = "button";
    root.className = "crumb" + (fileCwd === "/" ? " current" : "");
    root.textContent = "/mnt/host";
    root.addEventListener("click", () => navigateFiles("/"));
    el.fileCrumbs.append(root);
    if (fileCwd !== "/") {
      const segs = fileCwd.split("/").filter(Boolean);
      let acc = "";
      segs.forEach((seg) => {
        acc += "/" + seg;
        const sep = document.createElement("span");
        sep.className = "crumb-sep";
        sep.textContent = "/";
        const b = document.createElement("button");
        b.type = "button";
        b.className = "crumb" + (acc === fileCwd ? " current" : "");
        b.textContent = seg;
        const target = acc;
        b.addEventListener("click", () => navigateFiles(target));
        el.fileCrumbs.append(sep, b);
      });
    }
  }
  function renderFiles() {
    el.fileList.textContent = "";
    renderCrumbs();
    updatePersistUI();
    if (!vm || !booted) {
      el.fileEmptyHint.hidden = false;
      el.fileEmptyHint.textContent = "系统启动后可浏览 /mnt/host 共享目录。";
      return;
    }
    if (!fileEntries.length) {
      el.fileEmptyHint.hidden = false;
      el.fileEmptyHint.textContent = "当前目录为空：拖拽文件到下方上传，或点“新建文本 / 新建文件夹”。";
      return;
    }
    el.fileEmptyHint.hidden = true;
    fileEntries.forEach((entry) => {
      const li = document.createElement("li");
      li.className = "file-row";
      li.dataset.kind = entry.isDir ? "dir" : "file";
      const ico = document.createElement("span");
      ico.className = "file-ico" + (entry.isDir ? " dir" : "");
      ico.innerHTML = `<svg class="ico"><use href="${entry.isDir ? "#i-folder-open" : "#i-file"}"/></svg>`;
      const nameBtn = document.createElement("button");
      nameBtn.type = "button";
      nameBtn.className = "file-name";
      nameBtn.textContent = entry.name;
      nameBtn.title = entry.isDir ? "打开目录" : "预览 / 导出";
      nameBtn.addEventListener("click", () => {
        if (entry.isDir) navigateFiles(entry.path);
        else exportFromGuest(entry.path, entry.name);
      });
      const size = document.createElement("span");
      size.className = "file-size";
      size.textContent = entry.isDir ? "目录" : (entry.size == null ? "—" : fmtBytes(entry.size));
      li.append(ico, nameBtn, size);

      const actions = document.createElement("span");
      actions.className = "file-acts";

      // 重命名
      const ren = document.createElement("button");
      ren.type = "button";
      ren.className = "file-act file-rename";
      ren.title = "重命名";
      ren.setAttribute("aria-label", "重命名 " + entry.name);
      ren.innerHTML = '<svg class="ico"><use href="#i-edit"/></svg>';
      ren.addEventListener("click", () => {
        openNameModal({
          title: entry.isDir ? "重命名文件夹" : "重命名文件",
          sub: "位于 /mnt/host" + (fileCwd === "/" ? "" : fileCwd),
          value: entry.name,
          placeholder: "新名称",
          confirmLabel: "重命名",
          onConfirm: async (val) => {
            const ok = await persistRename(entry.path, val);
            if (ok) { refreshFiles(); showToast("已重命名：" + val); }
            return ok;
          },
        });
      });
      actions.append(ren);

      // 下载
      if (!entry.isDir) {
        const dl = document.createElement("button");
        dl.type = "button";
        dl.className = "file-act file-download";
        dl.title = "下载文件";
        dl.setAttribute("aria-label", "下载 " + entry.name);
        dl.innerHTML = '<svg class="ico"><use href="#i-download"/></svg>';
        dl.addEventListener("click", () => downloadGuestFile(entry.path, entry.name));
        actions.append(dl);
      }

      // 删除（两步确认，不使用 confirm 弹窗）
      const del = document.createElement("button");
      del.type = "button";
      del.className = "file-act file-del";
      del.title = "删除";
      del.setAttribute("aria-label", "删除 " + entry.name);
      del.innerHTML = '<svg class="ico"><use href="#i-trash"/></svg>';
      let delTimer = 0;
      const resetDel = () => {
        clearTimeout(delTimer);
        del.classList.remove("confirm");
        del.innerHTML = '<svg class="ico"><use href="#i-trash"/></svg>';
        del.title = "删除";
      };
      del.addEventListener("click", async () => {
        if (!del.classList.contains("confirm")) {
          del.classList.add("confirm");
          del.textContent = "确认删除";
          del.title = "再次点击确认删除";
          delTimer = setTimeout(resetDel, 3200);
          return;
        }
        clearTimeout(delTimer);
        const ok = await persistDeletePath(entry.path);
        refreshFiles();
        showToast(ok ? "已删除：" + entry.name : "删除失败：" + entry.name);
      });
      actions.append(del);
      li.append(actions);
      el.fileList.append(li);
    });
  }
  async function refreshFiles() {
    if (!vm || !booted) { fileEntries = []; renderFiles(); return; }
    const entries = await listDir(fileCwd);
    if (entries == null) {
      fileEntries = [];
      renderFiles();
      return;
    }
    fileEntries = entries;
    renderFiles();
  }
  function navigateFiles(dir) {
    if (!dir || !dir.startsWith("/")) dir = "/";
    dir = dir.replace(/\/+/g, "/");
    if (dir.split("/").some((s) => s === "..")) return;
    fileCwd = dir.length > 1 ? dir.replace(/\/+$/, "") : "/";
    refreshFiles();
  }
  function looksLikeText(bytes) {
    const n = Math.min(bytes.length, 4096);
    for (let i = 0; i < n; i++) {
      if (bytes[i] === 0) return false;
    }
    return true;
  }
  function bytesToBase64(bytes) {
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(bytes.length, i + chunk)));
    }
    return btoa(bin);
  }
  function triggerDownload(name, data, mime) {
    try {
      const blob = data instanceof Blob ? data : new Blob([data], { type: mime || "application/octet-stream" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name || "download.bin";
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 8000);
      return true;
    } catch (e) { return false; }
  }
  function openExportModal(title, name, text, opts = {}) {
    const isText = opts.isText !== false;
    currentExport = { name: name || "export.txt", text: text || "", bytes: opts.bytes || null, isText, noDownload: !!opts.noDownload };
    el.exportTitle.textContent = title || "导出内容";
    el.exportSub.textContent = opts.sub || (isText ? "文本内容 · 可复制或下载" : "Base64 内容 · 二进制文件");
    el.exportText.value = text || "";
    el.exportDownload.hidden = !!opts.noDownload;
    openModal("modalExport");
  }
  async function exportFromGuest(path, name) {
    if (!vm || !booted) { showToast("系统尚未就绪"); return; }
    const safePath = normalizeSharedPath(path);
    if (!safePath || safePath === "/") { showToast("路径不合法或超出共享目录：" + String(path).slice(0, 60)); return; }
    path = safePath;
    try {
      const data = await vm.read_file(path);
      if (!data || !data.length) { showToast("文件为空或不存在：" + path); return; }
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
      const isText = looksLikeText(bytes);
      const text = isText ? new TextDecoder().decode(bytes) : bytesToBase64(bytes);
      openExportModal(name, name, text, {
        isText,
        bytes,
        sub: isText ? `文本 · ${fmtBytes(bytes.length)}` : `二进制 · ${fmtBytes(bytes.length)} · 以 Base64 显示`,
      });
    } catch (e) {
      showToast(`读取失败：共享目录中不存在 ${path}`);
    }
  }
  function downloadGuestFile(path, name) {
    if (!vm || !booted) { showToast("系统尚未就绪"); return; }
    const safePath = normalizeSharedPath(path);
    if (!safePath || safePath === "/") { showToast("路径不合法或超出共享目录：" + String(path).slice(0, 60)); return; }
    path = safePath;
    vm.read_file(path).then((data) => {
      if (!data || !data.length) { showToast("文件为空或不存在：" + path); return; }
      const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
      const ok = triggerDownload(name, bytes);
      showToast(ok ? "已请求下载；若未开始，点击文件名可复制或再次导出" : "下载被浏览器拦截，点击文件名复制或导出", 4200);
    }).catch(() => showToast("读取失败：" + path));
  }
  async function uploadFiles(files) {
    if (!vm || !booted) { showToast("系统尚未就绪，请稍候"); return; }
    const list = Array.from(files || []);
    if (!list.length) return;
    let okCount = 0;
    for (const file of list) {
      if (file.size > PERSIST_MAX_FILE) { showToast(`跳过过大文件：${file.name}（>64MB）`); continue; }
      const safe = sanitizeName(file.name);
      try {
        const buf = new Uint8Array(await file.arrayBuffer());
        await persistWriteFile(join9p(fileCwd, safe), buf);
        okCount++;
      } catch (e) {
        showToast(`上传失败：${safe}`);
      }
    }
    el.fileInput.value = "";
    if (okCount) showToast(`已上传 ${okCount} 个文件到 /mnt/host${fileCwd === "/" ? "" : fileCwd}${persistEnabled() ? "（已持久化）" : ""}`);
    refreshFiles();
  }
  async function readGuestPath() {
    if (!vm || !booted) { showToast("系统尚未就绪"); return; }
    const p = normalizeSharedPath(el.guestPath.value);
    if (!p || p === "/") { showToast("请输入共享目录内的文件路径，如 /mnt/host/hello.txt"); el.guestPath.focus(); return; }
    await exportFromGuest(p, p.split("/").pop() || "file");
  }
  function initFilesPanel() {
    el.btnFileRefresh.addEventListener("click", refreshFiles);
    el.dropzone.addEventListener("click", () => el.fileInput.click());
    el.dropzone.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); el.fileInput.click(); }
    });
    el.fileInput.addEventListener("change", () => uploadFiles(el.fileInput.files));
    ["dragenter", "dragover"].forEach((ev) => {
      el.dropzone.addEventListener(ev, (e) => { e.preventDefault(); el.dropzone.classList.add("drag"); });
    });
    ["dragleave", "dragend"].forEach((ev) => {
      el.dropzone.addEventListener(ev, () => el.dropzone.classList.remove("drag"));
    });
    el.dropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      el.dropzone.classList.remove("drag");
      if (e.dataTransfer && e.dataTransfer.files) uploadFiles(e.dataTransfer.files);
    });
    ["dragover", "drop"].forEach((ev) => window.addEventListener(ev, (e) => e.preventDefault()));
    el.btnGuestRead.addEventListener("click", readGuestPath);
    el.guestPath.addEventListener("keydown", (e) => { if (e.key === "Enter") readGuestPath(); });
    el.btnTextImport.addEventListener("click", () => {
      el.importName.value = "";
      el.importText.value = "";
      openModal("modalImport");
      setTimeout(() => el.importName.focus(), 50);
    });
    if (el.btnNewFolder) {
      el.btnNewFolder.addEventListener("click", () => {
        if (!vm || !booted) { showToast("系统尚未就绪，请稍候"); return; }
        openNameModal({
          title: "新建文件夹",
          sub: "位于 /mnt/host" + (fileCwd === "/" ? "" : fileCwd) + " · 自动保存到本地",
          placeholder: "文件夹名称，如 docs",
          confirmLabel: "创建",
          onConfirm: createFolderFromModal,
        });
      });
    }
    if (el.btnPersistClear) {
      el.btnPersistClear.addEventListener("click", async () => {
        if (!persist.clearArmed) {
          persist.clearArmed = true;
          el.btnPersistClear.textContent = "确认清空";
          el.btnPersistClear.classList.add("danger");
          setTimeout(() => {
            persist.clearArmed = false;
            if (el.btnPersistClear) { el.btnPersistClear.textContent = "清空"; el.btnPersistClear.classList.remove("danger"); }
          }, 3200);
          return;
        }
        persist.clearArmed = false;
        el.btnPersistClear.textContent = "清空";
        el.btnPersistClear.classList.remove("danger");
        await persistClearAll();
        showToast("已清空共享目录与本地持久化数据");
      });
    }
    el.importSave.addEventListener("click", async () => {
      if (!vm || !booted) { showToast("系统尚未就绪，请稍候"); return; }
      const safe = sanitizeName(el.importName.value.trim() || "notes.txt");
      const text = el.importText.value;
      try {
        const bytes = new TextEncoder().encode(text);
        await persistWriteFile(join9p(fileCwd, safe), bytes);
        closeModal("modalImport");
        showToast(`已写入 /mnt/host${fileCwd === "/" ? "" : fileCwd}/${safe}${persistEnabled() ? "（已持久化）" : ""}`);
        refreshFiles();
      } catch (e) {
        showToast("写入失败，请重试");
      }
    });
  }

  /* ═══════════════════════════════════════════════════════
     文件持久化：共享目录 /mnt/host ⇄ 浏览器 IndexedDB
     ─ 浏览器上传 / 导入 / 新建 / 重命名的文件与 guest 内写入的文件，
       都会同步到本机 IndexedDB；刷新页面或重启虚拟机后自动恢复到 9p 共享目录。
     ─ 仅保存在本机浏览器，不上传、不收集。
     ═══════════════════════════════════════════════════════ */
  const FSDB_NAME = "alpine-web-fs";
  const FSDB_STORE = "nodes";
  const FSDB_VER = 1;
  const PERSIST_MAX_FILE = 64 * 1024 * 1024;      // 单文件上限（与上传上限一致）
  const PERSIST_MAX_TOTAL = 192 * 1024 * 1024;    // 本地持久化总上限
  const PERSIST_HASH_LIMIT = 512 * 1024;          // ≤512KB 的文件每次扫描校验内容哈希
  const persist = {
    supported: false, opening: null, ready: false, restoring: false,
    index: new Map(), scanBusy: false, lastScan: 0, savedBytes: 0,
    error: "", warnedQuota: false, clearArmed: false,
  };
  let fsdb = null;
  let nameModalAction = null;

  function openFsDB() {
    return new Promise((resolve) => {
      if (!("indexedDB" in window)) { persist.error = "浏览器不支持 IndexedDB"; resolve(false); return; }
      let settled = false;
      const done = (v) => { if (!settled) { settled = true; resolve(v); } };
      const timer = setTimeout(() => { if (!fsdb) { persist.error = "打开超时"; done(false); } }, 3000);
      let req;
      try { req = indexedDB.open(FSDB_NAME, FSDB_VER); }
      catch (e) { clearTimeout(timer); persist.error = "被浏览器限制"; done(false); return; }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(FSDB_STORE)) db.createObjectStore(FSDB_STORE, { keyPath: "path" });
      };
      req.onsuccess = () => {
        clearTimeout(timer);
        fsdb = req.result;
        fsdb.onversionchange = () => { try { fsdb.close(); } catch (e) { /* ignore */ } fsdb = null; };
        fsdb.onclose = () => { fsdb = null; };
        persist.error = "";
        done(true);
      };
      req.onerror = () => { clearTimeout(timer); persist.error = "无法打开本地存储"; done(false); };
      req.onblocked = () => { clearTimeout(timer); persist.error = "本地存储被占用"; done(false); };
    });
  }
  function ensureFsDB() {
    if (fsdb) { persist.supported = true; return Promise.resolve(true); }
    if (persist.opening) return persist.opening;
    persist.opening = openFsDB()
      .then((ok) => { persist.opening = null; persist.supported = ok; updatePersistUI(); return ok; })
      .catch(() => { persist.opening = null; persist.supported = false; updatePersistUI(); return false; });
    return persist.opening;
  }
  function idbReq(mode, fn) {
    return new Promise((resolve, reject) => {
      if (!fsdb) { reject(new Error("db closed")); return; }
      let req;
      try {
        const tx = fsdb.transaction(FSDB_STORE, mode);
        req = fn(tx.objectStore(FSDB_STORE));
      } catch (e) { reject(e); return; }
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("idb error"));
    });
  }
  const idbPut = (node) => idbReq("readwrite", (st) => st.put(node));
  const idbDelete = (path) => idbReq("readwrite", (st) => st.delete(path));
  const idbClear = () => idbReq("readwrite", (st) => st.clear());
  const idbGetAll = () => idbReq("readonly", (st) => st.getAll());

  function persistEnabled() { return persist.supported && settings.persistFiles !== false; }
  function parentPathOf(path) {
    const i = String(path).lastIndexOf("/");
    return i <= 0 ? "/" : path.slice(0, i);
  }
  function hashBytes(bytes) {
    let h = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(16);
  }
  function isPersistPath(path) {
    if (!path || path[0] !== "/" || path === "/") return false;
    const segs = path.slice(1).split("/");
    return !segs.some((s) => !s || s === "." || s === ".." || s.startsWith(".aw-"));
  }
  function handlePersistError(e) {
    const name = e && e.name ? e.name : "";
    if (name === "QuotaExceededError") {
      persist.error = "存储空间不足";
      if (!persist.warnedQuota) { persist.warnedQuota = true; showToast("浏览器本地存储空间不足，部分文件未能持久化", 3600); }
    } else { persist.error = "写入失败"; }
    updatePersistUI();
  }
  function updatePersistUI() {
    const enabled = settings.persistFiles !== false;
    let state = "idle", text = "";
    if (persist.opening) { state = "idle"; text = "正在初始化本地存储…"; }
    else if (!persist.supported) { state = "error"; text = "本地持久化不可用" + (persist.error ? "（" + persist.error + "）" : ""); }
    else if (!enabled) { state = "off"; text = "持久化已关闭 · 仅本次会话有效"; }
    else if (persist.restoring) { state = "busy"; text = "正在恢复本地文件…"; }
    else if (!persist.ready) { state = "idle"; text = "启动后自动恢复 /mnt/host 文件"; }
    else {
      state = persist.scanBusy ? "busy" : "on";
      let n = 0;
      persist.index.forEach((v) => { if (v.kind === "file") n++; });
      text = `已持久化 ${n} 个文件 · ${fmtBytes(persist.savedBytes)}` + (persist.scanBusy ? " · 同步中…" : "");
    }
    if (el.persistStatus) el.persistStatus.textContent = text;
    if (el.persistBar) el.persistBar.dataset.state = state;
    if (el.persistUsage) {
      el.persistUsage.textContent = persist.supported
        ? (enabled ? `${fmtBytes(persist.savedBytes)} · ${persist.index.size} 项 · 仅保存在本机浏览器` : "已关闭")
        : (enabled ? "不可用" : "已关闭");
    }
    if (el.persistChip) {
      let chipState = "idle", chipText = "本地存储";
      if (persist.supported && enabled && persist.ready) {
        let n = 0;
        persist.index.forEach((v) => { if (v.kind === "file") n++; });
        chipState = persist.scanBusy ? "busy" : "on";
        chipText = n ? `已存 ${n} 个文件` : "已启用持久化";
      } else if (!persist.supported && !persist.opening) { chipState = "error"; chipText = "持久化不可用"; }
      else if (!enabled) { chipState = "off"; chipText = "持久化已关闭"; }
      el.persistChip.dataset.state = chipState;
      if (el.persistChipText) el.persistChipText.textContent = chipText;
    }
  }
  /* 在 9p 中逐级创建目录（浏览器侧创建，owner=root，guest 可写入） */
  async function ensure9pDir(path) {
    const fs = vm.fs9p;
    path = String(path || "/");
    if (path === "/" || path === "") return 0;
    let sp = fs.SearchPath(path);
    if (sp && sp.id !== -1) {
      if (!fs.IsDirectory(sp.id)) throw new Error("同名文件已存在");
      return sp.id;
    }
    const parentId = await ensure9pDir(parentPathOf(path));
    const name = path.split("/").pop();
    const id = fs.CreateDirectory(name, parentId);
    if (persist.ready && persistEnabled() && isPersistPath(path)) {
      try {
        const old = persist.index.get(path);
        await idbPut({ path, kind: "dir", updatedAt: Date.now() });
        if (old && old.size) persist.savedBytes = Math.max(0, persist.savedBytes - old.size);
        persist.index.set(path, { kind: "dir", size: 0 });
      } catch (e) { handlePersistError(e); }
    }
    return id;
  }
  /* 删除 9p 节点（文件或递归目录）
     注意：libv86 压缩版 fs9p.DeleteNode 在 SearchPath 上取 name 有缺陷，这里用 Search/Unlink 自行实现 */
  function delete9pNode(path) {
    const fs = vm.fs9p;
    const parts = String(path || "").split("/").filter(Boolean);
    if (!parts.length) return false;
    let parentId = 0;
    for (let i = 0; i < parts.length - 1; i++) {
      const nid = fs.Search(parentId, parts[i]);
      if (nid === -1 || !fs.IsDirectory(nid)) return false;
      parentId = nid;
    }
    const name = parts[parts.length - 1];
    const id = fs.Search(parentId, name);
    if (id === -1) return false;
    if (fs.IsDirectory(id)) {
      let children = [];
      try { children = (fs.read_dir(path) || []).slice(); } catch (e) { children = []; }
      for (const child of children) delete9pNode(path.replace(/\/+$/, "") + "/" + child);
    }
    try { return fs.Unlink(parentId, name) === 0; } catch (e) { return false; }
  }
  /* 只写 9p（不写 IndexedDB） */
  async function write9pFile(path, bytes) {
    const fs = vm.fs9p;
    const parentId = await ensure9pDir(parentPathOf(path));
    const name = path.split("/").pop();
    const sp = fs.SearchPath(path);
    if (sp && sp.id !== -1) delete9pNode(path);
    await fs.CreateBinaryFile(name, parentId, bytes);
  }
  /* 写文件到共享目录并同步到 IndexedDB */
  async function persistWriteFile(path, bytes) {
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    await write9pFile(path, data);
    if (persistEnabled() && persist.ready && isPersistPath(path)) {
      try {
        const sig = hashBytes(data);
        await idbPut({ path, kind: "file", data, size: data.length, sig, updatedAt: Date.now() });
        const old = persist.index.get(path);
        if (old && old.size) persist.savedBytes = Math.max(0, persist.savedBytes - old.size);
        if (data.length > 0) persist.savedBytes += data.length;
        persist.index.set(path, { kind: "file", size: data.length, sig });
      } catch (e) { handlePersistError(e); }
    }
    updatePersistUI();
    return true;
  }
  async function persistCreateDir(path) {
    if (!vm || !booted || !vm.fs9p) throw new Error("系统尚未就绪");
    await ensure9pDir(path);
    updatePersistUI();
  }
  async function persistDeletePath(path) {
    if (!vm || !vm.fs9p) return false;
    const fs = vm.fs9p;
    const sp = fs.SearchPath(path);
    if (!sp || sp.id === -1) return false;
    const ok = delete9pNode(path);
    if (!ok) return false;
    const prefix = path + "/";
    const keys = [];
    persist.index.forEach((v, k) => { if (k === path || k.startsWith(prefix)) keys.push(k); });
    for (const k of keys) {
      const old = persist.index.get(k);
      try { await idbDelete(k); } catch (e) { /* ignore */ }
      if (old && old.size) persist.savedBytes = Math.max(0, persist.savedBytes - old.size);
      persist.index.delete(k);
    }
    updatePersistUI();
    return true;
  }
  async function persistRename(path, newName) {
    if (!vm || !booted || !vm.fs9p) { showToast("系统尚未就绪"); return false; }
    const fs = vm.fs9p;
    const dir = parentPathOf(path);
    const oldName = path.split("/").pop();
    const safe = sanitizeName(newName);
    if (!safe) { showToast("名称不合法"); return false; }
    if (safe === oldName) return true;
    const newPath = join9p(dir, safe);
    if (fs.SearchPath(newPath).id !== -1) { showToast("同名文件或文件夹已存在"); return false; }
    try {
      const dirSp = fs.SearchPath(dir === "/" ? "/" : dir);
      const r = await fs.Rename(dirSp.id, oldName, dirSp.id, safe);
      if (typeof r === "number" && r < 0) { showToast("重命名失败"); return false; }
    } catch (e) { showToast("重命名失败"); return false; }
    // 让扫描器同步 IndexedDB（删除旧路径、写入新路径）
    await scanGuestFiles(true);
    updatePersistUI();
    return true;
  }
  async function persistClearAll() {
    if (vm && booted && vm.fs9p) {
      const fs = vm.fs9p;
      const names = fs.read_dir("/") || [];
      for (const name of names) {
        if (!name || name.startsWith(".aw-")) continue;
        try { delete9pNode("/" + name); } catch (e) { /* ignore */ }
      }
    }
    persist.index.clear();
    persist.savedBytes = 0;
    persist.lastScan = 0;
    try { await idbClear(); } catch (e) { /* ignore */ }
    updatePersistUI();
    refreshFiles();
  }
  /* 扫描共享目录 → 同步 IndexedDB（新增 / 修改 / 删除 / 重命名） */
  async function scanGuestFiles(force = false) {
    if (!persistEnabled() || !persist.ready || persist.scanBusy || persist.restoring) return false;
    if (!vm || !booted || !vm.fs9p || paused) return false;
    persist.scanBusy = true;
    if (force) updatePersistUI();
    let changed = false;
    try {
      const fs = vm.fs9p;
      const guest = new Map();
      const walk = async (dir, depth) => {
        if (depth > 10 || guest.size > 2000) return;
        let names;
        try { names = fs.read_dir(dir) || []; } catch (e) { return; }
        for (const name of names) {
          if (!name || name === "." || name === ".." || name.startsWith(".aw-")) continue;
          const p = join9p(dir, name);
          if (!isPersistPath(p)) continue;
          try {
            const sp = fs.SearchPath(p);
            if (!sp || sp.id === -1) continue;
            if (fs.IsDirectory(sp.id)) {
              guest.set(p, { kind: "dir" });
              await walk(p, depth + 1);
            } else {
              const ino = fs.GetInode(sp.id);
              guest.set(p, { kind: "file", size: ino && Number.isFinite(ino.size) ? ino.size : 0 });
            }
          } catch (e) { /* skip */ }
        }
      };
      await walk("/", 0);

      for (const [p, info] of guest) {
        if (info.kind !== "file") continue;
        const old = persist.index.get(p);
        const small = info.size <= PERSIST_HASH_LIMIT;
        if (old && old.kind === "file" && old.size === info.size && !small && !force) continue;
        let data;
        try { data = await fs.read_file(p); } catch (e) { continue; }
        if (!data) continue;
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
        const sig = hashBytes(bytes);
        if (old && old.kind === "file" && old.size === bytes.length && old.sig === sig) continue;
        if (bytes.length > PERSIST_MAX_FILE) {
          if (!persist.warnedQuota) { persist.warnedQuota = true; showToast("文件超过 64MB，不会写入本地持久化：" + p.split("/").pop(), 3600); }
          continue;
        }
        const prev = old && old.kind === "file" ? old.size : 0;
        if (persist.savedBytes - prev + bytes.length > PERSIST_MAX_TOTAL) {
          if (!persist.warnedQuota) { persist.warnedQuota = true; showToast("本地持久化空间已达上限（192 MB），新文件仅在本次会话有效", 3800); }
          continue;
        }
        try {
          await idbPut({ path: p, kind: "file", data: bytes, size: bytes.length, sig, updatedAt: Date.now() });
        } catch (e) { handlePersistError(e); continue; }
        if (old && old.size) persist.savedBytes = Math.max(0, persist.savedBytes - old.size);
        persist.savedBytes += bytes.length;
        persist.index.set(p, { kind: "file", size: bytes.length, sig });
        changed = true;
      }
      for (const [p] of guest) {
        const info = guest.get(p);
        if (info.kind !== "dir") continue;
        const old = persist.index.get(p);
        if (old && old.kind === "dir") continue;
        try { await idbPut({ path: p, kind: "dir", updatedAt: Date.now() }); } catch (e) { continue; }
        if (old && old.size) persist.savedBytes = Math.max(0, persist.savedBytes - old.size);
        persist.index.set(p, { kind: "dir", size: 0 });
        changed = true;
      }
      for (const [p, old] of Array.from(persist.index)) {
        if (guest.has(p)) continue;
        try { await idbDelete(p); } catch (e) { /* ignore */ }
        if (old && old.size) persist.savedBytes = Math.max(0, persist.savedBytes - old.size);
        persist.index.delete(p);
        changed = true;
      }
      persist.lastScan = Date.now();
      if (changed) {
        if (sidebarOpen && settings.tab === "files") refreshFiles();
      }
    } catch (e) { /* 忽略单次扫描异常，下轮重试 */ }
    finally {
      persist.scanBusy = false;
      updatePersistUI();
    }
    return changed;
  }
  /* 启动完成后调用：把 IndexedDB 中的文件恢复到 /mnt/host */
  async function restorePersisted() {
    if (!persist.supported || settings.persistFiles === false) { updatePersistUI(); return; }
    if (!vm || !booted || !vm.fs9p || persist.restoring) return;
    persist.restoring = true;
    updatePersistUI();
    let restoredFiles = 0, restoredDirs = 0;
    try {
      const nodes = await idbGetAll();
      const valid = (nodes || []).filter((n) => n && isPersistPath(n.path));
      valid.sort((a, b) => a.path.split("/").length - b.path.split("/").length || a.path.localeCompare(b.path));
      for (const node of valid) {
        try {
          if (node.kind === "dir") {
            const sp = vm.fs9p.SearchPath(node.path);
            if (sp.id === -1) { await ensure9pDir(node.path); restoredDirs++; }
          } else {
            const bytes = node.data instanceof Uint8Array ? node.data : new Uint8Array(node.data || []);
            const sp = vm.fs9p.SearchPath(node.path);
            if (sp.id === -1 && bytes.length <= PERSIST_MAX_FILE) {
              await write9pFile(node.path, bytes);
              persist.index.set(node.path, { kind: "file", size: bytes.length, sig: node.sig || hashBytes(bytes) });
              persist.savedBytes += bytes.length;
              restoredFiles++;
            }
          }
        } catch (e) { /* 单个节点损坏：跳过 */ }
      }
      for (const node of valid) {
        if (node.kind === "dir" && vm.fs9p.SearchPath(node.path).id !== -1) {
          persist.index.set(node.path, { kind: "dir", size: 0 });
        }
      }
    } catch (e) {
      showToast("读取本地持久化数据失败，已跳过恢复");
    }
    persist.restoring = false;
    persist.ready = true;
    updatePersistUI();
    if (restoredFiles || restoredDirs) {
      if (sidebarOpen && settings.tab === "files") refreshFiles();
      showToast(`已恢复 ${restoredFiles} 个文件${restoredDirs ? "、" + restoredDirs + " 个文件夹" : ""}（本地持久化）`, 3000);
    }
  }
  function resetPersistForBoot() {
    persist.index.clear();
    persist.savedBytes = 0;
    persist.lastScan = 0;
    persist.ready = false;
    persist.restoring = false;
    updatePersistUI();
  }
  function openNameModal(opts) {
    if (!el.modalName) return;
    el.nameTitle.textContent = opts.title || "名称";
    el.nameSub.textContent = opts.sub || "";
    el.nameInput.value = opts.value || "";
    el.nameInput.placeholder = opts.placeholder || "";
    el.nameConfirm.textContent = opts.confirmLabel || "确定";
    el.nameConfirm.disabled = false;
    nameModalAction = opts.onConfirm || null;
    openModal("modalName");
    setTimeout(() => { try { el.nameInput.focus(); el.nameInput.select(); } catch (e) { /* ignore */ } }, 60);
  }
  function closeNameModal() {
    nameModalAction = null;
    closeModal("modalName");
  }
  function initNameModal() {
    if (!el.modalName) return;
    const submit = async () => {
      const val = (el.nameInput.value || "").trim();
      if (!val) { showToast("请输入名称"); el.nameInput.focus(); return; }
      if (!nameModalAction || el.nameConfirm.disabled) return;
      el.nameConfirm.disabled = true;
      let ok = true;
      try { ok = await nameModalAction(val); } catch (e) { ok = false; }
      el.nameConfirm.disabled = false;
      if (ok !== false) closeNameModal();
    };
    el.nameConfirm.addEventListener("click", submit);
    el.nameInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); submit(); }
    });
  }
  async function createFolderFromModal(name) {
    if (!vm || !booted) { showToast("系统尚未就绪"); return false; }
    const safe = sanitizeName(name);
    const path = join9p(fileCwd, safe);
    try {
      if (vm.fs9p.SearchPath(path).id !== -1) { showToast("同名文件或文件夹已存在"); return false; }
      await persistCreateDir(path);
      refreshFiles();
      showToast("已创建文件夹：" + safe + "（已持久化）");
      return true;
    } catch (e) {
      showToast("创建失败：" + safe);
      return false;
    }
  }

  /* ═══════════════════════════════════════════════════════
     截图 / 导出
     ═══════════════════════════════════════════════════════ */
  function captureTerminal() {
    if (!term) { showToast("终端尚未就绪"); return; }
    try {
      const buf = term.buffer.active;
      const cols = term.cols, rows = term.rows;
      const fs = settings.fontSize;
      const lineH = Math.round(fs * 1.36);
      const pad = 16;
      const headerH = 30;
      const scale = clamp(window.devicePixelRatio || 1, 1, 2);
      const c = document.createElement("canvas");
      const ctx = c.getContext("2d");
      ctx.font = `500 ${fs}px "JetBrains Mono", ui-monospace, monospace`;
      const cellW = Math.max(fs * 0.6, ctx.measureText("M").width);
      const cssW = Math.ceil(cols * cellW + pad * 2);
      const cssH = Math.ceil(pad + headerH + rows * lineH + pad);
      c.width = Math.round(cssW * scale);
      c.height = Math.round(cssH * scale);
      ctx.scale(scale, scale);
      const pal = TERM_THEMES[settings.theme] || TERM_THEMES.dark;
      ctx.fillStyle = pal.background || "#05080c";
      ctx.fillRect(0, 0, cssW, cssH);
      ctx.fillStyle = "rgba(128,140,160,.16)";
      ctx.fillRect(pad, pad + headerH - 10, cssW - pad * 2, 1);
      ctx.font = `600 11px "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillStyle = pal.cursor || "#4cc2ff";
      ctx.textBaseline = "middle";
      ctx.fillText("Alpine Web · ttyS0", pad, pad + 9);
      ctx.font = `400 10px "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillStyle = "rgba(135,149,168,.9)";
      const right = `Alpine Linux 3.25 · ${new Date().toLocaleString()}`;
      const rw = ctx.measureText(right).width;
      ctx.fillText(right, Math.max(pad, cssW - pad - rw), pad + 9);
      ctx.font = `400 ${fs}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.textBaseline = "top";
      ctx.fillStyle = pal.foreground || "#d3e0ee";
      for (let i = 0; i < rows; i++) {
        const line = buf.getLine(buf.viewportY + i);
        if (!line) continue;
        const text = line.translateToString(true).replace(/\s+$/, "");
        if (text) ctx.fillText(text, pad, pad + headerH + i * lineH + (lineH - fs) / 2);
      }
      c.toBlob((blob) => {
        if (!blob) { showToast("生成截图失败"); return; }
        if (shotUrl) { try { URL.revokeObjectURL(shotUrl); } catch (e) { /* ignore */ } }
        shotBlob = blob;
        shotUrl = URL.createObjectURL(blob);
        el.shotImg.src = shotUrl;
        openModal("modalShot");
      }, "image/png");
    } catch (e) {
      showToast("生成截图失败：" + (e && e.message ? e.message : e));
    }
  }
  function exportTerminalText() {
    if (!term) { showToast("终端尚未就绪"); return; }
    const buf = term.buffer.active;
    const lines = [];
    for (let i = 0; i < buf.length; i++) {
      const l = buf.getLine(i);
      if (l) lines.push(l.translateToString(true).replace(/\s+$/, ""));
    }
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    const text = lines.join("\n") + "\n";
    const bytes = new TextEncoder().encode(text);
    openExportModal("终端文本", "alpine-web-terminal.txt", text, {
      isText: true, bytes, sub: `全部缓冲文本 · ${fmtBytes(bytes.length)}`,
    });
  }
  function initExportModals() {
    el.exportCopy.addEventListener("click", async () => {
      const txt = el.exportText.value;
      if (!txt) { showToast("没有可复制的内容"); return; }
      const method = await copyText(txt);
      lastCopyMethod = method || "fail";
      showToast(method === "clipboard" ? "已复制到剪贴板" : (method ? "已复制（兼容模式）" : "复制失败，请手动选择文本复制"));
    });
    el.exportDownload.addEventListener("click", () => {
      if (!currentExport) return;
      if (currentExport.bytes) triggerDownload(currentExport.name, currentExport.bytes);
      else triggerDownload(currentExport.name, el.exportText.value, "text/plain;charset=utf-8");
      showToast("已请求下载" + (currentExport.noDownload ? "" : `：${currentExport.name}`));
    });
    el.btnShotDownload.addEventListener("click", () => {
      if (!shotBlob) return;
      const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
      triggerDownload(`alpine-web-${ts}.png`, shotBlob, "image/png");
      showToast("已请求下载 PNG");
    });
  }

  /* ═══════════════════════════════════════════════════════
     设置弹窗
     ═══════════════════════════════════════════════════════ */
  function syncSettingsForm() {
    if (!settingsDraft) return;
    el.setThemeBtns.forEach((b) => b.classList.toggle("active", b.dataset.setTheme === settingsDraft.theme));
    el.fontVal.textContent = String(settingsDraft.fontSize);
    el.setAutoCopy.checked = !!settingsDraft.autoCopy;
    el.setPauseHidden.checked = !!settingsDraft.pauseOnHidden;
    if (el.setPersist) el.setPersist.checked = settingsDraft.persistFiles !== false;
    updatePersistUI();
    el.setNetMode.value = settingsDraft.netMode;
    el.setCustomRelay.value = settingsDraft.customRelay || "";
    el.setCustomRelay.hidden = settingsDraft.netMode !== "custom";
    el.setMirror.value = settingsDraft.apkMirror;
    el.setAutoStart.checked = !!settingsDraft.autoStart;
  }
  function openSettings() {
    settingsDraft = Object.assign({}, settings);
    settingsDraftActive = true;
    syncSettingsForm();
    openModal("modalSettings");
  }
  function initSettingsModal() {
    el.btnSettingsTop.addEventListener("click", openSettings);
    el.setThemeBtns.forEach((b) => b.addEventListener("click", () => {
      if (!settingsDraft) return;
      settingsDraft.theme = b.dataset.setTheme === "light" ? "light" : "dark";
      applyTheme(settingsDraft.theme);
      syncSettingsForm();
    }));
    el.fontDec.addEventListener("click", () => {
      if (!settingsDraft) return;
      settingsDraft.fontSize = clamp(settingsDraft.fontSize - 1, 12, 18);
      applyFontSize(settingsDraft.fontSize);
      syncSettingsForm();
    });
    el.fontInc.addEventListener("click", () => {
      if (!settingsDraft) return;
      settingsDraft.fontSize = clamp(settingsDraft.fontSize + 1, 12, 18);
      applyFontSize(settingsDraft.fontSize);
      syncSettingsForm();
    });
    el.setAutoCopy.addEventListener("change", () => { if (settingsDraft) settingsDraft.autoCopy = el.setAutoCopy.checked; });
    el.setPauseHidden.addEventListener("change", () => { if (settingsDraft) settingsDraft.pauseOnHidden = el.setPauseHidden.checked; });
    if (el.setPersist) el.setPersist.addEventListener("change", () => { if (settingsDraft) settingsDraft.persistFiles = el.setPersist.checked; });
    el.setNetMode.addEventListener("change", () => {
      if (!settingsDraft) return;
      settingsDraft.netMode = el.setNetMode.value;
      el.setCustomRelay.hidden = settingsDraft.netMode !== "custom";
    });
    el.setCustomRelay.addEventListener("input", () => { if (settingsDraft) settingsDraft.customRelay = el.setCustomRelay.value; });
    el.setMirror.addEventListener("change", () => { if (settingsDraft) settingsDraft.apkMirror = el.setMirror.value; });
    el.setAutoStart.addEventListener("change", () => { if (settingsDraft) settingsDraft.autoStart = el.setAutoStart.checked; });
    el.settingsSave.addEventListener("click", commitSettings);
    el.btnCopyLink.addEventListener("click", async () => {
      const method = await copyText(location.href);
      lastCopyMethod = method || "fail";
      showToast(method ? "已复制页面链接" : "复制失败，请手动复制地址栏链接");
    });
    el.btnCopyStatus.addEventListener("click", async () => {
      const st = el.statusText.textContent;
      const lines = [
        "Alpine Web · Alpine Linux 3.25.1 (i686) · v86 (WebAssembly)",
        `状态: ${st} · MIPS: ${el.metricMips.textContent} · 运行时长: ${el.metricUptime.textContent}`,
        `内存: ${el.metricMem.textContent} · 磁盘: ${el.metricDisk.textContent}`,
        `网络: eth0 ${el.gIp.textContent} · 网关 ${el.gGw.textContent} · 中继 ${effectiveRelay() || "未启用"}`,
        `页面: ${location.href}`,
      ];
      const method = await copyText(lines.join("\n"));
      lastCopyMethod = method || "fail";
      showToast(method ? "已复制运行状态" : "复制失败");
    });
    el.btnExportText.addEventListener("click", exportTerminalText);
  }
  async function commitSettings() {
    if (!settingsDraft) return;
    const prev = Object.assign({}, settings);
    const next = Object.assign({}, settings, settingsDraft);
    if (next.netMode === "custom" && !/^wss?:\/\//i.test((next.customRelay || "").trim())) {
      showToast("自定义中继地址需以 ws:// 或 wss:// 开头");
      return;
    }
    next.customRelay = (next.customRelay || "").trim();
    const relayChanged = next.netMode !== prev.netMode || (next.netMode === "custom" && next.customRelay !== prev.customRelay);
    const mirrorChanged = next.apkMirror !== prev.apkMirror;
    const autoStartChanged = next.autoStart !== prev.autoStart;
    const persistChanged = (next.persistFiles !== false) !== (prev.persistFiles !== false);
    Object.assign(settings, next);
    persistSettings();
    settingsDraftActive = false;
    settingsDraft = null;
    applyTheme(settings.theme);
    applyFontSize(settings.fontSize);
    closeModal("modalSettings");
    syncNetForm();
    syncMirrorUI();
    updateNetUI();
    if (relayChanged) {
      autoRelayTried = false;
      resolvedAutoRelay = null;
      if (settings.netMode === "auto") await resolveAutoRelay();
      updateNetUI();
      if (vm && booted && !booting) {
        showToast("设置已保存，正在按新网络配置重启…");
        await restartVM("应用网络设置");
      } else {
        showToast("设置已保存，将在启动后生效");
        if (booted) refreshNetStatus({ quiet: true });
      }
    } else {
      showToast("设置已保存");
    }
    if (mirrorChanged && vm && booted) applyMirror(settings.apkMirror, { withUpdate: false });
    if (persistChanged) {
      updatePersistUI();
      if (settings.persistFiles !== false) {
        ensureFsDB().then((ok) => { if (ok && booted && vm) restorePersisted(); });
      } else if (vm && booted) {
        showToast("已关闭文件持久化：已有本地数据保留，新的改动仅在本次会话有效", 3000);
      }
    }
    if (autoStartChanged && !vm && !booting && !booted) {
      if (settings.autoStart) bootVM();
      else showLauncher();
    }
  }

  /* ═══════════════════════════════════════════════════════
     底栏 / 虚拟按键 / 全局事件
     ═══════════════════════════════════════════════════════ */
  function setDockCollapsed(v, persist = true) {
    settings.dockCollapsed = !!v;
    if (el.dock) el.dock.hidden = !!v;
    if (el.dockExpand) el.dockExpand.hidden = !v;
    if (persist) persistSettings();
    setTimeout(fitTerm, 50);
  }
  function initDock() {
    el.btnPause.addEventListener("click", togglePause);
    el.btnRestart.addEventListener("click", () => {
      if (booting) return;
      showToast("正在重启 Alpine Linux…", 1600);
      restartVM();
    });
    if (el.persistChip) el.persistChip.addEventListener("click", () => { setSidebar(true); setTab("files"); });
    el.btnFullscreen.addEventListener("click", toggleFullscreen);
    el.zenExit.addEventListener("click", exitZen);
    el.btnShot.addEventListener("click", captureTerminal);
    el.btnShot2.addEventListener("click", captureTerminal);
    el.btnHelp.addEventListener("click", () => openModal("modalHelp"));
    el.dockCollapse.addEventListener("click", () => setDockCollapsed(true));
    el.dockExpand.addEventListener("click", () => setDockCollapsed(false));
    el.btnTheme.addEventListener("click", () => {
      const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
      settings.theme = next;
      persistSettings();
      applyTheme(next);
      if (settingsDraft) { settingsDraft.theme = next; if (el.modalSettings.classList.contains("open")) syncSettingsForm(); }
      showToast(next === "light" ? "已切换到亮色主题" : "已切换到暗色主题", 1500);
    });
    el.btnSidebarTop.addEventListener("click", () => setSidebar(!sidebarOpen));
    el.btnSidebarDock.addEventListener("click", () => setSidebar(!sidebarOpen));
    el.btnSidebarClose.addEventListener("click", () => setSidebar(false));
    el.sidebarBackdrop.addEventListener("click", () => setSidebar(false, false));
    el.netChip.addEventListener("click", () => {
      setSidebar(true);
      setTab("network");
    });
    el.bannerRetry.addEventListener("click", async () => {
      const res = await refreshNetStatus();
      if (res && res.ok) {
        showToast("中继已恢复；若 guest 内仍无法联网，请点击“重启系统”");
      } else {
        showToast("仍然无法连接中继，请检查网络或切换中继");
      }
    });
    el.bannerSwitch.addEventListener("click", () => {
      hideNetBanner();
      setSidebar(true);
      setTab("network");
    });
    el.bannerRestart.addEventListener("click", () => { hideNetBanner(); restartVM("重连网络"); });
    el.bannerClose.addEventListener("click", () => { netBannerDismissed = true; hideNetBanner(); });
    if (el.btnSysRefresh) el.btnSysRefresh.addEventListener("click", () => { pollSysinfo(true); showToast("已刷新系统信息", 1200); });
    el.btnLaunch.addEventListener("click", () => { if (!booting && !booted) bootVM(); });
    el.btnRetryBoot.addEventListener("click", async () => { if (!booting) { await destroyVM(); bootVM(); } });
    el.btnBootOffline.addEventListener("click", async () => { if (!booting) { offlineOnce = true; await destroyVM(); bootVM(); } });
  }
  function consumeMods(data) {
    if (typeof data !== "string" || data.length === 0) return data;
    if (data.length > 1) { stickyCtrl = false; stickyAlt = false; syncMods(); return data; }
    if (stickyCtrl) {
      const code = data.toUpperCase().charCodeAt(0);
      if (code >= 64 && code <= 95) data = String.fromCharCode(code - 64);
      stickyCtrl = false; syncMods();
    }
    if (stickyAlt) { data = "\x1b" + data; stickyAlt = false; syncMods(); }
    return data;
  }
  function syncMods() {
    $$("#vkeys .vk.mod").forEach((b) => {
      const on = b.dataset.mod === "ctrl" ? stickyCtrl : stickyAlt;
      b.classList.toggle("on", on);
    });
  }
  const VK_MAP = {
    esc: "\x1b", tab: "\t", ctrlc: "\x03",
    left: "\x1b[D", up: "\x1b[A", down: "\x1b[B", right: "\x1b[C",
    enter: "\r", space: " ",
  };
  function initVkeys() {
    if (!el.vkeys) return;
    el.vkeys.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".vk")) e.preventDefault();
    });
    el.vkeys.addEventListener("click", (e) => {
      const b = e.target.closest(".vk");
      if (!b) return;
      if (b.id === "vkPaste") { pasteFromClipboard(); return; }
      if (b.dataset.mod) {
        if (b.dataset.mod === "ctrl") stickyCtrl = !stickyCtrl;
        else stickyAlt = !stickyAlt;
        syncMods();
        return;
      }
      let data = b.dataset.key ? VK_MAP[b.dataset.key] : (b.dataset.char || "");
      if (!data) return;
      if (!vm || !booted || paused) { showToast(paused ? "虚拟机已暂停" : "系统尚未就绪"); return; }
      data = consumeMods(data);
      try { vm.serial0_send(data); } catch (err) { /* ignore */ }
    });
  }

  /* ── 全局键盘 / 粘贴 / 选区交互 ─────────────────────── */
  function initGlobalKeys() {
    window.addEventListener("keydown", (e) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = (e.key || "").toLowerCase();
      if (e.key === "Escape") {
        if (!el.ctxMenu.hidden) { e.preventDefault(); e.stopPropagation(); hideCtx(); return; }
        if (anyLayerOpen()) { e.preventDefault(); e.stopPropagation(); closeTopLayer(); return; }
        if (!el.pasteHelper.hidden) { e.preventDefault(); e.stopPropagation(); hidePasteHelper(); if (term) term.focus({ preventScroll: true }); return; }
        if (!el.termSearch.hidden) { e.preventDefault(); e.stopPropagation(); closeSearch(); return; }
        if (zen) { e.preventDefault(); e.stopPropagation(); exitZen(); return; }
        return; // 让 Esc 进入 guest
      }
      if (!mod) return;
      const t = e.target;
      const helperTa = t && t.classList && t.classList.contains("xterm-helper-textarea");
      const inOtherEditable = isEditable(t) && !helperTa;

      if (key === "c" && e.shiftKey) {
        if (term && term.hasSelection()) { e.preventDefault(); e.stopPropagation(); copySelection(); }
        return;
      }
      if (key === "c" && !e.shiftKey && !e.altKey) {
        if (!inOtherEditable && term && term.hasSelection()) {
          e.preventDefault(); e.stopPropagation(); copySelection();
          return;
        }
        return; // 无选区：Ctrl+C 作为 SIGINT 正常送入 guest
      }
      if (key === "v" && e.shiftKey && !inOtherEditable) {
        e.preventDefault(); e.stopPropagation();
        pasteFromClipboard();
        return;
      }
      if (key === "f" && !inOtherEditable && !e.shiftKey) {
        const inTerm = el.termWrap.contains(t) || helperTa || t === document.body;
        if (inTerm && !anyLayerOpen()) { e.preventDefault(); e.stopPropagation(); openSearch(); }
        return;
      }
    }, true);

    // 原生粘贴事件（Ctrl/Cmd+V）：在终端内统一截获，避免与 xterm 原生处理重复触发
    document.addEventListener("paste", (e) => {
      const t = e.target;
      if (!t) return;
      if (anyLayerOpen()) return;
      const inHelper = t.closest && t.closest(".paste-helper");
      const inSearch = t.closest && t.closest(".term-search");
      const inTerminal = (el.termWrap && el.termWrap.contains(t)) || (t.classList && t.classList.contains("xterm-helper-textarea"));
      if (inHelper || inSearch || !inTerminal) return;
      const text = e.clipboardData ? e.clipboardData.getData("text/plain") : "";
      if (!text) return;
      e.preventDefault();
      e.stopPropagation();
      lastPasteMethod = "event";
      if (pasteIntoTerm(text)) showToast(`已粘贴 ${text.length} 个字符`, 1600);
    }, true);

    window.addEventListener("offline", () => { refreshNetStatus(); });
    window.addEventListener("online", () => { refreshNetStatus(); });
    document.addEventListener("fullscreenchange", () => {
      setTimeout(() => { fitScreen(); fitTerm(); }, 60);
    });
  }

  /* ── 视口与软键盘 ───────────────────────────────────── */
  function setupViewport() {
    const apply = () => {
      const vv = window.visualViewport;
      const h = vv ? vv.height : window.innerHeight;
      document.documentElement.style.setProperty("--app-height", Math.round(h) + "px");
      document.documentElement.style.setProperty("--app-top", vv && vv.offsetTop ? Math.round(vv.offsetTop) + "px" : "0px");
    };
    apply();
    if (window.visualViewport) {
      window.visualViewport.addEventListener("resize", () => { apply(); setTimeout(fitTerm, 60); });
      window.visualViewport.addEventListener("scroll", apply);
    }
    window.addEventListener("resize", apply);
    document.addEventListener("focusin", (e) => {
      if (!isMobileLayout() || !isEditable(e.target)) return;
      if (e.target.classList.contains("xterm-helper-textarea")) return;
      setTimeout(() => { try { e.target.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (err) { /* ignore */ } }, 260);
    });
  }

  /* ── 页面可见性：自动暂停 / 恢复 ─────────────────────── */
  function initVisibility() {
    document.addEventListener("visibilitychange", async () => {
      if (document.hidden) {
        if (persistEnabled() && booted && vm) { try { await scanGuestFiles(true); } catch (e) { /* ignore */ } }
        if (settings.pauseOnHidden && vm && booted && !paused) {
          autoPaused = true;
          paused = true;
          try { await vm.stop(); } catch (e) { /* ignore */ }
          setStatus("paused", "已暂停（后台）");
          updatePauseBtn();
          showToast("页面进入后台，已自动暂停虚拟机", 1800);
        }
      } else {
        if (autoPaused) {
          autoPaused = false;
          paused = false;
          try { await vm.run(); } catch (e) { /* ignore */ }
          setStatus("running", "运行中");
          statsPrev = { counter: 0, time: performance.now() };
          updatePauseBtn();
          showToast("已返回页面，虚拟机继续运行");
        }
        pollSysinfo(true);
        if (vm && booted) refreshNetStatus({ quiet: true });
      }
    });
  }

  /* ── 弹层关闭 / 背景点击 ────────────────────────────── */
  function initLayers() {
    $$("[data-close]").forEach((b) => {
      b.addEventListener("click", () => closeModal(b.dataset.close));
    });
    ["modalSettings", "modalHelp", "modalShot", "modalExport", "modalImport", "modalName"].forEach((id) => {
      const node = document.getElementById(id);
      if (!node) return;
      node.addEventListener("mousedown", (e) => { if (e.target === node) closeModal(id); });
    });
  }

  /* ═══════════════════════════════════════════════════════
     初始化
     ═══════════════════════════════════════════════════════ */
  function initLayout() {
    el.tabBtns.forEach((b) => b.addEventListener("click", () => setTab(b.dataset.tab)));
    if (el.rail) {
      $$(".rail-btn[data-rail-tab]", el.rail).forEach((b) => {
        b.addEventListener("click", () => {
          const t = b.dataset.railTab;
          if (!t) return;
          if (sidebarOpen && settings.tab === t && !isMobileLayout()) setSidebar(false);
          else { setSidebar(true); setTab(t); }
        });
      });
    }
    if (el.main) el.main.style.setProperty("--sidebar-w", (settings.sidebarWidth || 300) + "px");
    applyTheme(settings.theme);
    const initialSidebar = !isMobileLayout() && (settings.sidebar !== null ? !!settings.sidebar : window.innerWidth >= 1120);
    setSidebar(initialSidebar, false);
    setView(settings.view || "term", false);
    setDockCollapsed(!!settings.dockCollapsed, false);
    setTab(settings.tab || "quick");
    updatePauseBtn();
    updateDiagUI();
    syncMirrorUI();
    updateSysUI();
    updateNetUI();
  }
  function initResize() {
    let rT = 0;
    window.addEventListener("resize", () => {
      clearTimeout(rT);
      rT = setTimeout(() => {
        fitScreen(); fitTerm();
        const m = isMobileLayout();
        if (m !== lastMobileLayout) {
          lastMobileLayout = m;
          if (m) setSidebar(false, false);
          else {
            el.sidebarBackdrop.hidden = true;
            el.sidebarBackdrop.classList.remove("open");
            setSidebar(settings.sidebar !== null ? !!settings.sidebar : true, false);
          }
        }
      }, 140);
    });
  }

  /* ── 工作台宽度拖动 ─────────────────────────────────── */
  function setSidebarWidth(w, persist = false) {
    const max = Math.max(280, Math.min(520, window.innerWidth - 520));
    const v = clamp(Math.round(w), 280, max);
    settings.sidebarWidth = v;
    if (el.main) el.main.style.setProperty("--sidebar-w", v + "px");
    fitTerm();
    if (persist) persistSettings();
    return v;
  }
  function initSidebarResizer() {
    const rz = el.sidebarResizer;
    if (!rz) return;
    let dragging = false, startX = 0, startW = 0;
    rz.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (isMobileLayout()) return;
      e.preventDefault();
      dragging = true;
      startX = e.clientX;
      startW = settings.sidebarWidth || 300;
      rz.classList.add("dragging");
      document.body.classList.add("resizing-sidebar");
      try { rz.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    });
    rz.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      setSidebarWidth(startW - (e.clientX - startX));
    });
    const end = () => {
      if (!dragging) return;
      dragging = false;
      rz.classList.remove("dragging");
      document.body.classList.remove("resizing-sidebar");
      persistSettings();
      setTimeout(fitTerm, 30);
    };
    rz.addEventListener("pointerup", end);
    rz.addEventListener("pointercancel", end);
    rz.addEventListener("dblclick", () => setSidebarWidth(300, true));
  }

  function init() {
    setupViewport();
    customShortcuts = loadCustomShortcuts();
    initTerminal();
    initLayout();
    initSidebarResizer();
    initLayers();
    initQuickCommands();
    initNetworkPanel();
    initFilesPanel();
    initNameModal();
    initSettingsModal();
    initSearch();
    initContextMenu();
    initSelectionUX();
    initExportModals();
    initDock();
    initVkeys();
    initScreenFocus();
    initGlobalKeys();
    initVisibility();
    initResize();

    // 选区工具条按钮（pointerdown 阻止夺焦，保持终端焦点与选区）
    [[el.selCopy, () => copySelection()], [el.selPaste, () => pasteFromClipboard()]].forEach(([btn, fn]) => {
      if (!btn) return;
      btn.addEventListener("pointerdown", (e) => e.preventDefault());
      btn.addEventListener("click", fn);
    });
    el.btnCopyTool.addEventListener("pointerdown", (e) => e.preventDefault());
    el.btnCopyTool.addEventListener("click", () => copySelection());
    el.btnPasteTool.addEventListener("pointerdown", (e) => e.preventDefault());
    el.btnPasteTool.addEventListener("click", () => pasteFromClipboard());
    el.btnClear.addEventListener("pointerdown", (e) => e.preventDefault());
    el.btnClear.addEventListener("click", clearTerminal);
    el.pasteHelperCancel.addEventListener("click", () => { hidePasteHelper(); if (term) term.focus({ preventScroll: true }); });
    el.pasteHelperSend.addEventListener("click", sendPasteHelper);
    el.pasteHelperInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); sendPasteHelper(); }
    });
    el.viewBtns.forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));

    // 窗口错误提示
    window.addEventListener("error", (e) => {
      if (!booted && booting && e && e.message) {
        // 忽略资源/无关错误，只提示致命错误
      }
    });
    window.addEventListener("unhandledrejection", (e) => {
      const msg = e && e.reason && e.reason.message ? e.reason.message : String(e && e.reason);
      if (msg && /V86|wasm|WebAssembly|fetch/i.test(msg) && !booted && booting) bootError("运行错误：" + msg);
    });

    // 测试与调试钩子
    window.__app = {
      get vm() { return vm; },
      get term() { return term; },
      get booted() { return booted; },
      get booting() { return booting; },
      get paused() { return paused; },
      get progress() { return progress; },
      get serialText() { return stripAnsi(serialDecoded); },
      get settings() { return settings; },
      get sysinfo() { return sysinfo; },
      get diagState() { return diagState; },
      get lastCopyMethod() { return lastCopyMethod; },
      get lastPasteMethod() { return lastPasteMethod; },
      get sidebarOpen() { return sidebarOpen; },
      effectiveRelay, relayLabel, restartVM, bootVM, refreshNetStatus, pollSysinfo, readSysinfo, listDir, refreshFiles,
      copyText, copySelection, pasteFromClipboard, pasteIntoTerm, runQuickCommand, serialCheck, applyMirror, captureTerminal,
      exportTerminalText, exportFromGuest, setTab, setSidebar, setView, openSettings, openModal, closeModal, showToast,
      runCheck, runAllChecks, refreshFiles, setDockCollapsed,
      ensureFsDB, scanGuestFiles, restorePersisted, persistWriteFile, persistDeletePath, persistRename, persistClearAll, createFolderFromModal,
      get persistState() {
        let files = 0, dirs = 0;
        persist.index.forEach((v) => { if (v.kind === "file") files++; else dirs++; });
        return {
          supported: persist.supported, ready: persist.ready, restoring: persist.restoring,
          scanBusy: persist.scanBusy, savedBytes: persist.savedBytes, files, dirs, error: persist.error, lastScan: persist.lastScan,
        };
      },
      helpers: { stripAnsi, fmtBytes, fmtClock },
    };

    setInterval(updateStats, 1000);
    setInterval(() => { pollSysinfo(false); }, 2500);
    // 文件持久化：初始化 IndexedDB，并定期把 guest 写入共享目录的改动同步到本地
    ensureFsDB();
    setInterval(() => { scanGuestFiles(false).catch(() => {}); }, 2600);
    window.addEventListener("pagehide", () => { if (persistEnabled() && booted) scanGuestFiles(true).catch(() => {}); });
    const netWatch = () => {
      if (document.hidden || !booted) return;
      if (!effectiveRelay()) return;
      refreshNetStatus({ quiet: true }).catch(() => {});
    };
    netWatchTimer = setInterval(netWatch, 25000);

    // 先出界面，再解析中继并启动虚拟机
    setStatus("standby", "准备中");
    requestAnimationFrame(() => {
      setTimeout(async () => {
        await resolveAutoRelay();
        syncNetForm();
        updateNetUI();
        refreshNetStatus({ quiet: true });
        if (settings.autoStart) bootVM();
        else showLauncher();
      }, 20);
    });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
