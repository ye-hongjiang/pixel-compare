# 从源码构建 Pixel Compare

从干净的源码目录开始，进入包含 `src/`、`scripts/`、`desktop/` 和 `assets/` 的仓库根目录。以下命令使用 Bash，脚本保留 LF 换行。Windows 可以使用已启用 Docker 集成的 WSL。版本号取自 [desktop/package.json](../desktop/package.json)。构建过程创建 `.build/` 和 `dist/`。

构建时，[revision.sh](../scripts/revision.sh) 从源码仓库读取 Git HEAD 的完整哈希和提交日期（沿用提交时区），并检查 `LICENSE`、`src/`、`desktop/`、`scripts/` 和 `assets/fonts/` 的本地改动。Docker 构建由宿主机读取，容器无需复制 `.git`。桌面打包时，[bundle.py](../scripts/bundle.py) 按目标架构向包内页面写入 Windows x64、Linux x64 或 Linux arm64，独立 HTML 始终显示 Web。若缺少 Git 或提交记录，仍可构建，About 保留版本号和平台，日期和 Commit 标为 Unavailable。

要让发布包准确标明对应源码，先提交程序和版本号的改动，再从干净的源码目录构建。这样 About 会隐藏 Source 行。若打包时出现 Local changes，之后提交或发布不会自动更新已经生成的文件。

## Docker 构建

需要 Bash、Docker 和运行 Linux amd64 容器的能力。执行 `docker info` 确认能连接 Docker。首次构建需要访问 Ubuntu 镜像和软件仓库、GitHub 源码归档及 NuGet。

```bash
bash scripts/package.sh all
```

[构建脚本](../scripts/package.sh)先在 Ubuntu 24.04 编译 HTML，打包含 Electron 的 Standalone 版，再用 MinGW-w64 和 NSIS 生成轻量版 Windows EXE。在 Ubuntu 20.04 编译两个轻量版 Linux 架构的程序以保持 glibc 兼容性，直接打包为 DEB。结束时清理临时容器。构建步骤不会安装桌面应用、签名、修改 README 或上传产物。

| 目标 | 生成文件 |
| --- | --- |
| `web` | 独立 HTML |
| `win32-x64` | HTML、单文件 EXE 和仅供测试的 `.build/desktop/PixelCompare-windows-x64.zip` |
| `linux-x64` 或 `linux-arm64` | HTML 和对应架构的轻量版 DEB |
| `standalone` | HTML、Windows 独立 EXE、Linux x64 与 ARM64 独立 DEB |
| `all` | 以上全部发布文件和 `dist/SHA256SUMS` |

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

在 Ubuntu 20.04 amd64 环境中使用同一份源码和刚生成的 `dist/PixelCompare-<版本>.html`。以下命令安装头文件和交叉编译器，并在独立的 APT 目录下载 ARM64 链接库。仅需原生 x64 DEB 时，可跳过交叉编译器和 `arm-libs.sh`，只执行 `python3 -B scripts/desktop.py linux-x64`。

```bash
sudo apt-get update
sudo apt-get install -y --no-install-recommends g++ g++-aarch64-linux-gnu libwebkit2gtk-4.0-dev nlohmann-json3-dev pkg-config python3
bash scripts/arm-libs.sh
python3 -B scripts/desktop.py linux-x64 linux-arm64
```

每个目标按架构独立生成 DEB。打包前检查文件集合、共享页面、版本、架构、执行权限和图标。用 `readelf` 核对 glibc 符号上限。轻量版每个 EXE 和 DEB 必须小于 30,000,000 字节，构建和发布检查均会拒绝超限文件。

## 检查产物

