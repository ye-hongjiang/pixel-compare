<p align="center">
  <img src="src/brand/mark-128.png" width="96" height="96" alt="Pixel Compare 像素立方体">
</p>

<h1 align="center">Pixel Compare</h1>

<p align="center">
  逐像素比较两张图片，定位渲染、抗锯齿和透明度差异。<br>
  三图联动 · 严格 RGBA 比较 · 本地离线运行
</p>

<p align="center">
  <a href="#快速上手">快速上手</a> ·
  <a href="#比较模式">比较模式</a> ·
  <a href="#选择运行方式">安装与使用</a> ·
  <a href="docs/build.md">构建与测试</a>
</p>

<!-- downloads:start -->
## 选择下载版本 · v0.1.5

**不想另装浏览器组件，选 Standalone。** 两版使用同一个图片比较引擎，在同一系统账户下共用最近会话。请先退出正在运行的版本再切换。

### 为什么 Standalone 包大这么多？

大部分空间用来存放 **[Electron 45.8.2](https://github.com/electron/electron/releases/tag/v45.8.2) 桌面运行时**。下载一次即可离线使用，无需另外安装浏览器内核。包内包括以下组件。

- **Chromium 和 V8** 负责绘制界面、执行 JavaScript 和运行 WebAssembly 图片比较引擎。
- **Node.js** 在桌面主进程中读取已授权的本地文件、监测图片更新和保存会话。
- **图形库、语言资源和许可文件** 随运行时一起分发，包含软件渲染组件和多语言数据。

**轻量版** 复用 Windows 的 WebView2 或 Linux 的 WebKitGTK，省去了内置运行时的体积。两版都包含相同的图片解码器和比较算法。下表为下载大小，不含轻量版可能需要补装的系统组件。

| 平台 | Standalone · 自带运行时 | 轻量版 · 使用系统运行时 |
| --- | --- | --- |
| Windows x64 | [独立 EXE · 158.86 MB](https://github.com/ye-hongjiang/pixel-compare/releases/download/v0.1.5/PixelCompare-0.1.5-windows-x64-standalone.exe) | [轻量 EXE · 1.36 MB](https://github.com/ye-hongjiang/pixel-compare/releases/download/v0.1.5/PixelCompare-0.1.5-windows-x64.exe) |
| Linux x64 (amd64) | [独立 DEB · 103.83 MB](https://github.com/ye-hongjiang/pixel-compare/releases/download/v0.1.5/pixel-compare-standalone_0.1.5_amd64.deb) | [下载 DEB · 0.57 MB](https://github.com/ye-hongjiang/pixel-compare/releases/download/v0.1.5/pixel-compare_0.1.5_amd64.deb) · [下载 ZIP · 0.78 MB](https://github.com/ye-hongjiang/pixel-compare/releases/download/v0.1.5/PixelCompare-0.1.5-linux-x64.zip) |
| Linux ARM64 | [独立 DEB · 98.44 MB](https://github.com/ye-hongjiang/pixel-compare/releases/download/v0.1.5/pixel-compare-standalone_0.1.5_arm64.deb) | [下载 DEB · 0.57 MB](https://github.com/ye-hongjiang/pixel-compare/releases/download/v0.1.5/pixel-compare_0.1.5_arm64.deb) · [下载 ZIP · 0.77 MB](https://github.com/ye-hongjiang/pixel-compare/releases/download/v0.1.5/PixelCompare-0.1.5-linux-arm64.zip) |

[下载单文件 HTML · 1.65 MB](https://github.com/ye-hongjiang/pixel-compare/releases/download/v0.1.5/PixelCompare-0.1.5.html)，用已有浏览器离线打开或静态托管。所有下载文件均可用 [SHA-256 清单](https://github.com/ye-hongjiang/pixel-compare/releases/download/v0.1.5/SHA256SUMS) 核对。

### Standalone 离线运行

文件名含 `standalone`。已打包 Electron 和 Chromium，无需另装 WebView2 或 WebKitGTK。更新内置浏览器需要下载新版应用。

- **Windows x64**　双击独立 EXE。启动时会将运行时展开到临时目录，正常退出后自动清理。
- **Ubuntu 桌面**　在下载目录执行下列命令，随后从应用菜单打开 **Pixel Compare Standalone**。命令按系统架构选择已下载的文件，不联网。需要标准桌面已有的 GTK 3、NSS、音频和图形基础库，精简系统或服务器可能缺少这些库。

```bash
sudo dpkg -i ./pixel-compare-standalone_0.1.5_$(dpkg --print-architecture).deb
```

### 轻量版依赖与安装

文件名不含 `standalone`。系统负责运行时更新，首次补装组件可能需要联网。安装完成后可离线使用。

**Windows x64 需要 WebView2 Runtime**。已安装时直接双击轻量 EXE。如果缺少组件，请打开[微软 WebView2 下载页](https://developer.microsoft.com/microsoft-edge/webview2/)，在 **Evergreen Standalone Installer** 下选择 **x64**，下载并运行安装程序，再打开轻量 EXE。

**Ubuntu 需要 GTK 3 和 WebKitGTK**。推荐下载轻量 DEB，在下载目录运行以下命令，APT 会自动安装缺失的依赖。

```bash
sudo apt update
sudo apt install ./pixel-compare_0.1.5_$(dpkg --print-architecture).deb
```

使用轻量 ZIP 时，先运行 `sudo apt update`，再按系统版本执行下表中的一条命令。完整解压后运行 `PixelCompare/pixel-compare`。

| Ubuntu 版本 | 安装 WebKitGTK |
| --- | --- |
| 22.04、24.04、26.04 LTS | `sudo apt install libwebkit2gtk-4.1-0` |
| 20.04 LTS | `sudo apt install libwebkit2gtk-4.0-37`，需要 2.38 或更高版本 |

[查看发布说明](https://github.com/ye-hongjiang/pixel-compare/releases/tag/v0.1.5)
<!-- downloads:end -->

![Pixel Compare 三窗格对比 MSAA 样图，下方红色边缘显示抗锯齿差异](docs/images/pixel-compare.png)

这两张 640 × 640 的渲染图看起来几乎相同。把容差设为 0，Pixel Compare 能找到 **6,937 个不同像素**，占整幅图的 **1.6936%**。差异集中在立方体外轮廓和网格边缘。

<details>
<summary>放大到 600%，查看立方体顶角的一个像素</summary>

在坐标 `(397, 234)`，左图为 `#12C4D4FF`，右图为 `#4DCECBFF`。两侧的 Alpha 都是 255，红色通道相差 59。下方差异图中的红线正好沿着这条抗锯齿边缘延伸。

![放大后左图边缘呈阶梯状，右图出现过渡色，下方标红对应的差异像素](docs/images/zoom.png)

</details>

## 快速上手

1. **打开图片**　把两张图片拖到 Home，或点击带加号的 **Start new session** 分别选图。也可以单击左图或右图，再按 `Ctrl+V` 粘贴图片。试用上图的 [左图 msaa-none.png](assets/test/msaa-none.png) 和 [右图 msaa.png](assets/test/msaa.png)。
2. **定位差异**　在任一窗格滚轮缩放、拖动平移，三张图同步移动。单击像素锁定位置，方向键逐像素移动，按住 `Shift` 每次移动 10 像素，按 `Esc` 解锁。
3. **读取颜色**　在 Pixel Details 单击 Left 或 Right 数值行复制 `(R, G, B, A)`，单击 Hex 值复制 `#RRGGBBAA`。按 `Ctrl+C` 复制整组锁定信息。
4. **查看与导出**　Compare Info 显示差异统计和耗时。Copy Diff 复制差异图，Save Diff 导出完整尺寸的 PNG。锁定红框和缩放不会进入导出图片。

支持 PNG、JPEG 和部分 BMP。宽和高分别不超过 **3840 像素**。比较保留透明像素的 RGB 值，即使 Alpha 为 0，也能发现颜色差异。

## 比较模式

| 模式 | 适合回答的问题 | 读图方式 |
| --- | --- | --- |
| **Tol** · Tolerance | 哪些像素超出了允许的误差？ | `Max \|Δ\|` 取 RGBA 四个通道中最大的绝对差。任一通道超过容差（0–255）就标红，非零差异在容差内标蓝。设为 0 可检查精确匹配 |
| **Range** · Mismatch Range | 差异有多大？ | 黄色越亮，通道差异越大 |
| **Blend** | 两次渲染的几何位置是否一致？ | 调整两图权重，通过重影检查轮廓和位置 |

用 **Swap** 交换两侧，**Flip H / V** 水平或垂直翻转最后选中的原图。按 **F1** 查看完整快捷键。第三方许可可在 **Help → Licenses** 查看。

## 选择运行方式

- **Windows x64**　双击 EXE 即可运行。启动时在系统临时目录展开运行库，正常退出后自动清理。下载目录不会生成 DLL。
- **Linux x64 和 ARM64**　Ubuntu 推荐使用对应版本的 DEB，安装命令见上方下载表。目标系统为 Ubuntu 20.04、22.04、24.04 和 26.04 LTS。使用 ZIP 时完整解压，运行其中的 `pixel-compare`。轻量版普通窗口顶部为圆角，底部为直角，拖动四条边或四个角可调整大小。拖动应用标题栏可移动窗口，双击可最大化或还原。最大化时四角贴齐屏幕。
- **网页版**　用桌面 Chrome 打开 HTML 文件，或通过 HTTP / HTTPS 静态托管。浏览器直接在本机处理图片，服务器只提供 HTML 文件。建议使用 HTTPS 以便访问剪贴板和本地文件。

## 自动更新与历史会话

**Auto Reload** 在 Swap 右侧，支持时默认开启。悬停可查看正在监测哪一侧。外部程序写完文件后，当前比较自动更新。网页版需要浏览器提供文件访问权限，不支持时按钮置灰。剪贴板图片不参与监测。

图片对打开后自动记录到 **Home**，最多保留 50 组。可以搜索、重开、删除单条或用 **Clear History** 清空记录。清空历史会保留源文件和打开的标签。自动重载不会恢复已清除的记录。

| | 桌面版 | 网页版 |
| --- | --- | --- |
| 保存位置 | 当前系统用户的应用配置 | 当前浏览器配置和网站来源下的本地存储 |
| 记录内容 | 完整本地路径和比较参数 | 文件名、文件标识和比较参数 |
| 重开会话 | 按路径读取磁盘上的最新图片，缺失的一侧可重选 | 重新打开页面后需重新选图 |

**会话不保存图片快照。** 即使关闭了 Auto Reload，桌面版重开会话仍会读取当前文件。要复现某次比较，请保留当时的源文件。剪贴板图片需要重新粘贴。桌面版与网页版的历史相互独立。

## 从源码开始

获取源码后，在仓库根目录按[构建指南](docs/build.md)准备环境。支持在 Docker 容器中构建，也可以在安装好工具链的 Ubuntu 上直接运行以下命令。

```bash
bash scripts/build.sh
python3 scripts/desktop.py linux-x64
```

第一条命令生成可独立运行的 `dist/PixelCompare-<版本>.html`。第二条命令将它打包成 Linux x64 桌面应用。可以把 `linux-x64` 换成 `linux-arm64` 或 `win32-x64`。只使用网页版时执行第一条即可。

版本号取自 [desktop/package.json](desktop/package.json)。完整打包步骤见[发布流程](docs/build.md#发布到-github)。

## 项目文档

- [构建、部署与测试](docs/build.md)涵盖开发环境、跨平台打包和回归验证。
- [产品需求与验收](docs/requirements.md)定义交互、比较公式和可复核的样图结果。
- [架构与依赖](docs/architecture.md)介绍源码结构、数据边界、第三方组件和资源来源。
- [协作约定](AGENTS.md)列出修改代码时应保持的行为与检查项。

## 许可与分发

像素立方体和[功能图标](docs/architecture.md#功能图标)均由本项目自行绘制。字体和其他依赖的许可见[第三方资源](docs/architecture.md#第三方资源)。仓库尚未声明项目源码的开源许可证，公开分发前仍需明确项目许可。
