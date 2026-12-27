# Pixel Compare 协作约定

先读[产品需求与验收](docs/requirements.md)和[会话术语](GLOSSARY.md)。下载与安装见[项目首页](README.md#安装与使用)，开发环境与命令见[构建指南](docs/build.md)，源码结构和资源许可见[架构与依赖](docs/architecture.md)。

文档用中文，界面文案和代码标识符用英文。涉及使用方式、数据存放或可见范围的变更，先确认需求。功能变化同步更新需求、使用说明和测试。区分产品目标、实现限制和实际测量，文档示例从干净的源码目录开始，使用仓库相对路径或环境变量。不要提交个人路径、机器标识、会话数据或本地执行日志。

## 开源仓库与本地测试

- 提交的内容应面向开源用户和贡献者。测试代码、环境搭建说明和复现步骤应能在干净的源码目录中使用，不依赖个人机器配置。
- 本地测试环境配置、专用脚本和测试记录（含截图、日志、实测数据）仅保存在本机。需要归档时放入仓库根目录的 `.local-tests/`，不得提交、推送到远端仓库或打入发布包。
- 首次归档前，在当前仓库的 `.git/info/exclude` 中加入 `/.local-tests/`。提交前检查暂存内容，确认没有夹带本机资料。

## 代码与交付

- 发布目标限定为 Windows x64、Linux x64、Linux ARM64 和独立 HTML。桌面 GUI 为主，HTML 支持双击离线打开或静态托管。只做图片比较与会话管理，无 CLI、后台接口、遥测、外部 CDN 或用户数据上传。
- `src/app.ts`、`src/index.html`、`src/viewport.ts` 负责共享界面和 Canvas 2D 视图。`src/history.ts` 管理会话，`src/watch.ts` 管理自动更新。`desktop/` 提供轻量版 WebView2、WebKitGTK 宿主及 Standalone 版 Electron 宿主，`src/desktop.ts` 对接桌面接口。
- `src/worker.ts` 调度 `src/core/` 的 C++20 WebAssembly 引擎。图片库静态链接，标量与 SIMD128 按能力选择，结果必须逐字节一致。自有计算不依赖 GPU 或跨源隔离。优先处理当前模式，不发布过期任务结果。
- 工具链不限 Ubuntu 发行版。更新依赖时记录版本、来源、校验值、许可和可复现的构建步骤。保留 HTML 内嵌 Cascadia Mono 和 OFL。功能图标在 `src/icons.ts` 中自行绘制，不从第三方软件提取资源。更新图标时同步检查 README 示意图。

## 修改时保持的行为

- 图片宽、高各不超过 3840。按左上角对齐，忽略旧会话偏移。严格比较非预乘 RGBA，保留透明像素的 RGB。分母取两图并集。显示、棋盘格和红框均不得改写取色、统计或导出结果。不得写回源图或改动原始测试图片。
- 打开标签的原图、差值、灰度、统计和各模式最近结果常驻内存。后台不持续绘制。预算不足时保留已有内容，拒绝新输入。
- 遵守[比较窗口与交互](docs/requirements.md#比较窗口与交互)。保持两排直接操作的图标、固定三窗格、独立左栏和稳定的 Pixel Details。拖动只平移。原图选择与焦点分开处理，点击差异图不能改变翻转目标。保留左右粘贴、锁定取色和数值复制。
- 遵守[文件与会话](docs/requirements.md#文件与会话)。桌面按路径重读当前文件，仅向页面开放用户选取、拖入或历史授权的路径，保持只读、上下文隔离和沙箱。网页按浏览器配置和来源隔离，无法持久化时退回内存。两端均不存图片快照。Auto Reload 只跟踪可见会话的授权文件，不支持时置灰。
- 以确认的产品规则处理与 BC4 的差异。记录实际对照结果与尚未验证的项目，不能把近似映射当作已验证的逐像素一致性。

## 构建与检查

按[构建文档](docs/build.md)准备环境，先构建 HTML，再按需构建 Windows 便携 EXE 和 Linux DEB。Linux 仅发布 DEB，可按架构独立构建。Windows 的中间 ZIP 仅用于测试。轻量版桌面文件每个小于 30,000,000 字节。Standalone 版自带 Chromium，提供 Windows 单 EXE 和两个 Linux DEB，需验证无系统 WebView 的离线使用。保持 Ubuntu 20.04 的 glibc 2.31 兼容上限，验证各 LTS 的自动依赖解析和实际启动。修改源文件后重新构建对应产物，不直接编辑 `dist/`。

| 修改范围 | 验证重点 |
| --- | --- |
| 引擎或图片格式 | `node tests/smoke.cjs`、`node tests/browser.cjs`。复核[样图统计和透明像素用例](docs/requirements.md#可复核的用例)、尺寸边界、标量与 SIMD、PNG 回读 |
| 界面或会话 | `node tests/browser.cjs`、`node tests/sessions.cjs`。检查离线与 HTTP、存储隔离、清空与恢复、多标签 Swap、工具栏、三图联动、锁定、拖动容差和字体 |
| 文件监测 | `node tests/reload.cjs`、`node tests/sessions.cjs`。检查文件覆盖、写入中断、切换标签、解码期间关闭开关和浏览器降级 |
| 桌面应用 | `node tests/desktop.cjs <可执行文件路径>`。检查退出重启、覆盖后按路径恢复、单侧缺图与文件权限边界 |
| 分发包 | 构建 HTML 后运行 `python3 -B tests/bundles.py` 和 `python3 -B tests/release.py`。Windows 运行 `tests/portable.ps1` 和 `tests/portable.ps1 -Standalone` 验证独立启动和临时目录清理。Linux 运行 `bash tests/ubuntu.sh <DEB路径>` 验证安装和图形界面 |
| 性能 | `node tests/performance.cjs`。说明设备、输入、预热、采样和计时边界 |

报告实际测试平台、结果和未覆盖项。仅检查打包结果或文件架构不能代替启动和交互验证。

## 发布规范

**每次发布前，必须对本次拟上传的七个成品逐一完成[全功能验收](docs/build.md#逐包功能验收)。** 上面的按修改范围检查只用于日常开发。发布时即使只修复一个问题，也要实测每个成品的全部适用功能，包括从空白会话分别点击左右选图按钮、通过真实文件选择器加载图片并核对比较结果。不得用其他平台、架构、打包方式或上次发布的结果代替。

Windows 两个 EXE 在 Windows x64 真机上测试，独立 HTML 使用实际桌面浏览器，分别验证本地文件和 HTTP 入口。按[离线验收](docs/build.md#离线验收)验证应用不依赖外网。宿主机保持联网，不要断开整机网络或修改系统网络设置。分别记录网络隔离范围和运行时条件，不能用一项推断另一项。

Linux 可在 Docker 容器和 QEMU 全系统仿真中完成发布验收，无需另做真机验收。按[Ubuntu 安装兼容性](docs/build.md#ubuntu-安装兼容性)在对应架构的 Ubuntu 环境中逐包安装、启动和操作，记录 Ubuntu 版本、架构、虚拟显示及沙箱设置。仅在隔离测试环境中调整沙箱，发布包保留默认沙箱。

任一成品有失败、漏测或因环境受限无法验证的适用功能，暂停发布并报告具体缺口。修复后重新打包，对所有变更的成品重新完整验收。测试记录只留在本地。

本地 `dist/` 只保留最新版的七个发布文件和 `SHA256SUMS`。完整打包后运行 `python3 scripts/release.py prepare`，确认新版齐全后再自动清理旧版产物。不要清空整个目录或删除无关文件。

README 和 GitHub Release 由[发布脚本](scripts/release.py)分别排版，共用下载链接、文件大小、桌面版下载表和 Ubuntu 安装命令。

README 使用固定章节「安装与使用」。版本号链接到对应 Release，依次列出浏览器版、桌面版和 Windows、Ubuntu 的简要安装说明。首页不重复 Release 全文，不写操作教程。开发文档导航放在 [docs/README.md](docs/README.md)，校验清单随 Release 附件发布，首页不列出这两项。

GitHub Release 正文以 `## v{version}` 开头，按以下顺序使用三级标题。

- **1. 单文件 HTML**　说明下载后可用浏览器离线打开，单独列出下载链接和大小。
- **2. 桌面应用（GUI）**　简述 Standalone 内置 Electron，轻量版使用系统运行时。下载表按 Windows x64、Linux x64（amd64）、Linux ARM64 排列，分 Standalone 和轻量版两列，每个链接标注格式和实际大小。Windows 提供 EXE，Linux 仅提供 DEB。
- **轻量版依赖与安装**　给出 Windows x64 的 WebView2 Runtime 官方下载入口和安装步骤。Linux 只写 Ubuntu，先说明如何用 APT 安装对应架构的 DEB，再按 Ubuntu 版本列出预装 WebKitGTK 的命令。

版本号只在 `desktop/package.json` 的 `version` 中修改。按[发布流程](docs/build.md#发布到-github)运行 `python3 scripts/release.py prepare`，自动更新 README 安装章节和校验清单。发布前运行 `python3 scripts/release.py check`，发布后核对两处说明和七个下载链接。调整格式时修改对应模板和[发布测试](tests/release.py)，不要手改生成内容。
