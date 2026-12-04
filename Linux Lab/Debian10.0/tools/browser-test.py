import subprocess, time, signal
from playwright.sync_api import sync_playwright

srv = subprocess.Popen(["node", "server.mjs"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1.5)
errors = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/local/bin/chromium", args=["--no-sandbox"])

        # 桌面
        pg = b.new_page(viewport={"width": 1180, "height": 820})
        pg.on("console", lambda m: errors.append(f"{m.type}: {m.text}") if m.type == "error" else None)
        pg.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))
        pg.goto("http://localhost:8123/", wait_until="load")
        pg.wait_for_timeout(900)
        pg.click("#btn-boot")
        pg.wait_for_function("() => document.querySelector('#screen_container').innerText.includes('/root%')", timeout=60000)
        pg.fill("#type-buffer", "uname -a && echo Debian10.0-ready")
        pg.click("#btn-send")
        pg.wait_for_function("() => document.querySelector('#screen_container').innerText.includes('Debian10.0-ready')", timeout=20000)
        pg.wait_for_timeout(400)
        pg.screenshot(path="assets/preview-desktop.png")
        print("[browser] 桌面：开机 + 输入 + 自检命令 OK")
        pg.close()

        # 手机
        m = b.new_page(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        m.goto("http://localhost:8123/", wait_until="load")
        m.wait_for_timeout(900)
        m.click("#btn-boot")
        m.wait_for_function("() => document.querySelector('#screen_container').innerText.includes('/root%')", timeout=60000)
        m.fill("#type-buffer", "ls /")
        m.click("#btn-send")
        m.wait_for_timeout(600)
        m.screenshot(path="assets/preview-mobile.png")
        print("[browser] 手机：开机 + 输入 OK")
        b.close()
finally:
    srv.send_signal(signal.SIGTERM)

print("[browser] 控制台报错：", errors[:5] if errors else "无")
