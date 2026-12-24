"""Build Ubuntu packages from the validated portable Linux bundles."""
from contextlib import ExitStack
import os
from pathlib import Path
import re
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile
from bundle import DIST, MAX_DOWNLOAD, BundleInputs

# Ubuntu 20.04 has glibc 2.31. Check the actual ELF requirements even when
# cross-packaging ARM64 on a newer amd64 host.
GLIBC_CEILING = (2, 31)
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


def package(inputs, src, target, arch, output):
    with TemporaryDirectory(prefix='pixelcompare-deb-') as stage:
        base = Path(stage)
        app = base / 'opt/pixel-compare'
        for item in src.infolist():
            rel = Path(item.filename).relative_to('PixelCompare')
            if '..' in rel.parts:
                raise ValueError(item.filename)
            dest = app / rel
            if item.is_dir():
                dest.mkdir(exist_ok=True, parents=True)
                continue
            dest.parent.mkdir(exist_ok=True, parents=True)
            dest.write_bytes(src.read(item))
            dest.chmod(0o755 if item.external_attr >> 16 & 0o111 else 0o644)
        build_package(base, inputs.version, arch, output / inputs.names['deb-' + arch], DESKTOP_LIBS)


def build_package(base, version, arch, package_file, libs, name='pixel-compare'):
    app = base / 'opt' / name
    label = 'Pixel Compare Standalone' if name.endswith('-standalone') else 'Pixel Compare'
    depends = [f'libc6 (>= {glibc_floor(app)})', *libs]
    (base / 'DEBIAN').mkdir()
    (base / 'DEBIAN/control').write_text(f"""Package: {name}
Version: {version}
Architecture: {arch}
Section: graphics
Priority: optional
Maintainer: Pixel Compare <pixel-compare@localhost>
Depends: {', '.join(depends)}
Description: Compare two local images and inspect individual RGBA differences
""")
    (base / 'usr/share/applications').mkdir(parents=True)
    (base / f'usr/share/applications/{name}.desktop').write_text(f"""[Desktop Entry]
Type=Application
Name={label}
Exec=/opt/{name}/pixel-compare
Icon=/opt/{name}/pixel-compare.png
Terminal=false
Categories=Graphics;Viewer;
""")
    subprocess.run(['dpkg-deb', '--root-owner-group', '-Zxz', '-z2', '--build', base, package_file], check=True)
    subprocess.run(['dpkg-deb', '--info', package_file], check=True)


def build_debs():
    inputs = BundleInputs()
    with ExitStack() as stack:
        bundles = []
        for target, arch in [('x64', 'amd64'), ('arm64', 'arm64')]:
            src = stack.enter_context(ZipFile(DIST / inputs.names['linux-' + target]))
            inputs.verify(src, 'linux-' + target)
            bundles.append((src, target, arch))
        # Don't publish one architecture if the other failed validation or packaging.
        output = Path(stack.enter_context(TemporaryDirectory(dir=DIST)))
        for src, target, arch in bundles:
            package(inputs, src, target, arch, output)
        for deb in output.glob('*.deb'):
            if deb.stat().st_size >= MAX_DOWNLOAD: raise ValueError('DEB exceeds download limit')
            deb.replace(DIST / deb.name)


if __name__ == '__main__':
    build_debs()
