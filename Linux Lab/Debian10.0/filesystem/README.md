# filesystem/ —— 虚拟机的“初始文件”

这个目录放的就是 Debian10.0 开盘时的那块“盘”：BIOS 从这里找引导记录，
引导起来之后整个系统都活在这份镜像里。浏览器不会改动磁盘本体，刷新一次就回到初始状态。

## 现在装了什么

| 文件 | 用途 |
| --- | --- |
| `debian10-base.iso` | 基础系统镜像（ISO 光盘，5.5 MB），冷启动约 3 秒进入 shell |
| `manifest.json` | 启动清单，`app.js` 读它决定挂哪块盘、给多少内存 |

`debian10-base.iso` 里的内容：
- Linux 内核（x86 32 位）+ ext2 ramdisk
- 挂载后直接落到 `/root` 的 shell 提示符 `/root%`
- 常用 BusyBox 命令（`ls`、`cat`、`uname`、`mount`…）

## 换镜像

1. 把镜像丢进这个目录，比如 `debian10-full.iso`、`rootfs.img`；
2. 改 `manifest.json`：

```json
{
  "image": "filesystem/debian10-full.iso",
  "boot": "cdrom"
}
```

`boot` 只有两种值：
- `cdrom` —— `.iso` 用这个；
- `hda` —— `.img` / `.raw` / `.bin` 硬盘镜像用这个。

也可以完全不改文件，在网页里点「用本地镜像启动」直接选电脑上的 ISO，
文件不会上传到任何服务器，只在浏览器内存里挂给虚拟机。

## 想塞真正的 Debian 10

官方 `debian-10.x.x-amd64-netinst.iso` 也能引导，但要注意：

- 它进的是**安装器**，不是现成系统，得在虚拟机里走完整个安装流程；
- 安装要写硬盘，所以要再挂一块空的 `hda`（建议 ≥ 2 GB），浏览器内存也得留够；
- v86 是纯软件模拟，安装过程大概要几十分钟，别指望丝滑。

更省事的做法是本地用 QEMU/VirtualBox 装好 Debian 10，把 `debian.qcow2`
转成 `raw` 再放进这里，改 `boot: "hda"`。
