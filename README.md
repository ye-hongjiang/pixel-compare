<p align="center">
  <img src="src/brand/mark-128.png" width="96" height="96" alt="Pixel Compare 像素立方体">
</p>

<h1 align="center">Pixel Compare</h1>

<p align="center">
  Pixel Compare 是对 Beyond Compare 4 图片比较功能（Picture Compare）的独立复刻与扩展。<br>
  在本地逐像素比较两张图片，定位渲染、抗锯齿和透明度差异。
</p>

<p align="center">
  <a href="https://ye-hongjiang.github.io/pixel-compare/"><strong>在线使用</strong></a> ·
  <a href="#安装与使用">安装与使用</a> ·
  <a href="#许可与分发">许可与分发</a>
</p>

![Pixel Compare 三窗格对比 MSAA 样图，下方红色边缘显示抗锯齿差异](docs/images/pixel-compare.png)

局部放大后，单击选中一个像素，即可在 **Pixel Details** 中查看两张图片在同一位置的 RGBA 值，以及各通道的差值。

![放大后左图边缘呈阶梯状，右图出现过渡色，下方标红对应的差异像素](docs/images/zoom.png)

<!-- downloads:start -->
## 安装与使用

当前版本 [v0.1.7](https://github.com/ye-hongjiang/pixel-compare/releases/tag/v0.1.7)

**浏览器版**　[下载单文件 HTML · 1.69 MB](https://github.com/ye-hongjiang/pixel-compare/releases/download/v0.1.7/PixelCompare-0.1.7.html)，用浏览器打开即可离线使用。

**桌面版**　Standalone 内置 Electron，无需另装 WebView2 或 WebKitGTK。轻量版使用系统运行时，下载包更小。

| 平台 | Standalone · 自带运行时 | 轻量版 · 使用系统运行时 |
| --- | --- | --- |
| Windows x64 | [独立 EXE · 158.87 MB](https://github.com/ye-hongjiang/pixel-compare/releases/download/v0.1.7/PixelCompare-0.1.7-windows-x64-standalone.exe) | [轻量 EXE · 1.37 MB](https://github.com/ye-hongjiang/pixel-compare/releases/download/v0.1.7/PixelCompare-0.1.7-windows-x64.exe) |
| Linux x64 (amd64) | [独立 DEB · 103.85 MB](https://github.com/ye-hongjiang/pixel-compare/releases/download/v0.1.7/pixel-compare-standalone_0.1.7_amd64.deb) | [轻量 DEB · 0.59 MB](https://github.com/ye-hongjiang/pixel-compare/releases/download/v0.1.7/pixel-compare_0.1.7_amd64.deb) |
| Linux ARM64 | [独立 DEB · 98.46 MB](https://github.com/ye-hongjiang/pixel-compare/releases/download/v0.1.7/pixel-compare-standalone_0.1.7_arm64.deb) | [轻量 DEB · 0.58 MB](https://github.com/ye-hongjiang/pixel-compare/releases/download/v0.1.7/pixel-compare_0.1.7_arm64.deb) |

**Windows**　双击 EXE 即可运行。若轻量版缺少 [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)，请下载并安装 **Evergreen Standalone Installer** 的 **x64** 版本。

**Ubuntu**　下载对应架构的 DEB。Standalone 版可直接双击安装。轻量版在下载目录执行以下命令，APT 会自动安装缺失的 GTK 3 和 WebKitGTK。

```bash
sudo apt update
sudo apt install ./pixel-compare_0.1.7_$(dpkg --print-architecture).deb
```

若 APT 提示已安装同一版本，请先退出应用，再用 `sudo apt install --reinstall ./文件名.deb` 安装所选的 DEB。
<!-- downloads:end -->

## 许可与分发

Pixel Compare 采用 [GNU 通用公共许可证第 3 版](LICENSE)（`GPL-3.0-only`）。在应用中打开 **Help → Licenses** 可离线查看许可全文。

像素立方体和[功能图标](docs/architecture.md#功能图标)均由本项目自行绘制。字体和其他[第三方资源](docs/architecture.md#第三方资源)沿用各自的许可。
