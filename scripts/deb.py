"""Build Ubuntu packages for lightweight and standalone Linux hosts."""
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory


# Ubuntu 20.04 has glibc 2.31. Check the actual ELF requirements even when
# cross-packaging ARM64 on a newer amd64 host.
GLIBC_CEILING = (2, 31)
APP_DIR = Path('opt/pixel-compare')
DESKTOP_LIBS = [
    'libgtk-3-0t64 | libgtk-3-0', 'libglib2.0-0t64 | libglib2.0-0',
    'libwebkit2gtk-4.1-0 | libwebkit2gtk-4.0-37 (>= 2.38)',
    'libcairo2', 'libstdc++6 (>= 9)', 'libgcc-s1',
]

def glibc_floor(app):
    versions = set()
    for path in app.rglob('*'):
        if not path.is_file():
            continue
        with path.open('rb') as file:
            if file.read(4) != b'\x7fELF':
                continue
        info = subprocess.check_output(['readelf', '-WV', path], text=True,
                                       env={**os.environ, 'LC_ALL': 'C'})
        for value in re.findall(r'Name: GLIBC_([0-9.]+)\b', info):
            version = tuple(map(int, value.split('.')))
            if version > GLIBC_CEILING:
                raise ValueError(f'{path.name} requires GLIBC_{value}, above the Ubuntu 20.04 baseline')
            versions.add(version)
    if not versions:
        raise ValueError('No glibc requirements found in Linux bundle')
    return '.'.join(map(str, max(versions)))


def package(inputs, files, target, output):
    arch = {'linux-x64': 'amd64', 'linux-arm64': 'arm64'}[target]
    with TemporaryDirectory(prefix='pixelcompare-deb-') as stage:
        base = Path(stage)
        app = base / APP_DIR
        app.mkdir(parents=True)
        executable_mode = 0o755
        inputs.verify_files(files, target, executable_mode)
        for name, data in files.items():
            dest = app / name
            dest.write_bytes(data)
            dest.chmod(executable_mode if name == 'pixel-compare' else 0o644)
        deb = output / inputs.names['deb-' + arch]
        build_package(base, inputs.version, arch, deb, DESKTOP_LIBS)
        return deb


def build_package(base, version, arch, package_file, libs):
    app = base / APP_DIR
    depends = [f'libc6 (>= {glibc_floor(app)})', *libs]
    (base / 'DEBIAN').mkdir()
    # Both variants replace the separate package shipped by older releases.
    (base / 'DEBIAN/control').write_text(f"""Package: pixel-compare
Version: {version}
Architecture: {arch}
Conflicts: pixel-compare-standalone
Replaces: pixel-compare-standalone
Section: graphics
Priority: optional
Maintainer: Pixel Compare <pixel-compare@localhost>
Depends: {', '.join(depends)}
Description: Compare two local images and inspect individual RGBA differences
""")
    (base / 'usr/share/applications').mkdir(parents=True)
    (base / 'usr/share/applications/pixel-compare.desktop').write_text(f"""[Desktop Entry]
Type=Application
Name=Pixel Compare
Exec=/{APP_DIR.as_posix()}/pixel-compare
Icon=/{APP_DIR.as_posix()}/pixel-compare.png
Terminal=false
Categories=Graphics;Viewer;
""")
    subprocess.run(['dpkg-deb', '--root-owner-group', '-Zxz', '-z2', '--build', base, package_file], check=True)
    subprocess.run(['dpkg-deb', '--info', package_file], check=True)