- **共享页面**。按[离线验收](#离线验收)在浏览器中打开本地 `dist/PixelCompare-<版本>.html`。拖入 [msaa-none.png](../assets/test/msaa-none.png) 和 [msaa.png](../assets/test/msaa.png) 的副本，容差设为 0。Compare Info 应显示 409,600 个像素，其中 6,937 个不同，占 1.6936%。在 Help → Licenses 检查项目许可、字体和第三方库声明。
- **桌面目标**。在对应系统上直接运行 Windows EXE 或安装 Linux DEB 后启动。检查本地选图、自动更新和按路径恢复会话。包结构和架构校验无法覆盖目标系统的启动行为。
- **完整打包**。所有目标构建完成后执行以下命令。Docker 的 `all` 目标已自动生成清单。下载者将七个文件和清单放在同一目录，切换到该目录执行 `sha256sum -c SHA256SUMS` 即可。

```bash
python3 scripts/release.py checksums
(cd dist && sha256sum -c SHA256SUMS)
```

完整清单应有七行，分别对应独立 HTML、两个 Windows EXE 和四个 Linux DEB。公开分发前阅读[项目许可与分发说明](../README.md#许可与分发)和[第三方资源](architecture.md#第三方资源)。

## 发布到 GitHub

在仓库根目录执行。只需在 [desktop/package.json](../desktop/package.json) 修改一次 `version`，使用三段数字，不带 `v`。按上文的 Docker `all` 或本地构建流程生成全部七个文件。建议使用干净的构建目录，避免混入同一版本的旧文件。桌面包内部的 HTML 和可执行文件名保持固定。

1. 在宿主机运行 `python3 scripts/release.py prepare`。脚本只处理当前版本的七个文件，重新生成 `dist/SHA256SUMS` 和 README 中两个 `downloads` 标记之间的「安装与使用」章节。README 和 Release 分别排版，共用下载链接、文件大小、桌面版下载表和 Ubuntu 安装命令。README 的版本号链接到完整发布说明。校验清单可从 Release 附件下载。仅需生成校验清单时使用 `checksums`。
   `prepare` 在新版文件齐全并生成校验清单后，自动删除本地 `dist/` 中可识别的旧版 EXE、DEB、HTML 和历史 Linux ZIP。需归档的旧包请提前移出该目录。单独构建、`checksums` 和 `check` 不清理旧包。
2. 运行 `python3 scripts/release.py check` 检查下载表和清单是否匹配本地文件。执行[自动化回归](#运行测试)，并完成[逐包功能验收](#逐包功能验收)。全部通过后，检查版本和 README 差异，将源码和文档提交并推送到 `main`。不要提交 `dist/` 或本地测试记录。
3. 仅在正式发布新版本时，使用已获仓库写权限的 [GitHub CLI](https://cli.github.com/) 登录 GitHub.com，运行 `python3 scripts/release.py publish`。该命令再次检查本地文件，要求工作区干净、当前提交与 GitHub 上的 `main` 一致且版本标签尚不存在。

[发布脚本](../scripts/release.py) 在 `ye-hongjiang/pixel-compare` 创建草稿，上传七个交付文件、校验清单和仓库根目录的 `LICENSE`。发布说明链接到本版许可证附件和对应标签的源码归档。远端文件名、数量及 SHA-256 均匹配后，才将草稿发布为最新正式版。上传或验证失败时检查 GitHub 的草稿和错误信息，确认后再清理未完成的草稿并重试。脚本不会替换已发布的版本。派生仓库应先修改脚本中的 `REPO`。

### 同步到 GitHub Pages

正式版发布后，[Pages 工作流](../.github/workflows/pages.yml) 自动读取 GitHub 标记为 Latest 的正式版，下载对应的单文件 HTML 和 `SHA256SUMS`。HTML 的 SHA-256 必须同时匹配清单和 GitHub 附件摘要。工作流仅将这份 HTML 作为 `index.html` 部署到[在线版](https://ye-hongjiang.github.io/pixel-compare/)，随后从公网读取页面并再次校验。推送源码、保存草稿和发布预发布版均不会触发部署。

发布后在 Actions 中确认 **Publish HTML to GitHub Pages** 成功。用新的桌面浏览器配置打开 README 顶部的「在线使用」，核对 About 版本、左右选图、样图统计和导出。若同步失败，先检查日志和附件，修复后在该工作流选择 **Run workflow**，从 `main` 重新同步当前正式版，无需重发 Release。

首次配置时，在 **Settings → Pages** 选择 **GitHub Actions** 作为来源。若 `github-pages` 环境限制部署来源，允许 `main` 分支和 `v*.*.*` 标签。派生仓库请一并调整 README 和本文中的在线地址。

### 离线验收

**宿主机保持联网。** 验收的是应用能否仅靠本地资源启动、打开图片、比较和导出，以及能否在 Help → Licenses 阅读许可全文。只隔离被测浏览器上下文、应用进程或 Linux 测试环境。无需关闭网卡、断开 Wi-Fi、修改系统代理或全局防火墙。构建时下载依赖、首次安装轻量版运行库和上传 Release 可以使用网络。

| 对象 | 测试方法与判定 |
| --- | --- |
| HTML 本地文件 | 使用新的桌面浏览器配置，双击成品检查打开方式。自动化可在首次导航前对独立浏览器上下文调用 `setOffline(true)`，直接打开成品的 `file:` 地址。核对功能可用且没有外部请求。分别记录双击和自动化结果。 |
| HTML 静态托管 | 另开干净的浏览器上下文，通过回环地址的 HTTP 静态服务加载同一文件。允许访问该服务，核对没有外部资源请求或数据上传。此项单独记录。 |
| Windows x64 | 真机分别启动两个 EXE，使用独立测试配置。可限制本次启动的进程树访问外网，或记录启动至退出的进程树网络活动，确认无需外部请求。轻量版预装 WebView2。Standalone 另验证 WebView2 不可用时仍能启动和比较，检查实际使用随包运行时。 |
| Ubuntu | 先准备图形桌面基础库和测试工具。轻量版允许 APT 解析并安装 WebKitGTK，再隔离外网验证运行。Standalone 在未安装 WebKitGTK 的隔离环境中离线安装、启动并操作。可用无外网的 Docker 容器或不接入网络的 QEMU 来宾。 |

记录所用方法及其范围。浏览器离线模式只覆盖该上下文。将 WebView2 路径指向空目录只检查运行时依赖。使用网络观察时记录实际覆盖的进程及请求，不能把未观察的进程算作已验证。若证据不足，标明缺项并继续其他测试，保持宿主机网络不变。

### 逐包功能验收

每次发布都要用 `dist/` 中准备上传的文件，逐个验证[产品需求与验收](requirements.md)中的全部适用功能。以下清单用于防止遗漏基本操作。新增功能时同步补充清单和回归用例。

| 成品 | 启动与安装检查 |
| --- | --- |
| Windows x64 轻量版、Standalone 两个 EXE | 每次先退出上一实例，保留默认临时目录，分别双击启动。验证轻量版使用 WebView2，Standalone 在没有可用 WebView2 时也能离线运行。检查退出后临时目录清理 |
| Linux x64、ARM64 各自的轻量版和 Standalone 共四个 DEB | 可在 Docker 或 QEMU 中使用对应架构的 Ubuntu，逐包[安装并启动](#ubuntu-安装兼容性)，验证各目标 Ubuntu LTS 的依赖解析或离线安装。在图形桌面中操作，可使用 Xvfb 和 Openbox |
| 单文件 HTML | 按[离线验收](#离线验收)在实际桌面浏览器中验证本地文件和 HTTP 静态托管，两种入口各跑一遍功能清单 |

每个成品从空白会话开始，使用独立测试配置和样图副本。先检查 Home 可见且可操作，再依次验证下列功能。

Windows 上建议用专门的测试账户验收两个便携包。轻量版从进程的 `APPDATA` 读取会话目录，Standalone 使用 Electron 的 `userData`。**仅修改子进程的 `APPDATA` 不能保证隔离 Standalone 的历史。** 便携启动器不会转发 `--user-data-dir`。先确认实际使用的 `Pixel Compare/sessions.json` 是本次测试专用文件，再执行删除或清空操作。若已有个人记录，换用空白的测试账户。解包回归可直接向 Electron 指定临时目录，并核对 `app.getPath('userData')`。

- [ ] **左右选图**。点击 Start new session，分别点击 Open Left Image 和 Open Right Image，通过真实文件选择器依次打开 [msaa-none.png](../assets/test/msaa-none.png) 和 [msaa.png](../assets/test/msaa.png)。第一张应立即显示，第二张加载后核对两侧文件信息、三窗格和 Compare Info。未翻转、容差为 0 时应有 6,937 个差异像素（1.6936%）。
- [ ] **其他输入与错误处理**。逐侧测试文件夹按钮、`Ctrl+O`、单图及双图拖放、粘贴、替换和取消。覆盖 PNG、JPEG、BMP、损坏和超限文件，失败后原比较仍可用。
- [ ] **比较与视图**。按[可复核的用例](requirements.md#可复核的用例)检查 Tol、Range、Blend、容差、灰度、混合权重、透明像素和不同尺寸。检查 Swap、水平及垂直翻转、三图联动缩放和平移、1:1、Fit 和分隔线。
- [ ] **取色与输出**。放大后在三图分别锁定像素，检查红框对齐、RGBA、Hex、差值、键盘移动和解锁。实际粘贴核对复制的数值、统计、左右原图和差异图。用 Save Diff 保存并重新打开 PNG，确认无标记且源图未被改写。
- [ ] **会话与更新**。验证新建、切换、排序、关闭标签，搜索、重开、删除和清空历史。测试 Auto Reload 开关、覆盖文件、切换标签及退出重启。桌面检查按路径恢复和单侧缺图，网页检查来源隔离、重新选图和浏览器不支持监测时的降级行为。
- [ ] **界面与窗口**。逐项操作工具栏、快捷键、Help 和 Licenses，检查窄窗口及不同显示缩放。在 Home 和比较页打开 Help 右侧的 About，核对立方体图标、版本号、目标平台、源码提交日期、完整哈希和 Copy info 的复制内容。桌面检查移动、调整大小、最小化、最大化、还原及正常退出，确认还原后仍可操作。

可用界面自动化执行真实操作。只检查窗口句柄、模拟选图返回值、预置历史、运行解包副本或检查文件架构，都不能替代成品验收。Linux 的容器和全系统仿真结果可用于发布验收，无需另做真机验收。记录各环境的 Ubuntu 版本、架构、虚拟显示和沙箱设置，区分依赖解析模拟、实际安装及界面操作。

每次构建单独保存源码提交、文件名和 SHA-256。逐包记录平台、架构、浏览器或运行时、网络与沙箱设置、测试步骤、结果及证据位置。HTML 两个入口分开记录。同版本重打包时按校验值区分各轮结果。脚本中断或窗口定位失败时保留最后通过的步骤，单独记录重试结果。

仅产品明确不提供的功能可标为不适用，并核对相应的降级行为。**任一适用项失败、未测或受阻，暂停发布。** 修复后对所有变更的成品重新完整验收，发布前核对待上传文件与通过验收的校验值一致。记录、日志和截图仅存放在已由 Git 排除的 `.local-tests/` 中。

## 运行测试

使用 Node.js 22.16 或更高版本及 npm。先执行 `node --version` 和 `npm --version` 检查。若系统自带的 Node.js 版本较低，可在独立终端中用版本管理器切换到 Node.js 24，例如使用 nvm 时执行 `nvm install 24` 和 `nvm use 24`。测试脚本读取已生成的产物，修改源码后请先重新构建。

### 打包一致性测试

生成 HTML 后，在仓库根目录运行 `python3 -B tests/bundles.py` 和 `python3 -B tests/release.py`。Windows 可将 `python3` 换成 `py -3`。[打包测试](../tests/bundles.py) 验证桌面文件、图标、CPU 架构和各架构的 DEB 输出。[发布测试](../tests/release.py) 在临时目录中检查版本升级、校验清单与发布条件，不访问 GitHub。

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

Standalone 测试在带 `~` 的目录下运行，覆盖 Windows 短路径中 `~` 和 `%7E` 表示同一文件的情况。自动化测试替代系统选图对话框的返回值，分别点击左右选图按钮，检查两侧画布、文件路径和比较状态。

发布前另按[逐包功能验收](#逐包功能验收)检查最终 EXE 和已安装的 DEB，尤其要使用真实系统对话框分别打开左右图片。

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

在 Docker 中使用与容器架构匹配的 DEB。以下示例假设输出目录只有当前版本。ARM64 环境改用 `arm64.deb` 结尾的包。

```bash
bash tests/ubuntu.sh dist/pixel-compare_*_amd64.deb dist/pixel-compare-standalone_*_amd64.deb
bash tests/ubuntu.sh dist/pixel-compare-standalone_*_amd64.deb
```

[安装回归](../tests/ubuntu.sh)默认依次测试 Ubuntu 20.04、22.04、24.04 和 26.04，可以在包路径后指定一个或多个版本。两种版本都用 Xvfb、Openbox 和 [GTK 交互脚本](../tests/gtk.sh)从空白会话开始，分别通过左右按钮打开系统文件选择器，加载样图，检查锁定取色、Swap、重启恢复和最大化。重开后复制右图，从系统剪贴板读出 PNG 与样图逐像素比较，再按 `Ctrl+V` 粘贴到左侧，确认只有左侧变为剪贴板来源。

第一条命令按轻量版 → Standalone → 轻量版的顺序覆盖安装，逐次核对包名、唯一菜单入口、运行时文件和界面操作。第二条命令单独检查 Standalone 离线安装。发布前还应从旧的 `pixel-compare-standalone` 迁移，检查旧入口已移除、切换后能重开原会话。

轻量版用 APT 安装同一份 DEB，另测四边和四角拖拽、自绘标题栏按钮，并用 PyGObject 读取虚拟桌面像素，检查普通窗口的顶部圆角、底部直角和最大化后的矩形轮廓。独立版测试先准备图形桌面基础库，再断开容器网络，使用 dpkg 安装 DEB，检查 WebKitGTK 缺席和沙箱助手权限。

轻量版的 GTK 回归还会创建一个独立的拖放源。先一起拖入两张图片，再从空白比较开始，分别拖入右图和左图。检查鼠标悬停时尚未请求文件列表，松开后才读取路径，并核对最近会话中的左右顺序。发布验收时还要核对两种拖法的比较结果，以及拖动中按 Esc 后原图和会话保持不变。

在 x64 主机上验证 ARM64 时，可用 QEMU 全系统仿真启动 ARM64 Ubuntu。在来宾系统内按上述方式安装对应 DEB，准备 `tests/gtk.sh` 和 `assets/test/` 的副本，在虚拟桌面执行 GTK 回归并完成逐包功能清单。仅做 APT 依赖模拟不能覆盖安装和启动。

隔离环境限制嵌套用户命名空间或硬件合成时，可仅对临时测试进程关闭 WebKit 内层沙箱、硬件合成或 Electron 沙箱。发布包仍启用默认沙箱。真实桌面上的默认沙箱、硬件显示和 Wayland 可另做补充验证。

### 性能验证

`node tests/performance.cjs` 在 1920 × 1080 视口中加载一对合成的 3840 × 2160 图片。缓存模式切换、Blend 和 Tol 分别预热 3 次并采样 20 次，输出中位数和 P95，单位为毫秒。计时截止于界面发布结果，不包含屏幕合成和刷新。持续帧率、冷启动和内存压力应另测。

对比不同提交时保持图片、窗口、缓存状态和运行环境一致。在测试报告中记录提交、系统架构、运行时版本、输入和计时边界，对照[性能目标](requirements.md#性能目标)判断。避免在项目文档中写入个人路径、机器标识或单次跑分。

## 部署

- **网页**。只分发 `dist/PixelCompare-<版本>.html`。静态网站以 `text/html; charset=utf-8` 提供页面。无需后端、独立 WASM 文件或跨源隔离头。若配置 CSP，需允许内嵌脚本和样式、WebAssembly、Blob Worker 和 data URL 图片及字体。优先使用 HTTPS。不要直接托管仓库根目录。
- **Windows x64**。独立版分发 `PixelCompare-<版本>-windows-x64-standalone.exe`，轻量版分发 `PixelCompare-<版本>-windows-x64.exe`。仅轻量版需要 WebView2，无需手动解压。运行时需要可写且允许执行程序的临时目录。
- **Ubuntu**。两种打包方式都安装为 `pixel-compare`，共用 `/opt/pixel-compare/` 和菜单中的 Pixel Compare。先退出应用，再选择下列一条命令。切换到同版本轻量版时，`--reinstall` 可避免 APT 跳过安装。

```bash
version=$(python3 -c 'import json; print(json.load(open("desktop/package.json"))["version"])')
# 独立版
sudo dpkg -i "./dist/pixel-compare-standalone_${version}_$(dpkg --print-architecture).deb"
# 轻量版
sudo apt install --reinstall "./dist/pixel-compare_${version}_$(dpkg --print-architecture).deb"
```

## 缓存与故障排查

- 可预置 `.build/sources/zlib.tar.gz`、`libpng.tar.gz`、`jpeg.tar.gz` 和 `webview2.zip`。脚本仍检查 SHA-256。
- 若找不到系统组件，按 [README](../README.md#安装与使用) 安装对应运行库。测试找不到 Chrome 时，设置 `CHROME_PATH` 或安装 Playwright 的匹配浏览器。
- Ubuntu 系统库由 APT 管理。交叉编译需要可访问 Ubuntu Ports 仓库。组件来源与许可见[架构与依赖](architecture.md)。
