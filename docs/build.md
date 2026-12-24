# 从源码构建 Pixel Compare

从干净的源码目录开始，进入包含 `src/`、`scripts/`、`desktop/` 和 `assets/` 的仓库根目录。以下命令使用 Bash，脚本保留 LF 换行。Windows 可以使用已启用 Docker 集成的 WSL。版本号取自 [desktop/package.json](../desktop/package.json)。构建过程创建 `.build/` 和 `dist/`。

## Docker 构建

需要 Bash、Docker 和运行 Linux amd64 容器的能力。执行 `docker info` 确认能连接 Docker。首次构建需要访问 Ubuntu 镜像和软件仓库、GitHub 源码归档及 NuGet。

```bash
bash scripts/package.sh all
```

[构建脚本](../scripts/package.sh)先在 Ubuntu 24.04 编译 HTML，打包含 Electron 的 Standalone 版，再用 MinGW-w64 和 NSIS 生成轻量版 Windows EXE。在 Ubuntu 20.04 编译两个轻量版 Linux 架构的程序以保持 glibc 兼容性，再从 ZIP 生成 DEB。结束时清理临时容器。构建步骤不会安装桌面应用、签名、修改 README 或上传产物。

| 目标 | 生成文件 |
| --- | --- |
| `web` | 独立 HTML |
| `win32-x64` | HTML、单文件 EXE 和仅供测试的 `.build/desktop/PixelCompare-windows-x64.zip` |
| `linux-x64` 或 `linux-arm64` | HTML 和对应架构的 ZIP |
| `standalone` | HTML、Windows 独立 EXE、Linux x64 与 ARM64 独立 DEB |
| `all` | 以上全部文件、两个轻量版 DEB 和 `dist/SHA256SUMS` |

只构建一个目标时，将上面命令中的 `all` 换成相应目标名。构建器按文件名读取可选的预置归档。下载源和 SHA-256 见 [deps.sh](../scripts/deps.sh) 和 [desktop.py](../scripts/desktop.py)。APT 会更新工具链，复核时记录实际安装版本。

## 本地构建

下列示例使用两个独立的 amd64 环境。其他发行版可提供相同的工具、目标 ABI 和许可文件路径。仅安装系统依赖需要管理员权限。

在 Ubuntu 24.04 构建共享 HTML。只需要网页版时到此即可。

```bash
sudo apt-get update
sudo apt-get install -y --no-install-recommends ca-certificates curl emscripten nodejs node-typescript esbuild cmake make ninja-build xz-utils python3
bash scripts/build.sh
```

### Standalone 打包

在已完成 HTML 构建的 Ubuntu 24.04 环境运行。默认构建三个独立包，也可以传入单个目标 `win32-x64`、`linux-x64` 或 `linux-arm64`。

```bash
sudo apt-get install -y --no-install-recommends nsis binutils xz-utils
python3 -B scripts/standalone.py
```

