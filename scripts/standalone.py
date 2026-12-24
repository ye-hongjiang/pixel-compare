"""Build offline desktop packages from verified Electron archives and shared HTML."""
import argparse
import json
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory
from urllib.request import urlopen
from zipfile import ZipFile

from bundle import BundleInputs, DIST, ROOT, check_cpu
from desktop import CACHE, compile_exe, digest
from deb import build_package

ELECTRON_VERSION = "45.8.2"
# Release SHASUMS256.txt, also checked against the electron npm checksums.json.
DIGESTS = {
    "win32-x64": "995589212d0daceb6e37e828dcc565765c343aba9bf2b7acbc4f912c8b1be3b3",
    "linux-x64": "fac4e412c83c71d4fe78c098aba46486db84e76e7511bce28dfe914ee2c737a3",
    "linux-arm64": "95495383472fad0dd0ad369db46ec53b59ec74b47ce44efc3f67011b8b31eecc",
}
# Prefer t64 packages where available. On Noble the unversioned libasound2
# virtual package can resolve to the incomplete OSS compatibility shim.
DESKTOP_LIBS = [
    'libgtk-3-0t64 | libgtk-3-0', 'libglib2.0-0t64 | libglib2.0-0',
    'libatk1.0-0t64 | libatk1.0-0', 'libatk-bridge2.0-0t64 | libatk-bridge2.0-0',
    'libatspi2.0-0t64 | libatspi2.0-0', 'libasound2t64 | libasound2 (>= 1.2.2)',
    'libcups2t64 | libcups2', 'libnss3', 'libnspr4', 'libdbus-1-3',
    'libcairo2', 'libpango-1.0-0', 'libx11-6', 'libxcomposite1', 'libxdamage1',
    'libxext6', 'libxfixes3', 'libxrandr2', 'libgbm1', 'libexpat1', 'libxcb1',
    'libxkbcommon0', 'libudev1', 'libgcc-s1',
]


def runtime(target):
    name = f"electron-v{ELECTRON_VERSION}-{target}.zip"
    archive = CACHE / name
    if not archive.exists():
        CACHE.mkdir(exist_ok=True, parents=True)
        temp = archive.with_suffix(".part")
        url = f"https://github.com/electron/electron/releases/download/v{ELECTRON_VERSION}/{name}"
        with urlopen(url, timeout=120) as res, temp.open("wb") as out:
            shutil.copyfileobj(res, out)
        if digest(temp) != DIGESTS[target]:
            raise ValueError(f"Checksum mismatch: {temp}")
        temp.replace(archive)
    if digest(archive) != DIGESTS[target]:
        raise ValueError(f"Checksum mismatch: {archive}")
    return archive


def stage_runtime(target, app, inputs):
    win = target == 'win32-x64'
    exe = 'electron.exe' if win else 'electron'
    with ZipFile(runtime(target)) as src:
        if src.read('version').decode().strip() != ELECTRON_VERSION:
            raise ValueError('Unexpected Electron version')
        for name in ('LICENSE', 'LICENSES.chromium.html'):
            if not src.getinfo(name).file_size:
                raise ValueError('Missing runtime license')
        with src.open(exe) as binary:
            check_cpu(binary.read(4096), target, src.getinfo(exe).external_attr >> 16)
        for item in src.infolist():
            if item.filename == 'resources/default_app.asar':
                continue
            path = Path(src.extract(item, app))
            path.chmod(0o755 if item.is_dir() or item.external_attr >> 16 & 0o111 else 0o644)
        (app / exe).rename(app / ('PixelCompare.exe' if win else 'pixel-compare'))
        if not win:
            # The DEB installs this exact, pinned helper as root for systems restricting user namespaces.
            helper = app / 'chrome-sandbox'
            if helper.read_bytes() != src.read('chrome-sandbox'):
                raise ValueError('Sandbox helper mismatch')
            helper.chmod(0o4755)
    dest = app / 'resources/app'
    dest.mkdir(parents=True)
    package = json.loads(inputs.package)
    package['main'] = 'main.cjs'
    (dest / 'package.json').write_text(json.dumps(package), encoding='utf8')
    for name in ('main.cjs', 'preload.cjs'):
        shutil.copyfile(ROOT / 'desktop' / name, dest / name)
    (dest / 'PixelCompare.html').write_bytes(inputs.desktop_page(target, standalone=True))
    (dest / 'pixel-compare.png').write_bytes(inputs.icons[-1])
    if not win:
        (app / 'pixel-compare.png').write_bytes(inputs.icons[-1])


def build(target, inputs):
    CACHE.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=CACHE) as tmp:
        stage = Path(tmp)
        if target == 'win32-x64':
            stage_runtime(target, stage / 'PixelCompare', inputs)
            output = DIST / inputs.names['standalone-win32-x64']
            compile_exe(stage, inputs, output, standalone=True)
        else:
            arch = {'linux-x64': 'amd64', 'linux-arm64': 'arm64'}[target]
            name = 'pixel-compare-standalone'
            stage_runtime(target, stage / 'opt' / name, inputs)
            output = DIST / inputs.names['standalone-' + arch]
            with TemporaryDirectory(dir=DIST) as temporary:
                deb = Path(temporary) / output.name
                build_package(stage, inputs.version, arch, deb, DESKTOP_LIBS, name)
                deb.replace(output)
    print(digest(output), output.name, flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('targets', nargs='*', help=', '.join(DIGESTS))
    inputs = BundleInputs()
    for target in parser.parse_args().targets or DIGESTS:
        if target not in DIGESTS:
            parser.error(f'Invalid target {target}')
        build(target, inputs)
