"""Exercise packaging checks with small archives, without compiling either host."""
from io import BytesIO
from pathlib import Path
import struct
import sys
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile, ZipInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from bundle import APP, PREFIX, BundleInputs
from desktop import windows_icon
from deb import DESKTOP_LIBS, build_package, package
from standalone import DESKTOP_LIBS as ELECTRON_LIBS


class BundleTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.inputs = BundleInputs()

    def verify(self, changes=None, target='linux-x64'):
        elf = bytearray(64)
        elf[:6] = b'\x7fELF\x02\x01'
        elf[18:20] = (62).to_bytes(2, 'little')
        files = {APP + name: data for name, data in self.inputs.native_files(target).items()}
        files[PREFIX + 'json-license.txt'] = b'license'
        files[PREFIX + 'pixel-compare.png'] = self.inputs.icons[-1]
        files.update(changes or {})
        buffer = BytesIO()
        with ZipFile(buffer, 'w') as archive:
            exe = ZipInfo(PREFIX + 'pixel-compare')
            exe.external_attr = 0o100755 << 16
            archive.writestr(exe, elf)
            for name, data in files.items():
                archive.writestr(name, data)
        with ZipFile(buffer) as archive:
            self.inputs.verify(archive, target)

    def test_matching_inputs(self):
        self.verify()

    def test_about_platform(self):
        for target, label in [('win32-x64', 'Windows x64'), ('linux-x64', 'Linux x64'), ('linux-arm64', 'Linux arm64')]:
            for standalone in (False, True):
                with self.subTest(target=target, standalone=standalone):
                    page = self.inputs.desktop_page(target, standalone=standalone)
                    self.assertIn(f'<meta name="pixel-compare-platform" content="{label}">'.encode(), page)
                    self.assertIn(b'Content-Security-Policy', page)
                    self.assertEqual(b'runDesktop(()=>{' in page, not standalone)
        with self.assertRaisesRegex(ValueError, 'Stale PixelCompare.html'):
            self.verify({APP + 'PixelCompare.html': self.inputs.desktop_page('linux-arm64')})

    def test_linux_targets_emit_only_the_requested_deb(self):
        for cpu, arch, machine in [('x64', 'amd64', 62), ('arm64', 'arm64', 183)]:
            with self.subTest(cpu=cpu), tempfile.TemporaryDirectory() as tmp:
                header = bytearray(64)
                header[:6] = b'\x7fELF\x02\x01'
                header[18:20] = machine.to_bytes(2, 'little')
                files = self.inputs.native_files('linux-' + cpu)
                files['pixel-compare'] = header
                files['pixel-compare.png'] = self.inputs.icons[-1]
                files['json-license.txt'] = b'license'

                def pack(base, version, architecture, path, libs):
                    self.assertEqual(architecture, arch)
                    app = base / 'opt/pixel-compare'
                    self.assertEqual({p.name: p.read_bytes() for p in app.iterdir()}, files)
                    path.write_bytes(b'deb')

                with patch('deb.build_package', side_effect=pack):
                    output = package(self.inputs, files, 'linux-' + cpu, Path(tmp))
                self.assertEqual(output.name, f'pixel-compare_{self.inputs.version}_{arch}.deb')
                self.assertEqual(list(Path(tmp).iterdir()), [output])

    def test_linux_package_identity_and_migration(self):
        for libs in (DESKTOP_LIBS, ELECTRON_LIBS):
            with self.subTest(standalone=libs is ELECTRON_LIBS), tempfile.TemporaryDirectory() as tmp:
                base = Path(tmp)
                with patch('deb.glibc_floor', return_value='2.31'), patch('deb.subprocess.run'):
                    build_package(base, self.inputs.version, 'amd64', base / 'test.deb', libs)
                fields = dict(line.split(': ', 1) for line in (base / 'DEBIAN/control').read_text().splitlines())
                self.assertEqual(fields['Package'], 'pixel-compare')
                self.assertEqual(fields['Conflicts'], 'pixel-compare-standalone')
                self.assertEqual(fields['Replaces'], 'pixel-compare-standalone')
                self.assertEqual('libwebkit2gtk' in fields['Depends'], libs is DESKTOP_LIBS)
                desktop, = (base / 'usr/share/applications').glob('*.desktop')
                self.assertEqual(desktop.name, 'pixel-compare.desktop')
                lines = desktop.read_text().splitlines()
                self.assertIn('Name=Pixel Compare', lines)
                self.assertIn('Exec=/opt/pixel-compare/pixel-compare', lines)

    def test_application_icons(self):
        sizes = []
        for png in self.inputs.icons:
            self.assertEqual(png[:8], b'\x89PNG\r\n\x1a\n')
            self.assertEqual(png[16:20], png[20:24])
            sizes.append(int.from_bytes(png[16:20], 'big'))
        self.assertEqual(sizes, [16, 20, 24, 32, 40, 48, 64, 128, 256])
        ico = windows_icon(self.inputs.icons)
        self.assertEqual(struct.unpack_from('<HHH', ico), (0, 1, len(sizes)))
        for i, size in enumerate(sizes):
            w, h, length, offset = struct.unpack_from('<BB6xII', ico, 6 + 16 * i)
            self.assertEqual((w or 256, h or 256), (size, size))
            self.assertEqual(ico[offset:offset+length], self.inputs.icons[i])

    def test_stale_inputs(self):
        for name in ('package.json', 'PixelCompare.html'):
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, 'Stale'):
                self.verify({APP + name: b'older build'})

    def test_runtime_mismatch(self):
        with self.assertRaisesRegex(ValueError, 'icon mismatch'):
            self.verify({PREFIX + 'pixel-compare.png': b'wrong icon'})
        with self.assertRaisesRegex(ValueError, 'Unexpected native'):
            self.verify({PREFIX + 'extra': b'0.0.0'})
        with self.assertRaisesRegex(ValueError, 'CPU type'):
            self.verify(target='linux-arm64')


if __name__ == '__main__':
    unittest.main()
