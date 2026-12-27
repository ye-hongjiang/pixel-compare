# 架构与依赖

桌面应用和网页共用一份 HTML。开发环境和打包命令见[构建指南](build.md)，图像比较的精度、坐标及统计口径见[产品需求](requirements.md#比较规则)。

## 源码结构

| 入口 | 职责 |
| --- | --- |
| [index.html](../src/index.html)、[app.ts](../src/app.ts)、[viewport.ts](../src/viewport.ts) | 窗口布局、工具栏、会话交互、三窗格渲染和取色标记 |
| [client.ts](../src/client.ts)、[protocol.ts](../src/protocol.ts)、[worker.ts](../src/worker.ts) | 主线程与 Worker 通信、任务调度和缓存 |
| [codec.cpp](../src/core/codec.cpp)、[compare.cpp](../src/core/compare.cpp) | 图片编解码、翻转映射、比较、统计和取样 |
| [history.ts](../src/history.ts)、[watch.ts](../src/watch.ts) | 会话持久化、文件变更与自动更新 |
| [desktop.ts](../src/desktop.ts)、[bridge.js](../desktop/bridge.js)、[host.hpp](../desktop/host.hpp) | 桌面消息、原生文件授权、会话持久化 |
| [bundle.py](../scripts/bundle.py)、[desktop.py](../scripts/desktop.py)、[deb.py](../scripts/deb.py) | 固定打包输入，验证桌面归档并生成各平台分发包 |

## 比较引擎与内存

- 主线程使用 TypeScript、HTML、CSS 和 Canvas 2D 处理交互、会话和显示。[Worker](../src/worker.ts) 通过 `WebAssembly.validate` 选择标量或 SIMD128 模块。两个模块都已静态链接图片库，无需系统图片库或 GPU。
- [解码与编码](../src/core/codec.cpp)、[翻转映射、比较、统计与取样](../src/core/compare.cpp) 在 Worker 内执行。解码与 PNG 编码同步执行，比较按行分块，约每 5 ms 让出事件循环。优先处理当前模式，丢弃过期结果。主线程使用独立的显示缓冲区，不长期持有 WASM 内存视图。
- 取色、统计和导出直接使用非预乘 RGBA。每个打开的比较保留两张只读原图、三种模式各自最近的结果、每像素各 1 字节的差值图和灰度图、通道统计及 256 项差值直方图和前缀和。阈值内的非零像素数等于 `prefix[t] − histogram[0]`，可常数时间查询。生成显示图仍需逐像素计算。
- 当前工程保护值为单文件 256 MiB、核心常驻缓存合计 1 GiB。新图解码后在提交前核算预算，超限保留原内容。按五张 RGBA 图和两张单字节图估算，同尺寸的 3840 × 2160 图片对约占 174 MiB，3840 × 3840 约占 309 MiB。临时解码、缓冲区、显示副本和宿主开销另计。
- [视图](../src/viewport.ts) 按窗格实际可见区域和物理像素分配显示画布。活动标签复用原尺寸显示副本，锁定红框单独绘制。原始像素、模式公式及统计口径见[产品需求](requirements.md#比较规则)。
- C++ 负责比较任务的大小、对齐和字段布局。Worker 通过导出函数初始化任务、设置来源和读取统计值。[取样协议](../src/protocol.ts) 统一定义邻域半径和索引。RGBA 与有效标记分开传递，区分越界位置和完全透明的有效像素。

## 文件与会话边界

### 图片替换与历史记录

[比较标签](../GLOSSARY.md#术语)内的图片加载按顺序执行。Worker 先解码候选图片并检查内存预算，原图和比较结果继续可用。主线程收到回复后复核标签和监测任务是否仍然有效，再按请求编号通知 Worker 提交或丢弃。提交消息排在后续比较、取色和导出之前。取消请求或关闭标签会释放候选数据。

[会话模块](../src/history.ts) 按左右有序的来源标识去重。最近会话保存独立的参数快照。重开记录时，只有记录和左右来源都匹配的标签才可复用。Swap 更新当前标签和对应记录，其他标签的左右顺序保持不变。

删除记录或清空历史时取消相应的延迟写入。清空历史还会使此前已开始的加载失去写入历史的资格。自动重载和恢复只更新仍存在的记录，用户主动打开图片或修改比较设置可再次创建记录。

### 桌面

Windows 轻量版由 WebView2 接收拖入的文件。页面只在 Home 或图像窗格收到真实拖放时将文件对象和落点传给宿主。宿主核对页面来源，从 WebView2 文件对象读取绝对路径，拒绝用页面提供的路径字符串授予读取权限。

Standalone 由 [Electron 主进程](../desktop/main.cjs)创建窗口并加载本地文件。[预加载脚本](../desktop/preload.cjs)用 contextBridge 提供固定接口，渲染器开启沙箱与上下文隔离，关闭 Node 集成。主进程验证调用页面和路径，系统选择器、真实拖放与历史可授权文件，拒绝网页导航、弹窗和外部网络请求。Linux 使用自绘标题栏，窗口边缘由 Electron 和窗口管理器处理。两个桌面版本共享会话文件，Standalone 通过 fs.watch 监测目录变更。

轻量版的 [Windows 宿主](../desktop/windows.cpp)使用 Win32 与系统 WebView2。窗口只加载映射到内存请求处理器的本地页面，拦截 HTTP 和 HTTPS 请求，拒绝其他导航及新窗口。应用不启动 HTTP 服务。[Linux 宿主](../desktop/linux.cpp)使用 GTK 3 和临时 WebKitGTK 上下文，以 `about:blank` 加载本地内容，启用网页进程沙箱并阻止后续导航。Linux 窗口保留 GTK 客户端装饰，由 GTK 管理四边和四角的调整大小区域。原生标题栏控件保持隐藏，页面绘制标题栏和按钮，宿主处理窗口移动、最大化与还原。

[打包脚本](../scripts/bundle.py)仅在桌面副本加入内容安全策略和消息接口。网页没有系统文件接口。宿主只接受固定操作，系统选择器、外部文件拖放和原有历史中的绝对路径可授予只读权限。写入会话时再次验证路径。轻量版分块读取，Standalone 使用只读文件句柄。两版均检查大小和修改时间。导出 PNG 由系统保存对话框确定目的文件，不允许覆盖已授权源图。

沿用 `sessions.json`。Windows 位于 `%APPDATA%/Pixel Compare/`，Linux 位于 `${XDG_CONFIG_HOME:-$HOME/.config}/Pixel Compare/`。关闭前刷新比较参数，宿主收到保存请求后原子替换历史文件。轻量版在 Windows 使用 Shell 文件通知，Linux 使用 GFileMonitor，均由活动比较发起并辅以 800 ms 元数据检查。

### 浏览器

[会话模块](../src/history.ts) 使用当前浏览器配置及来源下的 localStorage。文件入口与网站入口的历史不互通。禁用存储时退回内存。建议静态站点使用 HTTPS。剪贴板权限受限时可手动复制文本或下载 PNG。

- Auto Reload 是全局偏好，默认开启。支持的安全上下文中使用 [showOpenFilePicker](https://developer.mozilla.org/en-US/docs/Web/API/Window/showOpenFilePicker) 或拖放事件的 [getAsFileSystemHandle](https://developer.mozilla.org/en-US/docs/Web/API/DataTransferItem/getAsFileSystemHandle) 获取只读文件句柄。普通远程 HTTP 下通常不可用。只有具备句柄的图片会跟踪磁盘变化。文件句柄不写入会话。
- [文件监测](../src/watch.ts) 优先使用 [FileSystemObserver](https://developer.mozilla.org/en-US/docs/Web/API/FileSystemObserver)。注册期间、缺少通知或注册失败时，约每 800 ms 检查一次大小和修改时间。无变更时不读取图片内容。纯元数据检查无法识别大小和修改时间都未改变的覆盖。
- 收到通知后合并短时间内的多次变更，两次读取间隔 200 ms，大小和时间均稳定才尝试解码。失败时保留原图并延迟重试，连续失败后显示非模态提示。每侧独立处理，切换标签、关闭开关、替换文件或进入后台会停止原监测。失去授权后需重新选图。

## 构建依赖

| 依赖 | 版本 | 构建要点和随包许可 |
| --- | --- | --- |
| zlib | 1.3.2 | zlibstatic，LICENSE |
| libpng | 1.6.58 | 只用静态 PNG 和上面的 zlib，关闭目标平台专用优化，LICENSE |
| libjpeg-turbo | 3.1.4 | jpeg-static，禁用宿主 SIMD，按 wasm32 设置 size_t 和 unsigned long 的探测值为 4，LICENSE.md 和 README.ijg |

1. [deps.sh](../scripts/deps.sh) 用 emcmake、CMake 和 Ninja 交叉编译依赖。
2. [core.sh](../scripts/core.sh) 使用 em++、C++20 和 -O3，分别生成标量和 -msimd128 两个独立模块。静态链接三个图片库，WASM 线性内存可增长至 2 GiB。
3. [build.sh](../scripts/build.sh) 分别用 WebWorker 和 DOM 类型检查两套 TypeScript 入口。[build.mjs](../scripts/build.mjs) 通过 esbuild 打包脚本，内嵌两个 WASM、Worker、CSS、图标和许可。许可包括 Ubuntu 包内的 Emscripten MIT 文本与 musl COPYRIGHT，非 Ubuntu 工具链需检查这两个文件路径。
4. [desktop.py](../scripts/desktop.py) 由同一份 HTML 生成桌面页面，编译 C++17 宿主并检查归档条目、执行权限、内容和 CPU 架构。轻量版包内的 `json-license.txt` 保留 nlohmann/json 的版权与许可。构建使用 [Ubuntu nlohmann-json3-dev](https://packages.ubuntu.com/noble/nlohmann-json3-dev) 的 MIT 许可头文件。Ubuntu 24.04 包 3.11.3-1 的 SHA-256 为 `85e4e95dc4bdc6034d593e1933ee88e085319fee36cae83c178e8ddc1a66e8fd`，Ubuntu 20.04 包 3.7.3-1 为 `6239d42dbf15f881711ace5d0530f56dadc761fb11270f1223f3b6945d975ca2`。
5. Windows 使用 [Microsoft.Web.WebView2 1.0.4402.50](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4402.50)，NuGet 归档 SHA-256 为 `ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b`。随包分发 x64 加载器 DLL 和原始许可证 `WebView2-LICENSE.txt`（BSD 三条款）。[NSIS 启动器](../scripts/portable.nsi)以普通用户权限展开本次运行的临时目录，退出后清理。WebView2 Runtime 由系统提供。
6. [deb.py](../scripts/deb.py) 校验轻量版 Linux 的可执行文件、共享页面、图标和许可文件，按目标架构直接生成 XZ 压缩的 DEB，将主程序和资源安装到 `/opt/pixel-compare/`。包内不设置 setuid 文件。版本取自 [desktop/package.json](../desktop/package.json)。
7. [Standalone 打包器](../scripts/standalone.py)使用 [Electron 45.8.2](https://github.com/electron/electron/releases/tag/v45.8.2)。三个目标的 SHA-256 固定在脚本的 `DIGESTS` 中，可用该版本的 `SHASUMS256.txt` 复核。保留 Electron 的 MIT 许可 `LICENSE` 和 Chromium 的 `LICENSES.chromium.html`。Windows 临时展开目录和 Linux 的 `/opt/pixel-compare/` 均包含这两个文件。Linux DEB 仅为已校验的原版 chrome-sandbox 设置 root 所有的 4755 权限。发布包不关闭沙箱。升级运行时需更新版本和三个哈希，重建并复测全部独立包。

### Linux 兼容边界

轻量版优先动态加载系统提供的 WebKitGTK 4.1，无此库时尝试 4.0。两者使用相同的 GTK 3 接口，各自加载匹配的 JavaScriptCore 和 libsoup。系统管理 GTK 和 WebKitGTK 的版本及安全更新。

GTK 使用透明窗框时，宿主用 GTK 样式设置顶部圆角和阴影轮廓，再用 Cairo 对页面顶部两角做抗锯齿裁切。X11 使用不透明窗框时，窗口区域只能按整像素保留或剔除，弧线在低分辨率下可能有细小台阶。两种方式均保留 GTK 的调整大小区域，最大化时恢复矩形。

交叉编译取自 Ubuntu Ports focal 的 GLib、GTK 和 Cairo 运行库仅用于链接，包名、版本、来源及 SHA-256 见 [arm-libs.sh](../scripts/arm-libs.sh)。许可见 Ubuntu 对应包的 copyright，GLib 和 GTK 使用 LGPL，Cairo 可选 LGPL 2.1 或 MPL 1.1。

打包时用 `readelf` 检查 ELF 文件引用的 GLIBC 符号。最高版本写入 `libc6` 最低依赖，超过 2.31 则拒绝生成 DEB。符号检查无法验证其他库的 ABI，需实际安装并启动。系统库依赖优先使用 t64 包名，同时保留较早发行版的名称。

## 应用图标

Pixel Compare 的[应用图标](../src/brand/mark.svg)使用[共享绘制规则](../src/brand/cube.mjs)。立方体占奇数列，中棱独占一列，与左右外框等宽。斜棱每横移两格升降一格。画布多出的一像素留在透明边距中。HTML 内嵌 [16 像素 SVG](../src/brand/favicon.svg)，页面加载或显示缩放变化时，按 16 CSS 像素对应的物理尺寸重新绘制 PNG，供 Linux 自绘标题栏和浏览器标签页使用。Home 的新建会话按钮使用内联 SVG 加号。

Windows 启动器和原生程序使用多尺寸 ICO。页面按当前缩放重新生成 PNG，WebView2 宿主通过 WM_SETICON 更新标题栏小图标。Linux 启动入口使用 256 像素 PNG。

普通构建使用仓库内的图标文件。修改绘制规则或[图标生成脚本](../scripts/icons.cjs)后，运行 `npm install --no-save --package-lock=false sharp@0.35.5` 和 `node scripts/icons.cjs`，将生成的 SVG 和 PNG 与源码一同提交。脚本逐像素检查每种尺寸的青色和橙色侧面互为镜像，并检查三条红色竖棱等宽。

## 功能图标

[功能图标](../src/icons.ts)由项目自行绘制。工具栏、文件选择、比较控制和会话列表共用 26 个内联 SVG。每个图标使用 16 × 16 的坐标系，由浏览器按显示比例绘制，无需加载外部文件。放大与缩小共用镜片，水平与垂直翻转共用镜像图形。按钮提供名称和提示，图标不参与键盘聚焦和鼠标命中。

## 第三方资源

- [Cascadia Mono](../assets/fonts/CascadiaMono.woff2) 来自 [Microsoft Cascadia Code v2407.24](https://github.com/microsoft/cascadia-code/releases/tag/v2407.24) 的 `woff2/CascadiaMono.woff2`，使用 [SIL Open Font License 1.1](../assets/fonts/OFL.txt)。字体以 data URL 内嵌。
- 独立 HTML 与两种桌面版均内嵌[项目许可证](../LICENSE)。通过 Help → Licenses 可离线阅读 GPL-3.0-only 全文，并核对字体、图片库、Emscripten 和 musl 的声明。桌面包还包含原生宿主依赖的许可文件。升级依赖时同步更新版本、校验值和随包声明。
