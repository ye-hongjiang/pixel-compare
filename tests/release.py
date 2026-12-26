"""Offline checks for versioned artifacts, links, and the publication gate."""
import json
import hashlib
from pathlib import Path
import re
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from release import END, START, SUMS, artifact_names, prepare, publish


class ReleaseTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.dist = self.root / 'dist'
        self.dist.mkdir()
        (self.root / 'desktop').mkdir()
        self.readme = self.root / 'README.md'
        self.readme.write_text(f'# Title\n{START}\n{END}\nBody\n', encoding='utf8')
        self.build('1.2.3')

    def build(self, version):
        (self.root / 'desktop/package.json').write_text(json.dumps({'version': version}))
        for name in artifact_names(version).values():
            (self.dist / name).write_bytes(name.encode())

    def test_bump_replaces_only_downloads_and_excludes_old_artifacts(self):
        prepare(self.root, 'prepare')
        self.build('1.2.4')
        (self.dist / 'PixelCompare-1.2.4.html').write_bytes(b'x' * 1_234_567)
        # Leftovers from earlier packaging must never reach a release.
        for cpu in ('x64', 'arm64'):
            (self.dist / f'PixelCompare-1.2.4-linux-{cpu}.zip').write_bytes(b'old')
        version, hashes = prepare(self.root, 'prepare')
        self.assertEqual(version, '1.2.4')
        for name in artifact_names('1.2.3').values():
            self.assertFalse((self.dist / name).exists())
        self.assertEqual(set(hashes), {
            'PixelCompare-1.2.4-windows-x64-standalone.exe',
            'pixel-compare-standalone_1.2.4_amd64.deb', 'pixel-compare-standalone_1.2.4_arm64.deb',
            'PixelCompare-1.2.4.html', 'PixelCompare-1.2.4-windows-x64.exe',
            'pixel-compare_1.2.4_amd64.deb', 'pixel-compare_1.2.4_arm64.deb', SUMS})
        text = self.readme.read_text(encoding='utf8')
        self.assertTrue(text.startswith('# Title\n') and text.endswith('\nBody\n'))
        self.assertNotIn('1.2.3', text)
        self.assertIn('## 安装与使用\n', text)
        self.assertNotIn('## v1.2.4', text)
        self.assertIn('[v1.2.4](https://github.com/ye-hongjiang/pixel-compare/releases/tag/v1.2.4)', text)
        self.assertIn('[下载单文件 HTML · 1.23 MB]', text)
        self.assertIn('sudo apt install ./pixel-compare_1.2.4_$(dpkg --print-architecture).deb', text)
        self.assertNotIn(SUMS, text)
        self.assertNotIn('SHA-256', text)
        for name in hashes.keys() - {SUMS}:
            self.assertIn('/releases/download/v1.2.4/' + name + ')', text)
        manifest = (self.dist / SUMS).read_text()
        self.assertEqual(len(manifest.splitlines()), 7)
        self.assertNotIn('zip', text.lower())
        self.assertNotIn('.zip', manifest)
        self.assertEqual(prepare(self.root, 'check'), (version, hashes))

    def test_cleanup_requires_successful_prepare_and_only_removes_known_older_files(self):
        self.build('1.2.10')
        old_zip = self.dist / 'PixelCompare-1.2.9-linux-arm64.zip'
        old_zip.write_bytes(b'old')
        keep = ['PixelCompare-1.2.11.html', 'PixelCompare-1.2.3-backup.exe', 'notes.txt']
        for name in keep:
            (self.dist / name).write_bytes(b'keep')
        folder = self.dist / 'PixelCompare-1.2.1.html'
        folder.mkdir()
        (self.dist / 'PixelCompare-1.2.10.html').unlink()
        with self.assertRaisesRegex(ValueError, 'Missing'):
            prepare(self.root, 'prepare')
        self.assertTrue(old_zip.exists())
        self.build('1.2.10')
        prepare(self.root, 'prepare')
        self.assertFalse(old_zip.exists())
        self.assertTrue(folder.is_dir())
        for name in keep:
            self.assertEqual((self.dist / name).read_bytes(), b'keep')
        old_zip.write_bytes(b'old')
        prepare(self.root, 'check')
        self.assertTrue(old_zip.exists())

    def test_desktop_limit_is_strict_and_decimal(self):
        for path in self.dist.iterdir():
            if path.suffix not in {'.exe', '.deb'}:
                continue
            with self.subTest(path=path), path.open('r+b') as handle:
                handle.truncate(30_000_000)
                if 'standalone' in path.name:
                    prepare(self.root, 'checksums')
                    handle.truncate(1)
                    continue
                with self.assertRaisesRegex(ValueError, '30 MB'):
                    prepare(self.root, 'checksums')
                handle.truncate(1)

    def test_missing_modified_and_stale_inputs(self):
        prepare(self.root, 'checksums')
        with self.assertRaisesRegex(ValueError, 'README'):
            prepare(self.root, 'check')
        prepare(self.root, 'prepare')
        html = self.dist / 'PixelCompare-1.2.3.html'
        html.write_bytes(b'changed')
        with self.assertRaisesRegex(ValueError, 'SHA256SUMS'):
            prepare(self.root, 'check')
        html.unlink()
        with self.assertRaisesRegex(ValueError, 'Missing'):
            prepare(self.root, 'prepare')

    def test_publish_only_after_verifying_the_draft(self):
        version, hashes = prepare(self.root, 'prepare')
        license_file = self.root / 'LICENSE'
        license_file.write_bytes(b'Project license')
        assets = {**hashes, 'LICENSE': hashlib.sha256(license_file.read_bytes()).hexdigest()}
        release = dict(tag_name='v1.2.3', draft=True, target_commitish='head', assets=[
            dict(name=name, state='uploaded', digest='sha256:' + value)
            for name, value in assets.items()])
        for valid in (False, True):
            expected = release if valid else dict(release, assets=release['assets'][:-1])
            outputs = ['head', '', '{"commit":{"sha":"head"}}', '[]', '{"id":42}', '',
                       json.dumps(expected), json.dumps(dict(release, draft=False, html_url='test'))]
            with patch('release.ROOT', self.root), patch('release.subprocess.check_output', side_effect=outputs) as run:
                if valid:
                    publish(version, hashes)
                else:
                    with self.assertRaisesRegex(ValueError, 'Remote release'):
                        publish(version, hashes)
                calls = [call.args[0] for call in run.call_args_list]
                notes = next(a for a in calls[4] if a.startswith('body='))[5:]
                readme = self.readme.read_text(encoding='utf8')
                self.assertNotIn(notes, readme)
                self.assertNotIn('### 1. 单文件 HTML', readme)
                self.assertNotIn('libwebkit2gtk-', readme)
                links = r'\[.*? MB\]\(https://[^)]+\)'
                self.assertEqual(re.findall(links, readme), re.findall(links, notes))
                for document in (readme, notes):
                    self.assertIn('sudo apt install --reinstall', document)
                self.assertEqual([line for line in notes.splitlines() if line.startswith('#')], [
                    '## v1.2.3', '### 1. 单文件 HTML', '### 2. 桌面应用（GUI）', '### 轻量版依赖与安装'])
                self.assertLess(notes.index('下载单文件 HTML'), notes.index('### 2.'))
                self.assertLess(notes.index('轻量 DEB'), notes.index('### 轻量版依赖与安装'))
                self.assertEqual(notes.count('/releases/download/v1.2.3/'), 8)
                self.assertIn('[GPL-3.0-only](https://github.com/ye-hongjiang/pixel-compare/releases/download/v1.2.3/LICENSE)', notes)
                self.assertIn('/archive/refs/tags/v1.2.3.tar.gz', notes)
                self.assertNotIn('zip', notes.lower())
                for item in ('Standalone', 'Electron', 'WebView2', 'Evergreen Standalone Installer',
                             'WebKitGTK', 'libwebkit2gtk-4.1-0', 'libwebkit2gtk-4.0-37', 'sudo apt install'):
                    self.assertIn(item, notes)
                self.assertEqual(any('PATCH' in cmd for cmd in calls), valid)
                self.assertEqual({Path(p).name for p in calls[5][-len(assets):]}, set(assets))
                self.assertEqual(Path(calls[5][-1]), license_file)

    def test_existing_tag_is_never_overwritten(self):
        with patch('release.subprocess.check_output', side_effect=[
                'head', '', '{"commit":{"sha":"head"}}', '[{"ref":"refs/tags/v1.2.3"}]']):
            with self.assertRaisesRegex(ValueError, 'already exists'):
                publish('1.2.3', {})


if __name__ == '__main__':
    unittest.main()
