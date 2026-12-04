# Screen Pet: Windows window watcher.
# Prints one JSON object per line on stdout:
#   {"t":"ready"}
#   {"t":"w","r":[[x,y,w,h],...]}   rectangles of every visible window, menu and the taskbar (physical pixels)
#   {"t":"b","l":1}                 primary mouse button went down (l=1) / up (l=0)
# Started by desktop/window-watcher.js; it exits by itself when the parent process is gone.
param(
    [int]$SelfPid = 0,      # the pet's own process: its overlay window is never an obstacle
    [int]$ParentPid = 0
)

$ErrorActionPreference = 'Stop'

Add-Type -Language CSharp -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;

public static class PetWin
{
    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    public struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }

    delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr hWnd, StringBuilder sb, int max);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hWnd, StringBuilder sb, int max);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr hWnd, int index);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vKey);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr hWnd, uint flags);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO info);
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hWnd, int attr, out RECT value, int size);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hWnd, int attr, out int value, int size);

    static uint selfPid;

    static string I(int n) { return n.ToString(CultureInfo.InvariantCulture); }

    // Ask for real pixel coordinates so they line up with what Electron reports
    public static void Init(uint pid)
    {
        selfPid = pid;
        try { if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) SetProcessDPIAware(); }
        catch (Exception) { try { SetProcessDPIAware(); } catch (Exception) { } }
    }

    public static bool PrimaryDown()
    {
        // If the buttons are swapped (left-handed mouse) the "primary" one is the physical right
        int vk = GetSystemMetrics(23) != 0 ? 0x02 : 0x01;
        return (GetAsyncKeyState(vk) & 0x8000) != 0;
    }

    public static string Snapshot()
    {
        List<string> items = new List<string>();
        EnumWindows(delegate (IntPtr h, IntPtr l)
        {
            if (!IsWindowVisible(h) || IsIconic(h)) return true;

            uint pid;
            GetWindowThreadProcessId(h, out pid);
            if (pid == selfPid) return true;

            int cloaked;                                   // UWP windows that are "open" but hidden
            if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;

            int ex = GetWindowLong(h, -20);
            if ((ex & 0x20) != 0) return true;             // WS_EX_TRANSPARENT: click-through overlays

            StringBuilder cls = new StringBuilder(256);
            GetClassName(h, cls, 256);
            string c = cls.ToString();
            if (c == "Progman" || c == "WorkerW") return true;     // the desktop itself

            RECT r;
            if (DwmGetWindowAttribute(h, 9, out r, 16) != 0)       // frame without the invisible resize border
            {
                if (!GetWindowRect(h, out r)) return true;
            }
            int w = r.Right - r.Left, ht = r.Bottom - r.Top;
            if (w < 16 || ht < 16) return true;

            // Untitled windows that cover most of a monitor are invisible helpers, not real windows
            StringBuilder title = new StringBuilder(8);
            int titleLen = GetWindowText(h, title, 8);
            if (titleLen == 0 && c != "#32768")
            {
                MONITORINFO mi = new MONITORINFO();
                mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
                IntPtr mon = MonitorFromWindow(h, 2);
                if (mon != IntPtr.Zero && GetMonitorInfo(mon, ref mi))
                {
                    long monArea = (long)(mi.rcMonitor.Right - mi.rcMonitor.Left) * (mi.rcMonitor.Bottom - mi.rcMonitor.Top);
                    if (monArea > 0 && (long)w * ht > monArea * 6 / 10) return true;
                }
            }

            items.Add("[" + I(r.Left) + "," + I(r.Top) + "," + I(w) + "," + I(ht) + "]");
            return true;
        }, IntPtr.Zero);
        return "[" + string.Join(",", items.ToArray()) + "]";
    }
}
'@

function Send([string]$line) {
    [Console]::Out.WriteLine($line)
    [Console]::Out.Flush()
}

[PetWin]::Init([uint32]$SelfPid)
Send '{"t":"ready"}'

$lastDown = $null
$lastJson = ''
$tick = 0
$sinceSent = [System.Diagnostics.Stopwatch]::StartNew()

while ($true) {
    $down = [PetWin]::PrimaryDown()
    if ($down -ne $lastDown) {
        Send ('{"t":"b","l":' + [int]$down + '}')
        $lastDown = $down
    }

    # ~10 times a second, and only when something changed (plus a heartbeat)
    if (($tick % 6) -eq 0) {
        $json = [PetWin]::Snapshot()
        if ($json -ne $lastJson -or $sinceSent.ElapsedMilliseconds -gt 1500) {
            Send ('{"t":"w","r":' + $json + '}')
            $lastJson = $json
            $sinceSent.Restart()
        }
    }

    if ($ParentPid -gt 0 -and ($tick % 120) -eq 0) {
        if (-not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { exit 0 }
    }

    [System.Threading.Thread]::Sleep(16)
    $tick++
}
