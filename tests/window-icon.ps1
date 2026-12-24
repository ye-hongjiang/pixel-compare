param([long]$WindowHandle)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class WindowIcons {
    [DllImport("user32.dll", EntryPoint = "SendMessageW")]
    public static extern IntPtr SendMessage(IntPtr hwnd, uint message, IntPtr wParam, IntPtr lParam);
}
"@
# WM_GETICON / ICON_SMALL. The application owns this handle.
$handle = [WindowIcons]::SendMessage($WindowHandle, 0x7F, 0, 0)
if ($handle -eq 0) { throw 'The window has no small icon' }
$bitmap = [System.Drawing.Icon]::FromHandle($handle).ToBitmap()
$stream = [IO.MemoryStream]::new()
$bitmap.Save($stream, [Drawing.Imaging.ImageFormat]::Png)
[Convert]::ToBase64String($stream.ToArray())
