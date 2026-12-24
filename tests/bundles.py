"""Exercise packaging checks with small archives, without compiling either host."""
from io import BytesIO
from pathlib import Path
import struct
import sys
import unittest
from zipfile import ZipFile, ZipInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from bundle import APP, PREFIX, BundleInputs
from desktop import windows_icon


class BundleTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.inputs = BundleInputs()

    def verify(self, changes=None, target='linux-x64'):
        elf = bytearray(64)
        elf[:6] = b'\x7fELF\x02\x01'
        elf[18:20] = (62).to_bytes(2, 'little')
        files = {APP + name: data for name, data in self.inputs.files.items()}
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
