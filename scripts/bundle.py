"""The inputs and checks shared by the portable and Debian packages."""
import json
from pathlib import Path
import re
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
PREFIX = "PixelCompare/"
APP = PREFIX
MAX_DOWNLOAD = 30_000_000
PLATFORMS = {'win32-x64': 'Windows x64', 'linux-x64': 'Linux x64', 'linux-arm64': 'Linux arm64'}


def artifact_names(version):
    if not re.fullmatch(r'(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)', version):
        raise ValueError('Expected a numeric major.minor.patch version')
    base = f'PixelCompare-{version}'
    return {
        'standalone-win32-x64': f'{base}-windows-x64-standalone.exe',
        'standalone-amd64': f'pixel-compare-standalone_{version}_amd64.deb',
        'standalone-arm64': f'pixel-compare-standalone_{version}_arm64.deb',
        'web': f'{base}.html',
        'win32-x64': f'{base}-windows-x64.exe',
        'deb-amd64': f'pixel-compare_{version}_amd64.deb',
        'deb-arm64': f'pixel-compare_{version}_arm64.deb',
    }


class BundleInputs:
    """Capture one build's files once, including the exact version used for packaging."""
    def __init__(self, root=ROOT):
        self.package = (root / 'desktop/package.json').read_bytes()
        self.version = json.loads(self.package)['version']
        self.names = artifact_names(self.version)
        page = (root / 'dist' / self.names['web']).read_bytes()
        bridge = (root / 'desktop/bridge.js').read_bytes()
        start = page.rindex(b'<script>') + len(b'<script>')
        end = page.rindex(b'</script>')
        self.standalone_page = page
        self.native_page = (page[:start] + bridge + b'\nrunDesktop(()=>{\n'
                            + page[start:end] + b'\n})\n' + page[end:])
        self.icons = [(root / 'src/brand' / f'mark-{size}.png').read_bytes()
                      for size in (16, 20, 24, 32, 40, 48, 64, 128, 256)]

    def desktop_page(self, target, *, standalone=False):
        # Cross builds must describe the packaged executable, not the build host.
        page = self.standalone_page if standalone else self.native_page
        platform = f'<meta name="pixel-compare-platform" content="{PLATFORMS[target]}">'.encode()
        policy = (b'<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; '
                  b'script-src \'unsafe-inline\' \'unsafe-eval\' blob:; worker-src blob:; '
                  b'style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; '
                  b'base-uri \'none\'; form-action \'none\'">')
        return page.replace(b'<title>', policy + platform + b'<title>', 1)

    def native_files(self, target):
        return {'package.json': self.package, 'PixelCompare.html': self.desktop_page(target)}

    def verify(self, archive: ZipFile, target: str):
        names = archive.namelist()
        if len(names) != len(set(names)):
            raise ValueError('Duplicate archive entries')
        if any(not name.startswith(PREFIX) for name in names):
            raise ValueError('Unexpected native package contents')
        files = {name[len(PREFIX):]: archive.read(name) for name in names}
        exe = PREFIX + ('PixelCompare.exe' if target == 'win32-x64' else 'pixel-compare')
        mode = archive.getinfo(exe).external_attr >> 16 if exe in names else 0
        self.verify_files(files, target, mode)

    def verify_files(self, files, target, mode):
        inputs = self.native_files(target)
        expected_files = set(inputs) | {'pixel-compare.png','json-license.txt'}
        if target=='win32-x64':
            expected_files.update({'PixelCompare.exe','app.ico','WebView2Loader.dll','WebView2-LICENSE.txt'})
        else:
            expected_files.add('pixel-compare')
        if set(files) != expected_files:
            raise ValueError('Unexpected native package contents')
        for name, expected in inputs.items():
            if files[name] != expected:
                raise ValueError(f'Stale {name} in {target}. Rebuild the desktop bundle.')

        windows = target == 'win32-x64'
        if files['pixel-compare.png'] != self.icons[-1]:
            raise ValueError('Application icon mismatch')
        executable = 'PixelCompare.exe' if windows else 'pixel-compare'
        check_cpu(files[executable][:4096], target, mode)


def check_cpu(header, target, mode):
    windows = target == 'win32-x64'
    if windows:
        offset = int.from_bytes(header[60:64], 'little')
        if header[:2] != b'MZ' or header[offset:offset+4] != b'PE\0\0':
            raise ValueError('Invalid Windows executable')
        machine = int.from_bytes(header[offset+4:offset+6], 'little')
        expected_cpu = 0x8664
    else:
        if not (mode & 0o111):
            raise ValueError('Linux executable lost its execute bit')
        if header[:6] != b'\x7fELF\x02\x01':
            raise ValueError('Invalid Linux executable')
        machine = int.from_bytes(header[18:20], 'little')
        expected_cpu = {'linux-x64': 62, 'linux-arm64': 183}[target]
    if machine != expected_cpu:
        raise ValueError(f'Unexpected CPU type for {target}')
