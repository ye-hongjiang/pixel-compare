"""Prepare versioned downloads and publish a verified GitHub release."""
import argparse
import json
import subprocess

from bundle import ROOT, MAX_DOWNLOAD, artifact_names
from desktop import digest

REPO = 'ye-hongjiang/pixel-compare'
SUMS = 'SHA256SUMS'
START = '<!-- downloads:start -->'
END = '<!-- downloads:end -->'


def downloads(text, version):
    if text.count(START) != 1 or text.count(END) != 1 or text.index(START) > text.index(END):
        raise ValueError('Expected one README downloads block')
    files = artifact_names(version)
    base = f'https://github.com/{REPO}/releases'
    url = f'{base}/download/v{version}'

    def link(label, key):
        return f'[{label}]({url}/{files[key]})'

    def linux(cpu, arch):
        return link('下载 DEB', 'deb-' + arch) + ' · ' + link('下载 ZIP', 'linux-' + cpu)

    block = f"""## 下载最新版 · v{version}

| 平台 | 直接下载 | 使用方式 |
| --- | --- | --- |
| Windows x64 | {link('下载 EXE', 'win32-x64')} | 双击运行，无需安装 |
| Linux x64 | {linux('x64', 'amd64')} | Ubuntu 推荐安装 DEB，也可解压 ZIP 运行 |
| Linux ARM64 | {linux('arm64', 'arm64')} | Ubuntu 推荐安装 DEB，也可解压 ZIP 运行 |
| 网页版 | {link('下载单文件 HTML', 'web')} | 用浏览器离线打开，或部署到静态网站 |

[查看发布说明]({base}/tag/v{version}) · [下载 SHA-256 校验清单]({url}/{SUMS})"""
    return text.split(START)[0] + START + '\n' + block + '\n' + END + text.split(END)[1]


def prepare(root, action):
    version = json.loads((root / 'desktop/package.json').read_bytes())['version']
    dist = root / 'dist'
    hashes = {}
    for name in artifact_names(version).values():
        path = dist / name
        if not path.is_file() or not path.stat().st_size:
            raise ValueError(f'Missing or empty file: {name}')
        if path.suffix != '.html' and path.stat().st_size >= MAX_DOWNLOAD:
            raise ValueError(f'{name} must be smaller than 30 MB')
        hashes[name] = digest(path)
    manifest = dist / SUMS
    content = ''.join(f'{value}  {name}\n' for name, value in hashes.items()).encode()
    if action != 'checksums':
        readme = root / 'README.md'
        original = readme.read_text(encoding='utf8')
        updated = downloads(original, version)
        if action == 'prepare':
            if updated != original:
                readme.write_text(updated, encoding='utf8', newline='\n')
        elif updated != original:
            raise ValueError('README downloads are stale')
    if action in ('prepare', 'checksums'):
        manifest.write_bytes(content)
    if manifest.read_bytes() != content:
        raise ValueError('SHA256SUMS does not match the six release files')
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
                  '-F', 'draft=true', '-F', 'generate_release_notes=true')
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
