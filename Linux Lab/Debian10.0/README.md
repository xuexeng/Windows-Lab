# Debian10.0 · WebAssembly

浏览器里直接开机的 x86 虚拟机：预编译好的 `v86` WASM 内核负责把 x86 指令即时翻译成 WebAssembly，
SeaBIOS 从 `filesystem/` 的镜像引导，整块 80×25 文本屏画在网页上，几秒钟就是 `/root%` 提示符。

![桌面端](assets/preview-desktop.png)

---

## 目录结构

```
Debian10.0/
├── index.html              页面骨架：顶栏 / 启动面板 / 画面 / 输入条 / 日志
├── coi-serviceworker.js    可选：给静态托管补 COOP/COEP（?mt=1 时启用多线程）
├── .nojekyll               防止 GitHub Pages 用 Jekyll 处理二进制
├── assets/
│   ├── style.css           暗色终端风格 UI，含手机适配
│   ├── app.js              虚拟机驱动器：加载、开机、按键、缩放、日志
│   ├── favicon.svg
│   └── preview-*.png       下面是实测截图
├── wasm/
│   ├── v86.wasm            预编译 WASM 内核（x86 → WASM 即时编译）
│   ├── v86-fallback.wasm   备用内核（不支持共享内存的环境自动回退）
│   ├── libv86.js           运行时，暴露 window.V86
│   ├── seabios.bin         主板固件
│   └── vgabios.bin         显卡固件
├── filesystem/
│   ├── debian10-base.iso   初始系统镜像（5.5 MB，CD-ROM 引导）
│   ├── manifest.json       启动清单：挂哪块盘、给多少内存
│   └── README.md           换镜像 / 塞真 Debian 10 的说明
├── tools/
│   ├── smoke-test.mjs      Node 里跑同一套 WASM 自检（npm test）
│   └── browser-test.py     Chromium 真跑一遍并出截图
├── server.mjs              零依赖静态服务器（npm start）
├── package.json
└── README.md
```

`package.json`、`server.mjs`、`tools/` 是在你给的骨架之外补的：没有它们 `npm start`
起不来，也没法验证“真的能开机”。

---

## 跑起来

```bash
cd Debian10.0
npm start          # 不需要 npm install，零依赖
```

打开 `http://localhost:8123`，点「启动 Debian10.0」，等进度条走完就是 shell。

**手机 / 平板**：和电脑同 WiFi，用启动时打印的局域网地址；
要给外网或别人看，自己开一条隧道：

```bash
npx cloudflared tunnel --url http://localhost:8123
# 或
npx localtunnel --port 8123
```

> 必须走 HTTP 访问。直接双击 `index.html` 用 `file://` 打开会因为
> `WebAssembly` 和 `fetch` 的同源限制开不了机。

---

## 部署到 GitHub Pages

纯静态站点，不需要后端，`server.mjs` 只在本地开发时用。仓库里也没用 Jekyll，`.nojekyll` 已放好。

**能直接用**：项目页地址是 `https://用户名.github.io/仓库名/`，本项目的资源引用全是相对路径，
已在 `/Debian10.0/` 这种子路径下实测过（开机 + 键盘输入都正常），不用改任何路径。
`?mt=1` 的多线程模式也单独测过：`crossOriginIsolated` 变 true，`SharedArrayBuffer` 可用，开机正常。

### 方式一：把这个目录当仓库根（最简单，不用 Actions）

GitHub Pages 的「分支部署」只认仓库根的 `/` 或 `/docs`，所以要把 `Debian10.0/` **里面的东西**
推到仓库根，不是把 `Debian10.0` 这一层推上去。

```bash
cd Debian10.0
git init
git add .
git commit -m "Debian10.0 WebAssembly"
git branch -M main
git remote add origin https://github.com/用户名/仓库名.git
git push -u origin main
```

然后仓库 **Settings → Pages**：Source 选 `Deploy from a branch`，Branch 选 `main`，
目录选 `/ (root)`，Save。等 1~2 分钟构建完，打开 `https://用户名.github.io/仓库名/`。

### 方式二：想保留 `Debian10.0/` 这一层（要 Actions）

仓库里还有别的东西、不想把条目摊到根目录时，用 workflow 只发布子目录。
在**仓库根**建 `.github/workflows/pages.yml`：

```yaml
name: pages
on:
  push:
    branches: [main]
  workflow_dispatch:
permissions:
  contents: read
  pages: write
  id-token: write
concurrency:
  group: pages
  cancel-in-progress: false
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.d.outputs.page_url }}
    steps:
      - uses: actions/checkout@v4
      - uses: actions/configure-pages@v5
      - uses: actions/upload-pages-artifact@v3
        with:
          path: Debian10.0          # 只发这个目录
      - id: d
        uses: actions/deploy-pages@v4
```

