"""Prepare versioned downloads and publish a verified GitHub release."""
import argparse
import json
import subprocess

from bundle import ROOT, MAX_DOWNLOAD, artifact_names
from desktop import digest
from standalone import ELECTRON_VERSION

REPO = 'ye-hongjiang/pixel-compare'
SUMS = 'SHA256SUMS'
START = '<!-- downloads:start -->'
END = '<!-- downloads:end -->'


def guide(version, root):
    files = artifact_names(version)
    base = f'https://github.com/{REPO}/releases'
    url = f'{base}/download/v{version}'

    def link(label, key):
        size = (root / 'dist' / files[key]).stat().st_size / 1_000_000
        return f'[{label} · {size:.2f} MB]({url}/{files[key]})'

    def linux(cpu, arch):
        return link('下载 DEB', 'deb-' + arch) + ' · ' + link('下载 ZIP', 'linux-' + cpu)

    return f"""## 选择下载版本 · v{version}

**不想另装浏览器组件，选 Standalone。** 两版使用同一个图片比较引擎，在同一系统账户下共用最近会话。请先退出正在运行的版本再切换。

### 为什么 Standalone 包大这么多？

大部分空间用来存放 **[Electron {ELECTRON_VERSION}](https://github.com/electron/electron/releases/tag/v{ELECTRON_VERSION}) 桌面运行时**。下载一次即可离线使用，无需另外安装浏览器内核。包内包括以下组件。

- **Chromium 和 V8** 负责绘制界面、执行 JavaScript 和运行 WebAssembly 图片比较引擎。
- **Node.js** 在桌面主进程中读取已授权的本地文件、监测图片更新和保存会话。
- **图形库、语言资源和许可文件** 随运行时一起分发，包含软件渲染组件和多语言数据。

**轻量版** 复用 Windows 的 WebView2 或 Linux 的 WebKitGTK，省去了内置运行时的体积。两版都包含相同的图片解码器和比较算法。下表为下载大小，不含轻量版可能需要补装的系统组件。

| 平台 | Standalone · 自带运行时 | 轻量版 · 使用系统运行时 |
| --- | --- | --- |
| Windows x64 | {link('独立 EXE', 'standalone-win32-x64')} | {link('轻量 EXE', 'win32-x64')} |
| Linux x64 (amd64) | {link('独立 DEB', 'standalone-amd64')} | {linux('x64', 'amd64')} |
| Linux ARM64 | {link('独立 DEB', 'standalone-arm64')} | {linux('arm64', 'arm64')} |

{link('下载单文件 HTML', 'web')}，用已有浏览器离线打开或静态托管。所有下载文件均可用 [SHA-256 清单]({url}/{SUMS}) 核对。

### Standalone 离线运行

文件名含 `standalone`。已打包 Electron 和 Chromium，无需另装 WebView2 或 WebKitGTK。更新内置浏览器需要下载新版应用。

- **Windows x64**　双击独立 EXE。启动时会将运行时展开到临时目录，正常退出后自动清理。
- **Ubuntu 桌面**　在下载目录执行下列命令，随后从应用菜单打开 **Pixel Compare Standalone**。命令按系统架构选择已下载的文件，不联网。需要标准桌面已有的 GTK 3、NSS、音频和图形基础库，精简系统或服务器可能缺少这些库。

```bash
sudo dpkg -i ./pixel-compare-standalone_{version}_$(dpkg --print-architecture).deb
```

### 轻量版依赖与安装

文件名不含 `standalone`。系统负责运行时更新，首次补装组件可能需要联网。安装完成后可离线使用。

**Windows x64 需要 WebView2 Runtime**。已安装时直接双击轻量 EXE。如果缺少组件，请打开[微软 WebView2 下载页](https://developer.microsoft.com/microsoft-edge/webview2/)，在 **Evergreen Standalone Installer** 下选择 **x64**，下载并运行安装程序，再打开轻量 EXE。

**Ubuntu 需要 GTK 3 和 WebKitGTK**。推荐下载轻量 DEB，在下载目录运行以下命令，APT 会自动安装缺失的依赖。

```bash
sudo apt update
sudo apt install ./pixel-compare_{version}_$(dpkg --print-architecture).deb
```

使用轻量 ZIP 时，先运行 `sudo apt update`，再按系统版本执行下表中的一条命令。完整解压后运行 `PixelCompare/pixel-compare`。

| Ubuntu 版本 | 安装 WebKitGTK |
| --- | --- |
| 22.04、24.04、26.04 LTS | `sudo apt install libwebkit2gtk-4.1-0` |
| 20.04 LTS | `sudo apt install libwebkit2gtk-4.0-37`，需要 2.38 或更高版本 |"""


