// Read-only check for the portable host. CDP can interact with an invisible WebView.
using System;
using System.Runtime.InteropServices;
using System.Threading;

static class WebViewVisibility {
    delegate bool Child(IntPtr hwnd, IntPtr state);
    [StructLayout(LayoutKind.Sequential)]
    struct Rect { public int left, top, right, bottom; }
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, Child callback, IntPtr state);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr hwnd, out Rect rect);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);

    static int Main(string[] args) {
        IntPtr frame = new IntPtr(long.Parse(args[0]));
        for (int i = 0; i < 50; ++i) {
            Rect client;
            if (!GetClientRect(frame, out client)) break;
            bool shown = false;
            EnumChildWindows(frame, delegate(IntPtr child, IntPtr state) {
                Rect area;
                shown = IsWindowVisible(child) && GetClientRect(child, out area)
                    && area.right > 0 && area.bottom > 0
                    && area.right >= client.right - 1 && area.bottom >= client.bottom - 1;
                return !shown;
            }, IntPtr.Zero);
            if (shown) return 0;
            Thread.Sleep(100);
        }
        Console.Error.WriteLine("No visible WebView fills the application window.");
        return 1;
    }
}
