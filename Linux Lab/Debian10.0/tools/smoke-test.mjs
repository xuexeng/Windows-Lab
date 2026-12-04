// 无浏览器冒烟测试：在 Node 里跑同一套 WASM，确认 BIOS + 镜像能真的启动并接受键盘输入。
// 用法：node tools/smoke-test.mjs [镜像文件，默认读 filesystem/manifest.json]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const require = createRequire(import.meta.url);
const { V86 } = require(path.join(root, "wasm/libv86.js"));

const manifest = JSON.parse(fs.readFileSync(path.join(root, "filesystem/manifest.json"), "utf8"));
const imageRel = process.argv[2] || manifest.image.replace(/^filesystem\//, "");
const bootType = manifest.boot || "cdrom";

const ab = (p) => new Uint8Array(fs.readFileSync(path.join(root, p))).buffer;

const emulator = new V86({
  bios: { buffer: ab("wasm/seabios.bin") },
  vga_bios: { buffer: ab("wasm/vgabios.bin") },
  wasm_path: path.join(root, "wasm/v86.wasm"),
  [bootType]: { buffer: ab("filesystem/" + imageRel) },
  memory_size: 512 * 1024 * 1024,
  autostart: true,
});

const screen = () => (emulator.screen_adapter?.get_text_screen?.() || []);
const text = () => screen().join("\n");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(re, timeoutMs, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    if (re.test(text())) return true;
    await sleep(500);
  }
  console.log(`\n[smoke-test] ✗ 超时没等到：${label}`);
  console.log(text().split("\n").slice(-8).join("\n"));
  return false;
}

(async () => {
  console.log(`[smoke-test] 镜像 ${imageRel}，挂载方式 ${bootType}`);
  const booted = await waitFor(/\/root%|$ $|login:/, 60_000, "shell 提示符");
  if (!booted) process.exit(1);

  console.log("[smoke-test] ✓ 已进入 shell，测试键盘输入…");
  emulator.keyboard_send_text("uname -a");
  emulator.keyboard_send_scancodes([0x1c, 0x9c]);

  const answered = await waitFor(/Linux/, 20_000, "uname 输出");
  console.log(`\n[smoke-test] ${answered ? "✅ 通过：内核启动 + 键盘输入都正常" : "⚠️ 未看到 uname 输出"}`);
  console.log("[smoke-test] 屏幕末行：" + (screen().filter((l) => l.trim()).pop() || "").trim());

  emulator.destroy();
  process.exit(answered ? 0 : 1);
})();