def downloads(text, version, root):
    if text.count(START) != 1 or text.count(END) != 1 or text.index(START) > text.index(END):
        raise ValueError('Expected one README downloads block')
    block = guide(version, root) + f'\n\n[查看发布说明](https://github.com/{REPO}/releases/tag/v{version})'
    return text.split(START)[0] + START + '\n' + block + '\n' + END + text.split(END)[1]


def prepare(root, action):
    version = json.loads((root / 'desktop/package.json').read_bytes())['version']
    dist = root / 'dist'
    hashes = {}
    for key, name in artifact_names(version).items():
        path = dist / name
        if not path.is_file() or not path.stat().st_size:
            raise ValueError(f'Missing or empty file: {name}')
        if not key.startswith('standalone-') and key != 'web' and path.stat().st_size >= MAX_DOWNLOAD:
            raise ValueError(f'{name} must be smaller than 30 MB')
        hashes[name] = digest(path)
    manifest = dist / SUMS
    content = ''.join(f'{value}  {name}\n' for name, value in hashes.items()).encode()
    if action != 'checksums':
        readme = root / 'README.md'
        original = readme.read_text(encoding='utf8')
        updated = downloads(original, version, root)
        if action == 'prepare':
            if updated != original:
                readme.write_text(updated, encoding='utf8', newline='\n')
        elif updated != original:
            raise ValueError('README downloads are stale')
    if action in ('prepare', 'checksums'):
        manifest.write_bytes(content)
    if manifest.read_bytes() != content:
        raise ValueError('SHA256SUMS does not match the release files')
    hashes[SUMS] = digest(manifest)
    return version, hashes


def verify_assets(release, tag, hashes):
    assets = release['assets']
    actual = {a['name']: a.get('digest') for a in assets if a['state'] == 'uploaded'}
    if (release['tag_name'] != tag or len(assets) != len(hashes)
            or actual != {name: 'sha256:' + value for name, value in hashes.items()}):
        raise ValueError('Remote release files or checksums do not match')


def publish(version, hashes):
    def run(*args):
        return subprocess.check_output(args, cwd=ROOT, encoding='utf8').strip()

    def api(path, *args):
        return json.loads(run('gh', 'api', '--hostname', 'github.com', f'repos/{REPO}/{path}', *args))

    tag = 'v' + version
    head = run('git', 'rev-parse', 'HEAD')
    if run('git', 'status', '--porcelain') or api('branches/main')['commit']['sha'] != head:
        raise ValueError('Publish from a clean checkout matching GitHub main')
    # Do not reuse a tag or overwrite an existing release. Failed uploads stay drafts.
    refs = api('git/matching-refs/tags/' + tag)
    if any(ref['ref'] == 'refs/tags/' + tag for ref in refs):
        raise ValueError(f'Tag {tag} already exists')
    repo = 'github.com/' + REPO
    created = api('releases', '--method', 'POST', '-f', 'tag_name=' + tag,
                  '-f', 'target_commitish=' + head, '-f', 'name=Pixel Compare ' + version,
                  '-F', 'draft=true', '-f', 'body=' + guide(version, ROOT))
    path = 'releases/' + str(created['id'])
    run('gh', 'release', 'upload', tag, '--repo', repo, *[str(ROOT / 'dist' / name) for name in hashes])
    draft = api(path)
    if not draft['draft'] or draft['target_commitish'] != head:
        raise ValueError('Unexpected release target')
    verify_assets(draft, tag, hashes)
    result = api(path, '--method', 'PATCH', '-F', 'draft=false', '-f', 'make_latest=true')
    verify_assets(result, tag, hashes)
    print(result['html_url'])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['checksums', 'prepare', 'check', 'publish'])
    action = parser.parse_args().action
    version, hashes = prepare(ROOT, action)
    print(f'Pixel Compare {version} - {len(hashes) - 1} files + {SUMS}')
    if action == 'publish':
        publish(version, hashes)
