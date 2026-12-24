"""Build native WebView packages from the standalone HTML. Python 3.8+."""
import argparse
import hashlib
import os
from pathlib import Path
import struct
import subprocess
from tempfile import TemporaryDirectory
from urllib.request import urlopen
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import shutil

from deb import package
from bundle import DIST, MAX_DOWNLOAD, PREFIX, ROOT, BundleInputs

CACHE = ROOT / ".build" / "desktop"
TARGETS = ('win32-x64', 'linux-x64', 'linux-arm64')
SDK = '1.0.4402.50'
SDK_SHA256 = 'ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b'

def digest(file):
    h = hashlib.sha256()
    with file.open("rb") as src:
        for block in iter(lambda: src.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def windows_icon(icons):
    payload = bytearray()
    header = bytearray(struct.pack('<HHH', 0, 1, len(icons)))
    for png in icons:
        w, h = struct.unpack_from('>II', png, 16)
        if not 1 <= w == h <= 256:
            raise ValueError('ICO requires square images up to 256 pixels')
        # ICO encodes a 256-pixel dimension as zero in the one-byte directory field.
        if w == 256:
            w = h = 0
        offset = 6 + 16 * len(icons) + len(payload)
        header.extend(struct.pack('<BBBBHHII', w, h, 0, 0, 1, 32, len(png), offset))
        payload.extend(png)
    return header + payload


def portable(archive, inputs):
    output = DIST / inputs.names['win32-x64']
    with TemporaryDirectory(dir=CACHE) as tmp:
        stage = Path(tmp)
        with ZipFile(archive) as package:
            package.extractall(stage)
        compile_exe(stage, inputs, output)
    print(digest(output), output.name, flush=True)


def compile_exe(stage, inputs, output, standalone=False):
    compiler = shutil.which('makensis')
    if not compiler:
        raise RuntimeError('Windows packaging requires NSIS 3 with makensis on PATH')
    (stage / 'app.ico').write_bytes(windows_icon(inputs.icons))
    shutil.copyfile(ROOT / 'scripts/portable.nsi', stage / 'portable.nsi')
    flag = '/' if os.name == 'nt' else '-'
    subprocess.run([compiler, flag+'V2', flag+'DAPP_VERSION='+inputs.version,
                    flag+'DOUTPUT_NAME='+output.name, 'portable.nsi'], cwd=stage, check=True)
    if not standalone:
        check_size(stage / output.name)
    (stage / output.name).replace(output)


def check_size(file):
    if file.stat().st_size >= MAX_DOWNLOAD:
        raise ValueError(f'{file.name} must be smaller than 30 MB')


def windows(stage, inputs):
    archive = ROOT / '.build/sources/webview2.zip'
    if not archive.exists():
        archive.parent.mkdir(exist_ok=True, parents=True)
        url = f'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/{SDK}/microsoft.web.webview2.{SDK}.nupkg'
        with urlopen(url, timeout=90) as response:
            data = response.read()
        if hashlib.sha256(data).hexdigest() != SDK_SHA256:
            raise ValueError('Unexpected WebView2 SDK download')
        archive.write_bytes(data)
    if digest(archive) != SDK_SHA256:
        raise ValueError('Unexpected WebView2 SDK checksum')
    with ZipFile(archive) as sdk:
        (stage / 'WebView2.h').write_bytes(sdk.read('build/native/include/WebView2.h'))
        (stage / 'WebView2Loader.dll').write_bytes(sdk.read('build/native/x64/WebView2Loader.dll'))
        (stage / 'WebView2-LICENSE.txt').write_bytes(sdk.read('LICENSE.txt'))
    (stage / 'EventToken.h').write_text('#include <eventtoken.h>\n')
    (stage / 'app.ico').write_bytes(windows_icon(inputs.icons))
    (stage / 'app.rc').write_text('1 ICON "app.ico"\n')
    subprocess.run(['x86_64-w64-mingw32-windres','app.rc','-O','coff','-o','app.o'],cwd=stage,check=True)
    subprocess.run(['x86_64-w64-mingw32-g++','-std=c++17','-Os','-s','-static','-municode',
                    '-mwindows','-I.',ROOT/'desktop/windows.cpp','app.o','WebView2Loader.dll',
                    '-lshlwapi','-lole32','-luuid','-lcrypt32','-o','PixelCompare.exe'],cwd=stage,check=True)
    return ['app.ico','WebView2Loader.dll','WebView2-LICENSE.txt']


def linux(stage, target):
    import shlex
    cross = target == 'linux-arm64' and os.uname().machine != 'aarch64'
    compiler = 'aarch64-linux-gnu-g++' if cross else 'g++'
    flags = shlex.split(subprocess.check_output(['pkg-config','--cflags','webkit2gtk-4.0'],text=True))
    libs = ['-ldl']
    if cross:
        # Both targets use the little-endian LP64 GTK ABI. Link only ARM64 shared objects.
        libs += ['-L'+str(ROOT/'.build/arm/usr/lib/aarch64-linux-gnu'),'-Wl,--allow-shlib-undefined']
    libs += ['-l:lib'+name+'.so.0' for name in ('gtk-3','gdk-3','gio-2.0','gobject-2.0','glib-2.0')]
    libs.append('-l:libcairo.so.2')
    subprocess.run([compiler,'-std=c++17','-Os','-s','-I.',*flags,ROOT/'desktop/linux.cpp',
                    *libs,'-o','pixel-compare'],cwd=stage,check=True)
    return []


def build(target, inputs, output):
    CACHE.mkdir(exist_ok=True, parents=True)
    win = target == 'win32-x64'
    exe = 'PixelCompare.exe' if win else 'pixel-compare'
    with TemporaryDirectory(dir=CACHE) as tmp:
        stage = Path(tmp)
        shutil.copytree('/usr/include/nlohmann', stage/'nlohmann')
        files = inputs.native_files(target)
        files['json-license.txt'] = Path('/usr/share/doc/nlohmann-json3-dev/copyright').read_bytes()
        files['pixel-compare.png'] = inputs.icons[-1]
        extra = windows(stage,inputs) if win else linux(stage,target)
        for name in [exe,*extra]:
            files[name] = (stage/name).read_bytes()
        if not win:
            deb = package(inputs, files, target, output)
            check_size(deb)
            print(digest(deb), deb.name, flush=True)
            return
        filename = CACHE/'PixelCompare-windows-x64.zip'
        temp = stage/'bundle.zip'
        with ZipFile(temp,'w') as out:
            for name,data in files.items():
                item = ZipInfo(PREFIX+name)
                item.create_system = 3
                item.external_attr = (0o100755 if name==exe else 0o100644) << 16
                out.writestr(item,data,compress_type=ZIP_DEFLATED,compresslevel=9)
        with ZipFile(temp) as app:
            inputs.verify(app,target)
            if app.testzip() is not None:
                raise ValueError('Invalid archive')
        check_size(temp)
        temp.replace(filename)
    portable(filename,inputs)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('targets',nargs='*',help='Targets: '+', '.join(TARGETS))
    targets = parser.parse_args().targets or TARGETS
    inputs = BundleInputs()
    for target in targets:
        if target not in TARGETS:
            parser.error(f'Invalid target {target}')
    # Publish Linux packages only after all requested architectures passed validation.
    with TemporaryDirectory(dir=DIST) as tmp:
        output = Path(tmp)
        for target in targets:
            build(target, inputs, output)
        for deb in output.glob('*.deb'):
            deb.replace(DIST / deb.name)
