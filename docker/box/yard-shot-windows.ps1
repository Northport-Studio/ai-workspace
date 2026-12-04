# Screenshots of the desktop on a Windows runner (direct mode), for `yard-shot screen`.
# Reads YARD_SHOT_OUT (the PNG to write), YARD_SHOT_WINDOW (part of a window's title) and YARD_SHOT_MONITOR (1, 2, …).
# Prints `title=<window title>` and `blank=1` lines for yard-shot; errors go to stderr with their own exit codes:
#   3 no such window, 4 the window is minimised, 5 no such monitor, 6 no desktop to capture (session 0, SSH).
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class YardShot {
	public delegate bool EnumProc(IntPtr h, IntPtr l);
	[DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
	[DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
	[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
	[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
	[DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
	[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
	[DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
	[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
	[StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
	public static List<KeyValuePair<IntPtr, string>> Windows() {
		var list = new List<KeyValuePair<IntPtr, string>>();
		EnumWindows((h, l) => {
			if (IsWindowVisible(h)) {
				int n = GetWindowTextLength(h);
				if (n > 0) { var sb = new StringBuilder(n + 1); GetWindowText(h, sb, sb.Capacity); list.Add(new KeyValuePair<IntPtr, string>(h, sb.ToString())); }
			}
			return true;
		}, IntPtr.Zero);
		return list;
	}
}
"@
[void][YardShot]::SetProcessDPIAware()

# A picture of one flat colour: nothing has drawn there (or a GPU window PrintWindow could not read).
function Test-Blank($bmp) {
	$first = $bmp.GetPixel(0, 0).ToArgb()
	for ($y = 0; $y -lt 16; $y++) { for ($x = 0; $x -lt 16; $x++) {
		if ($bmp.GetPixel([int](($bmp.Width - 1) * $x / 15), [int](($bmp.Height - 1) * $y / 15)).ToArgb() -ne $first) { return $false }
	} }
	return $true
}

function Copy-Screen($left, $top, $width, $height) {
	$bmp = New-Object System.Drawing.Bitmap $width, $height
	$g = [System.Drawing.Graphics]::FromImage($bmp)
	try { $g.CopyFromScreen($left, $top, 0, 0, $bmp.Size) } finally { $g.Dispose() }
	return $bmp
}

try {
	$title = $env:YARD_SHOT_WINDOW
	if ($title) {
		$all = [YardShot]::Windows()
		$match = $all | Where-Object { $_.Value -like "*$title*" } | Select-Object -First 1
		if (-not $match) {
			$names = ($all | ForEach-Object { $_.Value } | Select-Object -First 15) -join '", "'
			[Console]::Error.WriteLine("no open window has `"$title`" in its title. Open windows: `"$names`"")
			exit 3
		}
		if ([YardShot]::IsIconic($match.Key)) { [Console]::Error.WriteLine("the window `"$($match.Value)`" is minimised: restore it first"); exit 4 }
		$r = New-Object YardShot+RECT
		[void][YardShot]::GetWindowRect($match.Key, [ref]$r)
		$w = $r.Right - $r.Left; $h = $r.Bottom - $r.Top
		$bmp = New-Object System.Drawing.Bitmap $w, $h
		$g = [System.Drawing.Graphics]::FromImage($bmp)
		$dc = $g.GetHdc()
		# 2: PW_RENDERFULLCONTENT, which also reads windows drawn with DirectX, Vulkan or OpenGL (a game).
		$ok = [YardShot]::PrintWindow($match.Key, $dc, 2)
		$g.ReleaseHdc($dc); $g.Dispose()
		if (-not $ok -or (Test-Blank $bmp)) {
			# Some GPU windows read back black: take what the screen shows where the window is instead.
			$bmp.Dispose()
			$bmp = Copy-Screen $r.Left $r.Top $w $h
			Write-Output "fallback=1"
		}
		Write-Output "title=$($match.Value)"
	} else {
		$screens = [System.Windows.Forms.Screen]::AllScreens
		if ($env:YARD_SHOT_MONITOR) {
			$i = [int]$env:YARD_SHOT_MONITOR
			if ($i -lt 1 -or $i -gt $screens.Count) { [Console]::Error.WriteLine("there is no monitor $i: this PC has $($screens.Count)"); exit 5 }
			$b = $screens[$i - 1].Bounds
		} else {
			$b = [System.Windows.Forms.SystemInformation]::VirtualScreen
		}
		$bmp = Copy-Screen $b.Left $b.Top $b.Width $b.Height
	}
	if (Test-Blank $bmp) { Write-Output "blank=1" }
	$bmp.Save($env:YARD_SHOT_OUT, [System.Drawing.Imaging.ImageFormat]::Png)
	$bmp.Dispose()
} catch {
	$msg = $_.Exception.Message
	if ($msg -match 'handle is invalid|desktop' -or [System.Windows.Forms.SystemInformation]::VirtualScreen.Width -eq 0) {
		[Console]::Error.WriteLine("there is no desktop to capture: the runner is not running in a signed-in Windows session (a service, or over SSH). Start it at logon instead: yard runner up (it registers a logon task), or run 'yard runner start' in a terminal on the PC.")
		exit 6
	}
	[Console]::Error.WriteLine("could not capture the screen: $msg")
	exit 1
}