再在 Settings → Pages 里把 Source 改成 `GitHub Actions`。以后 push 就自动发布。

### 加 `?mt=1` 提速 2~3 倍

GitHub Pages 改不了响应头，浏览器拿不到 `SharedArrayBuffer`，v86 只能单线程跑。
地址后面加 `?mt=1`，`coi-serviceworker.js` 会给每个响应补上 COOP/COEP，v86 转成多线程：

```
https://用户名.github.io/仓库名/?mt=1
```

- 首次会强制刷新一次，这是正常的；之后就一直生效
- `coi-serviceworker.js` 必须待在**仓库根**：Service Worker 的作用域不能超过脚本所在目录，
  而 Pages 又不能发 `Service-Worker-Allowed` 头，放子目录里会拦不到页面
- 老版本 Safari 对 COEP `credentialless` 支持不好，手机上如果白屏，去掉 `?mt=1` 即可

### 免费账号的几个坑

- 仓库必须是 **public**（private 用 Pages 要 Pro）
- 单文件 < 100 MB、站点 < 1 GB —— 本项目 11 MB，没问题
- 不要开 Git LFS 存 `v86.wasm`：LFS 文件在 Pages 上会变成指针文本，WASM 直接加载失败

---

## 已验证

两条链路都实跑过，不是“应该能跑”：

| 测试 | 结果 |
| --- | --- |
| `npm test`（Node 跑 WASM，串口 / 文本屏幕读回） | ✅ 进入 shell，键盘输入有回显 |
| Chromium 无头实测（桌面 1180×820） | ✅ 开机 → 输入 `uname -a` → 输出 `Linux (none) 2.6.34.14 … i686 GNU/Linux` |
| Chromium 无头实测（手机 390×844） | ✅ 开机 → 输入 `ls /` → 列目录正常 |
| 浏览器控制台 | 无报错 |

---

## 能做什么

- **冷启动**：加载 WASM → BIOS 自检 → 光盘引导 → 内核启动 → shell，桌面约 3 秒
- **真键盘**：点一下画面，物理键盘直接进虚拟机；`Ctrl+C/D/L`、`Tab`、`Esc` 都能用
- **手机输入**：底部输入框一次性把整行文字送进 guest，回车执行；还有 Ctrl+C/D/L、Tab、Esc、重启快捷键
- **换镜像**：改 `filesystem/manifest.json` 一行，或在网页里「用本地镜像启动」直接选 ISO/IMG（不上传，只在内存里挂载）
- **内存可调**：128 MB / 512 MB / 1 GB / 2 GB
- **缩放 × 全屏**：字号按窗口自动算，80 列恰好铺满；`+ / −` 再放大看细节
- **日志抽屉**：串口输出 + 事件时间线，排查启动问题用
- **状态栏**：运行状态、内存、开机计时

---

## 原理

1. `libv86.js` 实例化 `wasm/v86.wasm`，把 x86 指令翻译成 WASM 模块执行，CPU/内存/IDE/VGA/PS2 全在浏览器里模拟；
2. `seabios.bin` + `vgabios.bin` 完成 POST，按引导顺序找到 `cdrom`（`debian10-base.iso`）；
3. 镜像里的内核挂载 ext2 ramdisk，落到 `/root`；
4. 文本模式下 v86 逐字符抛出 `screen-put-char`，直接写进 DOM，所以字清楚、可选中、可复制；
5. 键盘走 PS2 控制器：桌面用真实按键事件，手机用 `keyboard_send_text()` 注入。

---

## 限制（先说清楚）

- **单核、纯软件模拟**：比原生慢一个量级，适合玩命令和复古系统，别指望跑桌面
- **没有网络**：`net0` 未接，guest 里 `ping` / `apt` 都会失败
- **32 位**：v86 不带 x86-64，64 位系统镜像引导不了
- **内存吃浏览器**：选 2 GB 就是真的占 2 GB，手机建议 512 MB
- **刷新即复位**：镜像本体不会被改动，磁盘写入只活在本轮会话

---

## 换一块“盘”

默认镜像是个只有 5.5 MB 的精简系统（内核 + ext2 ramdisk + BusyBox）。想换成自己的 rootfs：

1. 镜像放进 `filesystem/`；
2. 改 `filesystem/manifest.json` 的 `image`，`boot` 按类型选 `cdrom`（`.iso`）或 `hda`（`.img`/`.raw`/`.bin`）；
3. 刷新页面重新启动。

真 Debian 10 的 `netinst` ISO 也能引导，但进去是**安装器**，要自己走完安装、
还得再挂一块空硬盘，纯模拟下大概几十分钟——细节见 `filesystem/README.md`。

手机端效果：

![手机端](assets/preview-mobile.png)
