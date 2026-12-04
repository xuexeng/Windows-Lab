/* Debian10.0 · WebAssembly —— 驱动器
 * 用一个预编译好的 v86 WASM 模块，在页面里启动一台 x86 虚拟机，
 * 从 filesystem/ 里的镜像冷启动，把 80x25 文本屏幕直接画到 DOM 上。
 */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const LS = {
    mem: "d10.memory",
    zoom: "d10.zoom",
  };

  const DEFAULT_MANIFEST = {
    name: "Debian10.0",
    version: "10.0",
    image: "filesystem/debian10-base.iso",
    boot: "cdrom",
    memory: 512,
  };

  const state = {
    emulator: null,
    manifest: DEFAULT_MANIFEST,
    memoryMB: Number(localStorage.getItem(LS.mem)) || DEFAULT_MANIFEST.memory,
    zoom: Number(localStorage.getItem(LS.zoom)) || 1,
    booting: false,
    running: false,
    startedAt: 0,
    timer: 0,
    logLines: [],
    custom: null, // 用户从本地上传的镜像 { buffer, name }
  };

  /* ---------------- 状态显示 ---------------- */
  const STATUS_TEXT = {
    idle: "待启动",
    loading: "加载中",
    running: "运行中",
    paused: "已暂停",
    error: "出错了",
  };

  function setStatus(s) {
    const badge = $("status-badge");
    badge.dataset.state = s;
    badge.textContent = STATUS_TEXT[s] || s;
    $("stat-state").textContent = STATUS_TEXT[s] || s;
  }

  function log(msg) {
    const line = `[${new Date().toLocaleTimeString("zh-CN", { hour12: false })}] ${msg}`;
    state.logLines.push(line);
    if (state.logLines.length > 800) state.logLines.shift();
    $("log-body").textContent = state.logLines.join("\n");
    $("log-body").scrollTop = $("log-body").scrollHeight;
  }

  function setHint(text) {
    $("stat-hint").textContent = text;
  }

  function uptimeTick() {
    if (!state.startedAt) return;
    const sec = Math.floor((Date.now() - state.startedAt) / 1000);
    const mm = String(Math.floor(sec / 60)).padStart(2, "0");
    const ss = String(sec % 60).padStart(2, "0");
    $("stat-uptime").textContent = `${mm}:${ss}`;
  }

  /* ---------------- 界面切换 ---------------- */
  function showSplash() {
    $("splash").hidden = false;
    $("screen-wrap").hidden = true;
    $("keyboard").hidden = true;
    // 启动面板上已有主按钮，顶栏那颗先收起来
    $("btn-power").hidden = true;
  }

  function showScreen() {
    $("splash").hidden = true;
    $("screen-wrap").hidden = false;
    $("keyboard").hidden = false;
    $("btn-power").hidden = false;
  }

  function showProgress(loaded, total, name) {
    const box = $("progress");
    box.hidden = false;
    const pct = total ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
    $("progress-fill").style.width = `${pct}%`;
    const mb = (n) => (n ? (n / 1048576).toFixed(1) : "0");
    $("progress-text").textContent = total
      ? `${name || "镜像"} · ${mb(loaded)} / ${mb(total)} MB · ${pct}%`
      : `${name || "镜像"} · 已读取 ${mb(loaded)} MB`;
  }

  /* ---------------- 清单 ---------------- */
  async function loadManifest() {
    try {
      const res = await fetch("filesystem/manifest.json", { cache: "no-store" });
      if (res.ok) {
        const m = await res.json();
        state.manifest = Object.assign({}, DEFAULT_MANIFEST, m);
      }
    } catch (e) {
      log("未读到 manifest.json，使用内置默认配置");
    }
    const mem = state.manifest.memory;
    if (!localStorage.getItem(LS.mem) && mem) state.memoryMB = mem;
    renderSpec();
  }

  function renderSpec() {
    $("spec-image").textContent = state.custom
      ? `${state.custom.name}（本地）`
      : state.manifest.image.split("/").pop();
    $("spec-memory").textContent = `${state.memoryMB} MB`;
    $("stat-mem").textContent = `${state.memoryMB} MB`;
  }

  /* ---------------- 内存片 ---------------- */
  function renderChips() {
    document.querySelectorAll("#memory-chips .chip").forEach((el) => {
      el.classList.toggle("is-on", Number(el.dataset.mem) === state.memoryMB);
    });
  }

  function pickMemory(mb) {
    state.memoryMB = mb;
    localStorage.setItem(LS.mem, String(mb));
    renderChips();
    renderSpec();
  }

  /* ---------------- 缩放 ---------------- */
  function applyZoom() {
    state.zoom = Math.min(2.2, Math.max(0.6, Number(state.zoom.toFixed(2))));
    document.documentElement.style.setProperty("--zoom", state.zoom);
    localStorage.setItem(LS.zoom, String(state.zoom));
  }

  /* ---------------- 启动 ---------------- */
  function buildConfig(imageSpec) {
    const bootType = imageSpec.boot || "cdrom";
    const cfg = {
      wasm_path: "wasm/v86.wasm",
      memory_size: state.memoryMB * 1024 * 1024,
      vga_memory_size: 8 * 1024 * 1024,
      bios: { url: "wasm/seabios.bin" },
      vga_bios: { url: "wasm/vgabios.bin" },
      screen_container: $("screen_container"),
      // 不自动跑：等文件全部加载完（emulator-ready）再 run，让进度条能收到 100%
      autostart: false,
      disable_speaker: true,
      disable_mouse: true,
    };
    cfg[bootType] = imageSpec.buffer ? { buffer: imageSpec.buffer } : { url: imageSpec.url };
    return cfg;
  }

  async function boot() {
    if (state.booting || state.running) return;

    const imageSpec = state.custom
      ? { buffer: state.custom.buffer, boot: state.custom.boot }
      : { url: state.manifest.image, boot: state.manifest.boot || "cdrom" };

    state.booting = true;
    setStatus("loading");
    setHint("正在加载 WASM 与镜像…");
    showProgress(0, 0, imageSpec.url ? imageSpec.url.split("/").pop() : "本地镜像");
    log(`启动：${imageSpec.url || state.custom.name} · ${state.memoryMB} MB`);

    try {
      const emulator = new V86(buildConfig(imageSpec));
      state.emulator = emulator;
      bindEvents(emulator);
    } catch (err) {
      console.error(err);
      fail("初始化失败：" + err.message);
    }
  }

  function bindEvents(emulator) {
    let totalFiles = 0;
    let doneFiles = 0;
    const sizes = new Map();

    emulator.add_listener("download-progress", (e) => {
      if (!e) return;
      totalFiles = Math.max(totalFiles, e.file_count || 1);
      sizes.set(e.file_index, { loaded: e.loaded, total: e.total });

      let loaded = 0;
      let total = 0;
      sizes.forEach((v) => {
        loaded += v.loaded || 0;
        total += v.total || 0;
      });
      showProgress(loaded, total, (e.file_name || "").split("/").pop());
      if (e.total && e.loaded >= e.total) {
        doneFiles = Math.max(doneFiles, e.file_index + 1);
        if (doneFiles >= totalFiles) {
          $("progress-fill").style.width = "100%";
          $("progress-text").textContent = "镜像就绪，正在引导…";
        }
      }
    });

    emulator.add_listener("download-error", (e) => {
      const name = (e && e.file_name) || "镜像";
      fail(`读取失败：${name}`, "请确认文件位于 filesystem/ 下，并且用 npm start 访问（file:// 会被浏览器拦截）。");
    });

    emulator.add_listener("emulator-ready", () => {
      state.booting = false;
      state.running = true;
      state.startedAt = state.startedAt || Date.now();
      setStatus("running");
      setHint("点击画面后可直接键盘输入");
      showScreen();
      $("btn-power").textContent = "暂停";
      $("btn-reset").disabled = false;
      emulator.run();
      startTimer();

      // 文本模式下把画面居中，避免空白区域挤在左上角
      requestAnimationFrame(centerScreen);
      log("虚拟机已启动");
    });

    emulator.add_listener("emulator-stopped", () => {
      state.running = false;
      setStatus("paused");
      setHint("已暂停，点击“继续”恢复");
      $("btn-power").textContent = "继续";
    });

    emulator.add_listener("screen-set-size", (size) => {
      log(`显示模式切换：${size && size[0] ? size[0] + "x" + size[1] : "文本模式"}`);
      requestAnimationFrame(centerScreen);
    });

    emulator.add_listener("serial0-output-byte", (byte) => {
      if (!byte) return;
      const ch = String.fromCharCode(byte);
      // 串口按行缓存
      state._serial = (state._serial || "") + ch;
      if (ch === "\n") {
        log("serial › " + state._serial.replace(/\r?\n$/, ""));
        state._serial = "";
      }
    });
  }

  // 让 80×25 的文本屏按窗口自动缩放字号：先实测一个字符多宽，再反推字号，
  // 这样既不会把单词从中间折断，也不会在四周留一大片黑边。
  function autoFitFont() {
    const stage = $("screen-wrap");
    const box = $("screen_container");
    const txt = box && box.querySelector("div");
    if (!stage || !txt) return;

    const COLS = 80;
    const ROWS = 25;
    const root = document.documentElement;
    const PROBE = 16;

    root.style.setProperty("--term-font", PROBE + "px");
    const wAtProbe = txt.offsetWidth;
    const cs = getComputedStyle(txt);
    const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const charAt1px = wAtProbe > 200 ? (wAtProbe - padX) / COLS / PROBE : 0.625;

    const narrow = stage.clientWidth < 720;
    const byWidth = (stage.clientWidth - (narrow ? 8 : 44)) / (COLS * charAt1px);
    const byHeight = (stage.clientHeight - 24) / (ROWS * 1.2);
    let f = Math.min(byWidth, byHeight);
    f = Math.max(7, Math.min(23, Math.floor(f * 10) / 10));

    // 收尾校验：量出来的宽度仍超屏就再收一点，宁可小半号也不让右边被裁
    root.style.setProperty("--term-font", f + "px");
    for (let i = 0; i < 4 && box.offsetWidth * state.zoom > stage.clientWidth; i++) {
      f = Math.max(6, Math.floor(f * 0.94 * 10) / 10);
      root.style.setProperty("--term-font", f + "px");
    }
  }

  function centerScreen() {
    const wrap = $("screen_container");
    const stage = $("screen-wrap");
    if (!wrap || !stage) return;
    autoFitFont();
    const w = wrap.offsetWidth * state.zoom;
    const h = wrap.offsetHeight * state.zoom;
    stage.style.justifyContent = w < stage.clientWidth ? "center" : "flex-start";
    // 文本屏始终贴顶，像真实终端一样从上往下滚
    stage.style.alignItems = "flex-start";
  }

  function startTimer() {
    clearInterval(state.timer);
    state.timer = setInterval(uptimeTick, 1000);
  }

  function fail(msg, hint) {
    state.booting = false;
    state.running = false;
    setStatus("error");
    setHint(hint || msg);
    $("progress-text").textContent = msg;
    $("progress-fill").style.width = "0%";
    log("错误：" + msg);
  }

  /* ---------------- 控制 ---------------- */
  function togglePower() {
    if (!state.emulator) return boot();
    if (state.running) {
      state.emulator.stop();
      state.running = false;
      setStatus("paused");
      $("btn-power").textContent = "继续";
    } else {
      state.emulator.run();
      state.running = true;
      setStatus("running");
      $("btn-power").textContent = "暂停";
    }
  }

  function reset() {
    if (!state.emulator) return;
    log("重置虚拟机");
    try { state.emulator.destroy(); } catch (e) {}
    state.emulator = null;
    state.running = false;
    state.booting = false;
    state.startedAt = 0;
    $("stat-uptime").textContent = "00:00";
    $("btn-power").textContent = "启动";
    setTimeout(boot, 60);
  }

  async function bootFromFile(file) {
    if (!file) return;
    const name = file.name;
    const bootType = /\.(img|raw|bin)$/i.test(name) ? "hda" : "cdrom";
    state.custom = { name, boot: bootType, buffer: await file.arrayBuffer() };
    renderSpec();
    log(`选择本地镜像：${name}（${(file.size / 1048576).toFixed(1)} MB，挂载为 ${bootType}）`);
    if (state.emulator) {
      try { state.emulator.destroy(); } catch (e) {}
      state.emulator = null;
    }
    state.booting = false;
    state.running = false;
    state.startedAt = 0;
    showSplash();
    boot();
  }

  /* ---------------- 键盘 ---------------- */
  const SEQ = {
    "ctrl-c": [0x1d, 0x2e, 0xae, 0x9d],
    "ctrl-d": [0x1d, 0x20, 0xa0, 0x9d],
    "ctrl-l": [0x1d, 0x26, 0xa6, 0x9d],
    tab: [0x0f, 0x8f],
    esc: [0x01, 0x81],
    reboot: [0x1d, 0x38, 0x53, 0xd3, 0xb8, 0x9d],
  };

  function sendSeq(name) {
    if (!state.emulator) return;
    const codes = SEQ[name];
    if (codes) state.emulator.keyboard_send_scancodes(codes);
    log(`按键：${name}`);
  }

  function sendText(text, withEnter = true) {
    if (!state.emulator) return;
    if (text) state.emulator.keyboard_send_text(text);
    if (withEnter) state.emulator.keyboard_send_scancodes([0x1c, 0x9c]);
  }

  /* ---------------- 绑定 ---------------- */
  function bindUI() {
    $("btn-power").addEventListener("click", togglePower);
    $("btn-boot").addEventListener("click", boot);
    $("btn-reset").addEventListener("click", reset);

    $("btn-zoom-in").addEventListener("click", () => { state.zoom += 0.1; applyZoom(); centerScreen(); });
    $("btn-zoom-out").addEventListener("click", () => { state.zoom -= 0.1; applyZoom(); centerScreen(); });

    $("btn-fullscreen").addEventListener("click", async () => {
      const stage = $("stage");
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await stage.requestFullscreen();
      } catch (e) {
        try { state.emulator && state.emulator.screen_go_fullscreen(); } catch (_) {}
      }
    });
    document.addEventListener("fullscreenchange", () => setTimeout(centerScreen, 100));

    $("btn-log").addEventListener("click", () => { $("log-drawer").hidden = false; });
    $("btn-log-close").addEventListener("click", () => { $("log-drawer").hidden = true; });

    document.querySelectorAll("#memory-chips .chip").forEach((el) => {
      el.addEventListener("click", () => {
        if (state.running) { setHint("运行中无法改内存，先重置"); return; }
        pickMemory(Number(el.dataset.mem));
      });
    });

    $("file-image").addEventListener("change", (e) => bootFromFile(e.target.files[0]));

    $("keyboard").addEventListener("click", (e) => {
      const seq = e.target.closest("[data-seq]");
      if (seq) sendSeq(seq.dataset.seq);
    });

    $("btn-send").addEventListener("click", () => {
      const input = $("type-buffer");
      sendText(input.value, true);
      input.value = "";
    });

    $("type-buffer").addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        sendText($("type-buffer").value, true);
        $("type-buffer").value = "";
      }
    });

    // 点击画面：让物理键盘生效 & 移动端收起输入法
    $("screen-wrap").addEventListener("click", () => {
      const canvas = document.querySelector("#screen_container canvas");
      if (canvas) canvas.focus();
    });

    window.addEventListener("resize", () => requestAnimationFrame(centerScreen));
    window.addEventListener("beforeunload", () => {
      try { state.emulator && state.emulator.destroy(); } catch (e) {}
    });
  }

  /* ---------------- 启动 ---------------- */
  async function init() {
    bindUI();
    renderChips();
    applyZoom();
    setStatus("idle");
    await loadManifest();
    log("Debian10.0 WebAssembly 控制台就绪");
    log(`运行时：v86 ${window.V86 ? "已加载" : "缺失"} / WASM ${typeof WebAssembly === "object" ? "可用" : "不可用"}`);
    if (!window.V86) {
      fail("libv86.js 未加载", "请确认 wasm/libv86.js 存在，并通过 npm start 访问。");
    }
  }

  window.Debian10 = { state, boot, reset, sendText, sendSeq };
  document.addEventListener("DOMContentLoaded", init);
})();