打包器在 `.build/desktop/` 查找 `electron-v45.8.2-<目标>.zip`，缺失时从 Electron 官方 GitHub Release 下载。每次构建都核对 SHA-256、架构、版本和许可文件。Linux 使用 dpkg-deb 保存沙箱助手权限，需要支持 Unix 权限的文件系统。详见[运行时来源及许可](architecture.md#构建依赖)。

### 轻量版桌面打包

在同一 Ubuntu 24.04 目录中构建 Windows x64。脚本核验 WebView2 SDK，只携带加载器 DLL 与许可，浏览器运行时由 Windows 提供。

```bash
sudo apt-get install -y --no-install-recommends nsis g++-mingw-w64-x86-64-posix nlohmann-json3-dev
python3 -B scripts/desktop.py win32-x64
```

在 Ubuntu 20.04 amd64 环境中使用同一份源码和刚生成的 `dist/PixelCompare-<版本>.html`。以下命令安装头文件和交叉编译器，并在独立的 APT 目录下载 ARM64 链接库。仅需原生 x64 ZIP 时，可跳过交叉编译器和 `arm-libs.sh`，只执行 `python3 -B scripts/desktop.py linux-x64`。

```bash
sudo apt-get update
sudo apt-get install -y --no-install-recommends g++ g++-aarch64-linux-gnu libwebkit2gtk-4.0-dev nlohmann-json3-dev pkg-config python3
bash scripts/arm-libs.sh
python3 -B scripts/desktop.py linux-x64 linux-arm64
python3 -B scripts/deb.py
```

DEB 生成前检查两个 ZIP 的文件集合、共享页面、版本、架构、执行权限和图标。用 `readelf` 核对 glibc 符号上限。轻量版每个 EXE、ZIP 和 DEB 必须小于 30,000,000 字节，构建和发布检查均会拒绝超限文件。

## 检查产物

- **所有目标**。断网打开 `dist/PixelCompare-<版本>.html`。拖入 [msaa-none.png](../assets/test/msaa-none.png) 和 [msaa.png](../assets/test/msaa.png)，容差设为 0。Compare Info 应显示 409,600 个像素，其中 6,937 个不同，占 1.6936%。在 Help → Licenses 检查字体和第三方库声明。
- **桌面目标**。在对应系统上直接运行 Windows EXE、安装 DEB 或解压 Linux ZIP 后启动。检查本地选图、自动更新和按路径恢复会话。包结构和架构校验无法覆盖目标系统的启动行为。
- **完整打包**。所有目标构建完成后执行以下命令。Docker 的 `all` 目标已自动生成清单。下载者将九个文件和清单放在同一目录，切换到该目录执行 `sha256sum -c SHA256SUMS` 即可。

```bash
python3 scripts/release.py checksums
(cd dist && sha256sum -c SHA256SUMS)
```

完整清单应有九行，分别对应独立 HTML、两个 Windows EXE、两个 Linux ZIP 和四个 Linux DEB。公开分发前阅读[项目许可与分发说明](../README.md#许可与分发)和[第三方资源](architecture.md#第三方资源)。

## 发布到 GitHub

在仓库根目录执行。只需在 [desktop/package.json](../desktop/package.json) 修改一次 `version`，使用三段数字，不带 `v`。按上文的 Docker `all` 或本地构建流程生成全部九个文件。建议使用干净的构建目录，避免混入同一版本的旧文件。桌面包内部的 HTML 和可执行文件名保持固定。

1. 在宿主机运行 `python3 scripts/release.py prepare`。脚本只处理当前版本的九个文件，重新生成 `dist/SHA256SUMS` 和 README 中两个 `downloads` 标记之间的内容。所有下载链接和清单都指向同一个版本标签。仅需生成校验清单时使用 `checksums`。
2. 运行 `python3 scripts/release.py check` 检查下载表和清单是否匹配本地文件。完成[回归测试](#运行测试)，检查版本和 README 差异，将源码和文档提交并推送到 `main`。不要提交 `dist/`。
3. 仅在正式发布新版本时，使用已获仓库写权限的 [GitHub CLI](https://cli.github.com/) 登录 GitHub.com，运行 `python3 scripts/release.py publish`。该命令再次检查本地文件，要求工作区干净、当前提交与 GitHub 上的 `main` 一致且版本标签尚不存在。

[发布脚本](../scripts/release.py) 在 `ye-hongjiang/pixel-compare` 创建草稿，使用与 README 相同的版本选择和安装说明，上传九个交付文件和清单。远端文件名、数量及 SHA-256 均匹配后，才将草稿发布为最新正式版。上传或验证失败时检查 GitHub 的草稿和错误信息，确认后再清理未完成的草稿并重试。脚本不会替换已发布的版本。派生仓库应先修改脚本中的 `REPO`。

## 运行测试

使用 Node.js 22.16 或更高版本及 npm。先执行 `node --version` 和 `npm --version` 检查。若系统自带的 Node.js 版本较低，可在独立终端中用版本管理器切换到 Node.js 24，例如使用 nvm 时执行 `nvm install 24` 和 `nvm use 24`。测试脚本读取已生成的产物，修改源码后请先重新构建。

### 打包一致性测试

生成 HTML 后，在仓库根目录运行 `python3 -B tests/bundles.py` 和 `python3 -B tests/release.py`。Windows 可将 `python3` 换成 `py -3`。[打包测试](../tests/bundles.py) 用内存中的小型 ZIP 验证桌面文件、图标和 CPU 架构。[发布测试](../tests/release.py) 在临时目录中检查版本升级、校验清单与发布条件，不访问 GitHub。正式生成 DEB 前会再次核对两个真实的 Linux ZIP。

### 浏览器测试

安装测试依赖和匹配的无头 Chromium。默认无需指定系统浏览器路径。Linux 如果缺少动态库，可用 `npx playwright install --with-deps chromium --only-shell` 替换第二条命令，安装系统依赖可能需要管理员权限。

```bash
npm install --no-save --package-lock=false --ignore-scripts playwright@1.62.1
npx playwright install chromium --only-shell
node -e "require('node:fs').mkdirSync('.build', {recursive:true})"
node tests/smoke.cjs
node tests/browser.cjs
node tests/reload.cjs
node tests/sessions.cjs
node tests/performance.cjs
```

要验收桌面 Chrome，在运行 Node 命令前设置 `CHROME_PATH` 为其可执行文件的完整路径。例如 Linux 上 Chrome 已加入 PATH 时可执行 `export CHROME_PATH="$(command -v google-chrome)"`。PowerShell 使用 `$env:CHROME_PATH`。清除此变量即可回到 Playwright 管理的浏览器。浏览器测试会在回环地址启动临时 HTTP 服务。

| 测试 | 检查内容 |
| --- | --- |
| [smoke.cjs](../tests/smoke.cjs) | 离线打开、样图统计、锁定像素、基本交互 |
| [browser.cjs](../tests/browser.cjs) | 文件与 HTTP 入口、浏览器配置隔离、格式及尺寸、严格 RGBA、三种模式、标量与 SIMD 输出、PNG 回读、字体、锁定及拖动容差、会话和标签 |
| [reload.cjs](../tests/reload.cjs) | 真实文件覆盖、分段写入、临时文件替换、Swap、Home、停止与恢复监测、无通知时的回退和不支持时置灰 |
| [sessions.cjs](../tests/sessions.cjs) | 解码期间清空历史、删除单条记录、关闭标签或关闭 Auto Reload，取消更新后的 PNG 一致性，以及重复图片对交换后重开 |
| [desktop.cjs](../tests/desktop.cjs) | 中文路径、重启、覆盖文件后按路径恢复、单侧缺图、Auto Reload、参数和锁定坐标、重复图片对交换后重开 |
| [performance.cjs](../tests/performance.cjs) | 合成 3840 × 2160 图片对的缓存模式切换、Blend 和 Tol 更新耗时 |

### 桌面测试

Windows 需要 PowerShell 7 和上述 Playwright 包。轻量版还需要 WebView2。独立版测试将 WebView2 环境变量指向空路径，再从便携包复制实际展开的应用，运行 Electron 自动化测试。先关闭正在使用的 Pixel Compare。便携包测试用 Windows 自带的 .NET Framework 4.x 编译[可见性检查](../tests/WebViewVisibility.cs)，确认主窗口中有可见且覆盖客户区的子窗口，并检查正常退出和临时目录清理。其余测试在独立配置下为测试进程启用临时回环调试端口，连接实际的 WebView2 页面。

另外直接打开 `dist/` 中的 EXE，确认 Home 实际绘制。点击 Start new session，检查三窗格，最小化再还原后仍能操作。只检查主窗口句柄或网页元素会漏掉 WebView2 隐藏造成的白屏。

```powershell
pwsh -NoProfile -File tests/portable.ps1
pwsh -NoProfile -File tests/portable.ps1 -Standalone
$appDir = Join-Path '.build' ([guid]::NewGuid().ToString())
Expand-Archive -LiteralPath '.build/desktop/PixelCompare-windows-x64.zip' -DestinationPath $appDir
node tests/desktop.cjs (Join-Path $appDir 'PixelCompare/PixelCompare.exe')
node tests/windows-icons.cjs (Join-Path $appDir 'PixelCompare/PixelCompare.exe')
```

[图标测试](../tests/windows-icons.cjs)通过 `WM_GETICON` 读取原生窗口的小图标，与页面图标逐像素比较。WebView2 模拟 100%、125%、150%、175% 和 200% 缩放，不修改系统设置。桌面测试使用临时历史和测试图片，另需手动检查原生文件选择器、文件拖放、粘贴和多显示器切换。

### Ubuntu 安装兼容性

使用与 Docker 主机架构相同的 DEB。以下示例假设输出目录只有当前版本。ARM64 主机改用 `arm64.deb` 结尾的包。

```bash
bash tests/ubuntu.sh dist/pixel-compare_*_amd64.deb
bash tests/ubuntu.sh dist/pixel-compare-standalone_*_amd64.deb
```

[安装回归](../tests/ubuntu.sh)默认依次测试 Ubuntu 20.04、22.04、24.04 和 26.04，可以在包路径后指定一个或多个版本。轻量版用 APT 安装同一份 DEB，再用 Xvfb、Openbox 和 [GTK 交互脚本](../tests/gtk.sh)检查四边和四角拖拽调整窗口大小、自绘标题栏按钮、重开图片对、锁定取色、系统剪贴板、Swap 和退出重启。测试用 PyGObject 读取虚拟桌面像素，检查普通窗口的顶部圆角、底部直角和最大化后的矩形轮廓。独立版测试先准备图形桌面基础库，再断开容器网络，使用 dpkg 安装 DEB，检查 WebKitGTK 缺席、沙箱助手权限、读图、锁定、交换、重启恢复和最大化。Docker 默认限制嵌套用户命名空间，因此仅在临时容器的回归进程关闭 WebKit 内层沙箱和硬件合成或 Electron 沙箱。发布版仍开启沙箱。发布前需在真实桌面验证默认沙箱、硬件显示、Wayland 及系统拖放。

### 性能验证

`node tests/performance.cjs` 在 1920 × 1080 视口中加载一对合成的 3840 × 2160 图片。缓存模式切换、Blend 和 Tol 分别预热 3 次并采样 20 次，输出中位数和 P95，单位为毫秒。计时截止于界面发布结果，不包含屏幕合成和刷新。持续帧率、冷启动和内存压力应另测。

对比不同提交时保持图片、窗口、缓存状态和运行环境一致。在测试报告中记录提交、系统架构、运行时版本、输入和计时边界，对照[性能目标](requirements.md#性能目标)判断。避免在项目文档中写入个人路径、机器标识或单次跑分。

## 部署

- **网页**。只分发 `dist/PixelCompare-<版本>.html`。静态网站以 `text/html; charset=utf-8` 提供页面。无需后端、独立 WASM 文件或跨源隔离头。若配置 CSP，需允许内嵌脚本和样式、WebAssembly、Blob Worker 和 data URL 图片及字体。优先使用 HTTPS。不要直接托管仓库根目录。
- **Windows x64**。独立版分发 `PixelCompare-<版本>-windows-x64-standalone.exe`，轻量版分发 `PixelCompare-<版本>-windows-x64.exe`。仅轻量版需要 WebView2，无需手动解压。运行时需要可写且允许执行程序的临时目录。
- **Linux ZIP**。安装 WebKitGTK 后完整保留 ZIP 目录结构，启动方式见[项目首页](../README.md#选择运行方式)。
- **Ubuntu**。在生成 DEB 的构建目录中，按需选择下列一种安装方式。安装后从应用菜单启动。

```bash
version=$(python3 -c 'import json; print(json.load(open("desktop/package.json"))["version"])')
# 独立版
sudo dpkg -i "./dist/pixel-compare-standalone_${version}_$(dpkg --print-architecture).deb"
# 轻量版
sudo apt install "./dist/pixel-compare_${version}_$(dpkg --print-architecture).deb"
```

## 缓存与故障排查

- 可预置 `.build/sources/zlib.tar.gz`、`libpng.tar.gz`、`jpeg.tar.gz` 和 `webview2.zip`。脚本仍检查 SHA-256。
- 若找不到系统组件，按 [README](../README.md#轻量版依赖与安装) 安装对应运行库。测试找不到 Chrome 时，设置 `CHROME_PATH` 或安装 Playwright 的匹配浏览器。
- Ubuntu 系统库由 APT 管理。交叉编译需要可访问 Ubuntu Ports 仓库。组件来源与许可见[架构与依赖](architecture.md)。
