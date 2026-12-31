# FS-ATG v4 — Static, auditable Windows PC Control worker (JSON-lines protocol).
# Launched with: powershell.exe -NoLogo -NoProfile -NonInteractive -File computer_worker.ps1
# No Base64 encoding, no ExecutionPolicy Bypass, no dynamic ScriptBlock execution.

[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ProgressPreference = 'SilentlyContinue'
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
try { Add-Type -AssemblyName UIAutomationClient } catch {}
try { Add-Type -AssemblyName UIAutomationTypes } catch {}

$csCode = @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class FsAtgWin32 {
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] public struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public INPUTUNION U; }

  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT pt);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hWnd, uint gaFlags);
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdcBlt, uint nFlags);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] public static extern IntPtr FindWindowEx(IntPtr hwndParent, IntPtr hwndChildAfter, string lpszClass, string lpszWindow);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, uint dx, uint dy, int dwData, IntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);
  [DllImport("user32.dll", SetLastError=true)] public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern short VkKeyScanW(char ch);

  public static void EnableBestDpiAwareness() {
    try { if (SetProcessDpiAwarenessContext(new IntPtr(-4))) return; } catch {}
    try { SetProcessDPIAware(); } catch {}
  }

  public static uint TypeUnicode(string text) {
    if (string.IsNullOrEmpty(text)) return 0;
    var list = new List<INPUT>(text.Length * 2);
    foreach (char ch in text) {
      list.Add(new INPUT { type = 1, U = new INPUTUNION { ki = new KEYBDINPUT { wVk = 0, wScan = ch, dwFlags = 0x0004 } } });
      list.Add(new INPUT { type = 1, U = new INPUTUNION { ki = new KEYBDINPUT { wVk = 0, wScan = ch, dwFlags = 0x0004 | 0x0002 } } });
    }
    return SendInput((uint)list.Count, list.ToArray(), Marshal.SizeOf(typeof(INPUT)));
  }

  public static uint SendVkCombo(int[] vks) {
    if (vks == null || vks.Length == 0) return 0;
    var list = new List<INPUT>(vks.Length * 2);
    for (int i = 0; i < vks.Length; i++) {
      list.Add(new INPUT { type = 1, U = new INPUTUNION { ki = new KEYBDINPUT { wVk = (ushort)vks[i] } } });
    }
    for (int i = vks.Length - 1; i >= 0; i--) {
      list.Add(new INPUT { type = 1, U = new INPUTUNION { ki = new KEYBDINPUT { wVk = (ushort)vks[i], dwFlags = 0x0002 } } });
    }
    return SendInput((uint)list.Count, list.ToArray(), Marshal.SizeOf(typeof(INPUT)));
  }

  public static int LookupVk(char ch) {
    short r = VkKeyScanW(ch);
    return r == -1 ? 0 : (r & 0xFF);
  }
}
'@
if (-not ('FsAtgWin32' -as [type])) {
  Add-Type -TypeDefinition $csCode
}
[FsAtgWin32]::EnableBestDpiAwareness()

$ProtectedProcs = @(
  'windowsterminal','openconsole','conhost','cmd','powershell','powershell_ise','pwsh',
  'wt','wezterm','wezterm-gui','alacritty','mintty','wsl','tabby','hyper','conemu',
  'regedit','git-bash','bash','mmc','taskmgr','cmdkey','runas'
)

function Fold-UiLabel([string]$s) {
  if ([string]::IsNullOrWhiteSpace($s)) { return '' }
  $n = $s.Normalize([System.Text.NormalizationForm]::FormD)
  $sb = New-Object System.Text.StringBuilder $n.Length
  foreach ($ch in $n.ToCharArray()) {
    if ([System.Globalization.CharUnicodeInfo]::GetUnicodeCategory($ch) -ne [System.Globalization.UnicodeCategory]::NonSpacingMark) {
      [void]$sb.Append($ch)
    }
  }
  return $sb.ToString().ToLowerInvariant().Trim()
}

function Match-WindowByQuery([string]$q) {
  if (-not $q) { return $null }
  return Get-Process | Where-Object {
    $_.MainWindowHandle -ne 0 -and (
      $_.MainWindowTitle.IndexOf($q, [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -or
      $_.ProcessName.IndexOf($q, [System.StringComparison]::OrdinalIgnoreCase) -ge 0
    )
  } | Select-Object -First 1
}

function Test-ProtectedWindow([IntPtr]$hwnd) {
  if ($hwnd -eq [IntPtr]::Zero) { return $null }
  $root = [FsAtgWin32]::GetAncestor($hwnd, 2)
  if ($root -eq [IntPtr]::Zero) { $root = $hwnd }
  $clsSb = New-Object System.Text.StringBuilder 128
  [void][FsAtgWin32]::GetClassName($root, $clsSb, 128)
  $cls = $clsSb.ToString()
  $fgPid = [uint32]0
  [void][FsAtgWin32]::GetWindowThreadProcessId($root, [ref]$fgPid)
  $fgProcObj = if ($fgPid -gt 0) { Get-Process -Id $fgPid -ErrorAction SilentlyContinue } else { $null }
  if ($fgPid -gt 0 -and -not $fgProcObj) {
    return @{ ok = $false; blocked = $true; error = "Fenêtre protégée ou élevée (PID $fgPid inaccessible) : action bloquée par sécurité." }
  }
  $fgProc = if ($fgProcObj) { $fgProcObj.ProcessName } else { '' }
  $isRunDlg = ($cls -eq '#32770' -and $fgProc -and $fgProc.ToLowerInvariant() -eq 'explorer' -and [FsAtgWin32]::FindWindowEx($root, [IntPtr]::Zero, 'ComboBox', $null) -ne [IntPtr]::Zero)
  if ($isRunDlg -or $cls -in @('ConsoleWindowClass','CASCADIA_HOSTING_WINDOW_CLASS') -or ($fgProc -and $ProtectedProcs -contains $fgProc.ToLowerInvariant())) {
    return @{ ok = $false; blocked = $true; error = "Fenêtre protégée ($fgProc/$cls) : contrôle souris/clavier bloqué par sécurité." }
  }
  return $null
}

function Test-GrantWindow([IntPtr]$hwnd, $p, [IntPtr]$fallbackParent = [IntPtr]::Zero) {
  if ($null -eq $p.grantPid -or [int]$p.grantPid -le 0) { return $null }
  $chk = $hwnd
  if ($chk -eq [IntPtr]::Zero -and $fallbackParent -ne [IntPtr]::Zero) { $chk = $fallbackParent }
  if ($chk -eq [IntPtr]::Zero) {
    return @{ ok = $false; blocked = $true; error = 'Action refusée : fenêtre cible absente ou hors périmètre autorisé.' }
  }
  $root = [FsAtgWin32]::GetAncestor($chk, 2)
  if ($root -eq [IntPtr]::Zero) { $root = $chk }
  $gPid = [uint32]0
  [void][FsAtgWin32]::GetWindowThreadProcessId($root, [ref]$gPid)
  $pidMismatch = ([int]$gPid -ne [int]$p.grantPid)
  $hwndMismatch = ($null -ne $p.grantHwnd -and [int64]$p.grantHwnd -gt 0 -and [int64]$root -ne [int64]$p.grantHwnd)
  if ($pidMismatch -or $hwndMismatch) {
    return @{ ok = $false; blocked = $true; error = "Action refusée : fenêtre hors périmètre autorisé (PID $gPid/HWND $([int64]$root) vs autorisé PID $($p.grantPid)/HWND $($p.grantHwnd))." }
  }
  if ($p.grantProcessName) {
    $gp = Get-Process -Id ([int]$gPid) -ErrorAction SilentlyContinue
    $liveProc = if ($gp) { $gp.ProcessName.ToLowerInvariant() -replace '\.exe$','' } else { '' }
    $wantProc = ([string]$p.grantProcessName).ToLowerInvariant() -replace '\.exe$',''
    if (-not $liveProc -or $liveProc -ne $wantProc) {
      return @{ ok = $false; blocked = $true; error = "Action refusée : processus actif ('$liveProc') différent du processus autorisé ('$wantProc')." }
    }
  }
  return $null
}

function Test-ZonePoint([int]$px, [int]$py, $p) {
  if ($null -eq $p.grantZone) { return $null }
  $zx = [int]$p.grantZone.x; $zy = [int]$p.grantZone.y
  $zw = [int]$p.grantZone.width; $zh = [int]$p.grantZone.height
  if ($px -lt $zx -or $px -ge ($zx + $zw) -or $py -lt $zy -or $py -ge ($zy + $zh)) {
    return @{ ok = $false; blocked = $true; error = "Coordonnées ($px,$py) hors de la zone bornée autorisée ($zx,$zy ${zw}x${zh})." }
  }
  return $null
}

function Resolve-GrantHwnd($p) {
  if ($null -eq $p.grantPid -or [int]$p.grantPid -le 0) { return [IntPtr]::Zero }
  if ($null -ne $p.grantHwnd -and [int64]$p.grantHwnd -gt 0) { return [IntPtr][int64]$p.grantHwnd }
  $gp = Get-Process -Id ([int]$p.grantPid) -ErrorAction SilentlyContinue
  if ($gp -and $gp.MainWindowHandle -ne 0) { return $gp.MainWindowHandle }
  return [IntPtr]::Zero
}

function Test-PointAllowed([int]$px, [int]$py, $p) {
  $vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
  if ($px -lt $vs.Left -or $px -ge ($vs.Left + $vs.Width) -or $py -lt $vs.Top -or $py -ge ($vs.Top + $vs.Height)) {
    return @{ ok = $false; blocked = $true; error = "Coordonnées ($px,$py) hors écran virtuel ($($vs.Left),$($vs.Top) $($vs.Width)x$($vs.Height))." }
  }
  if ($null -ne $p.grantPid -and [int]$p.grantPid -gt 0) {
    $gh = Resolve-GrantHwnd $p
    if ($gh -eq [IntPtr]::Zero) {
      return @{ ok = $false; blocked = $true; error = 'Action refusée : fenêtre autorisée introuvable.' }
    }
    $rect = New-Object FsAtgWin32+RECT
    if (-not [FsAtgWin32]::GetWindowRect($gh, [ref]$rect)) {
      return @{ ok = $false; blocked = $true; error = 'Action refusée : bornes de la fenêtre autorisée illisibles.' }
    }
    if ($px -lt $rect.Left -or $px -ge $rect.Right -or $py -lt $rect.Top -or $py -ge $rect.Bottom) {
      return @{ ok = $false; blocked = $true; error = "Coordonnées ($px,$py) hors de la fenêtre autorisée ($($rect.Left),$($rect.Top)->$($rect.Right),$($rect.Bottom))." }
    }
    $ze = Test-ZonePoint $px $py $p
    if ($ze) { return $ze }
  }
  $pt = New-Object FsAtgWin32+POINT
  $pt.X = $px; $pt.Y = $py
  $ptHwnd = [FsAtgWin32]::WindowFromPoint($pt)
  $prot = Test-ProtectedWindow $ptHwnd
  if ($prot) { return $prot }
  $gr = Test-GrantWindow $ptHwnd $p
  if ($gr) { return $gr }
  return $null
}

function Invoke-ScreenInfo {
  $screens = @([System.Windows.Forms.Screen]::AllScreens | ForEach-Object {
    @{
      deviceName = $_.DeviceName
      primary = [bool]$_.Primary
      x = $_.Bounds.X
      y = $_.Bounds.Y
      width = $_.Bounds.Width
      height = $_.Bounds.Height
      workingArea = @{ x = $_.WorkingArea.X; y = $_.WorkingArea.Y; width = $_.WorkingArea.Width; height = $_.WorkingArea.Height }
    }
  })
  $pos = [System.Windows.Forms.Cursor]::Position
  $fg = [FsAtgWin32]::GetForegroundWindow()
  $sb = New-Object System.Text.StringBuilder 512
  [void][FsAtgWin32]::GetWindowText($fg, $sb, 512)
  $actTitle = $sb.ToString()
  if (-not $actTitle) {
    $topP = Get-Process | Where-Object { $_.WorkingSet64 -gt 35MB -and $_.ProcessName -notmatch '^(svchost|conhost|RuntimeBroker|SearchIndexer|dllhost|WmiPrvSE|csrss|smss|services|lsass|fontdrvhost|dwm|Memory Compression|System)$' } | Sort-Object WorkingSet64 -Descending | Select-Object -First 1
    if ($topP) { $actTitle = "$($topP.ProcessName) (PID $($topP.Id))" }
  }
  return @{ ok = $true; action = 'screen_info'; cursor = @{ x = $pos.X; y = $pos.Y }; activeWindow = $actTitle; screens = $screens }
}

function Invoke-WindowsList($p) {
  $list = @(Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle } | Where-Object {
    if ($ProtectedProcs -contains $_.ProcessName.ToLowerInvariant()) { return $false }
    if ($p -and $null -ne $p.grantPid -and [int]$p.grantPid -gt 0) {
      if ($_.Id -ne [int]$p.grantPid) { return $false }
      if ($null -ne $p.grantHwnd -and [int64]$p.grantHwnd -gt 0 -and [int64]$_.MainWindowHandle -ne [int64]$p.grantHwnd) { return $false }
    }
    return $true
  } | Select-Object -First 40 | ForEach-Object {
    $wr = New-Object FsAtgWin32+RECT
    $hasRect = [FsAtgWin32]::GetWindowRect($_.MainWindowHandle, [ref]$wr)
    $rectObj = if ($hasRect -and ($wr.Right - $wr.Left) -gt 0 -and ($wr.Bottom - $wr.Top) -gt 0) {
      @{ x = $wr.Left; y = $wr.Top; width = ($wr.Right - $wr.Left); height = ($wr.Bottom - $wr.Top) }
    } else { $null }
    @{ pid = $_.Id; hwnd = [int64]$_.MainWindowHandle; processName = $_.ProcessName; title = $_.MainWindowTitle; rect = $rectObj }
  })
  return @{ ok = $true; action = 'windows'; count = $list.Count; windows = $list }
}

function Test-WindowCloaked([IntPtr]$hwnd) {
  try {
    $cloaked = 0
    $hr = [FsAtgWin32]::DwmGetWindowAttribute($hwnd, 14, [ref]$cloaked, 4)
    return ($hr -eq 0 -and $cloaked -ne 0)
  } catch { return $false }
}

function Test-WindowOccluded([IntPtr]$targetHwnd, [int]$rx, [int]$ry, [int]$rw, [int]$rh) {
  $root = [FsAtgWin32]::GetAncestor($targetHwnd, 2)
  if ($root -eq [IntPtr]::Zero) { $root = $targetHwnd }
  $rRight = $rx + $rw; $rBottom = $ry + $rh
  $cur = [FsAtgWin32]::GetWindow($root, 3) # GW_HWNDPREV (walk upwards in Z-order)
  $steps = 0
  while ($cur -ne [IntPtr]::Zero -and $steps -lt 300) {
    $steps++
    if ([FsAtgWin32]::IsWindowVisible($cur) -and (-not [FsAtgWin32]::IsIconic($cur)) -and (-not (Test-WindowCloaked $cur))) {
      $or = New-Object FsAtgWin32+RECT
      if ([FsAtgWin32]::GetWindowRect($cur, [ref]$or)) {
        $ow = $or.Right - $or.Left; $oh = $or.Bottom - $or.Top
        if ($ow -gt 1 -and $oh -gt 1) {
          $intersects = ($or.Left -lt $rRight) -and ($or.Right -gt $rx) -and ($or.Top -lt $rBottom) -and ($or.Bottom -gt $ry)
          if ($intersects) {
            $clsSb = New-Object System.Text.StringBuilder 64
            [void][FsAtgWin32]::GetClassName($cur, $clsSb, 64)
            $cls = $clsSb.ToString()
            # Ignore invisible IME/shell tooltips only if 0-alpha? Fail closed for any real window class.
            if ($cls -notin @('Shell_TrayWnd','Windows.UI.Core.CoreWindow','ApplicationFrameInputSinkWindow')) {
              $oPid = [uint32]0
              [void][FsAtgWin32]::GetWindowThreadProcessId($cur, [ref]$oPid)
              $sbT = New-Object System.Text.StringBuilder 128
              [void][FsAtgWin32]::GetWindowText($cur, $sbT, 128)
              return @{ occluded = $true; byPid = [int]$oPid; byHwnd = [int64]$cur; byTitle = $sbT.ToString() }
            }
          }
        }
      }
    }
    $cur = [FsAtgWin32]::GetWindow($cur, 3)
  }
  return @{ occluded = $false }
}

function Test-BitmapHasVisibleContent($bmp) {
  try {
    $w = $bmp.Width; $h = $bmp.Height
    if ($w -le 2 -or $h -le 2) { return $false }
    $first = $bmp.GetPixel([int]($w / 2), [int]($h / 2))
    $nonBlack = (($first.R + $first.G + $first.B) -gt 0)
    if ($nonBlack) { return $true }
    $xs = @(0.1, 0.25, 0.5, 0.75, 0.9)
    $ys = @(0.1, 0.25, 0.5, 0.75, 0.9)
    foreach ($fx in $xs) {
      foreach ($fy in $ys) {
        $px = $bmp.GetPixel([int][Math]::Min($w - 1, $w * $fx), [int][Math]::Min($h - 1, $h * $fy))
        if (($px.R + $px.G + $px.B) -gt 0) { return $true }
      }
    }
    return $false
  } catch { return $false }
}

function Invoke-Screenshot($p) {
  $allScreens = @([System.Windows.Forms.Screen]::AllScreens)
  $screen = [System.Windows.Forms.Screen]::PrimaryScreen
  $screenIndex = [Array]::IndexOf($allScreens, $screen)
  if ($p.dn) {
    for ($i = 0; $i -lt $allScreens.Count; $i++) {
      if ($allScreens[$i].DeviceName -eq $p.dn) { $screen = $allScreens[$i]; $screenIndex = $i; break }
    }
  } elseif ($null -ne $p.si) {
    $wanted = [int]$p.si
    if ($wanted -ge 0 -and $wanted -lt $allScreens.Count) { $screen = $allScreens[$wanted]; $screenIndex = $wanted }
  }
  $bounds = $screen.Bounds
  $rx = if ($null -ne $p.rx) { [int]$p.rx } else { $bounds.X }
  $ry = if ($null -ne $p.ry) { [int]$p.ry } else { $bounds.Y }
  $rw = if ($null -ne $p.rw -and [int]$p.rw -gt 0) { [int]$p.rw } else { $bounds.Width }
  $rh = if ($null -ne $p.rh -and [int]$p.rh -gt 0) { [int]$p.rh } else { $bounds.Height }

  $targetWinHwnd = [IntPtr]::Zero
  $targetWinRect = $null
  if ($null -ne $p.grantPid -and [int]$p.grantPid -gt 0) {
    $sHwnd = Resolve-GrantHwnd $p
    $prot = Test-ProtectedWindow $sHwnd
    if ($prot) { return $prot }
    $gr = Test-GrantWindow $sHwnd $p
    if ($gr) { return $gr }
    if (-not [FsAtgWin32]::IsWindowVisible($sHwnd) -or [FsAtgWin32]::IsIconic($sHwnd)) {
      return @{ ok = $false; blocked = $true; reason = 'window_not_visible'; error = 'Capture refusée : fenêtre autorisée masquée ou réduite.' }
    }
    if ($p.winQuery) {
      $q = [string]$p.winQuery
      $sp = Get-Process -Id ([int]$p.grantPid) -ErrorAction SilentlyContinue
      $st = if ($sp) { [string]$sp.MainWindowTitle } else { '' }
      $sn = if ($sp) { [string]$sp.ProcessName } else { '' }
      if ($st.IndexOf($q, [System.StringComparison]::OrdinalIgnoreCase) -lt 0 -and $sn.IndexOf($q, [System.StringComparison]::OrdinalIgnoreCase) -lt 0) {
        return @{ ok = $false; blocked = $true; error = 'Capture refusée : fenêtre demandée hors périmètre autorisé.' }
      }
    }
    $rect = New-Object FsAtgWin32+RECT
    if (-not [FsAtgWin32]::GetWindowRect($sHwnd, [ref]$rect)) {
      return @{ ok = $false; blocked = $true; error = 'Capture refusée : bornes de la fenêtre autorisée illisibles.' }
    }
    $gw = $rect.Right - $rect.Left; $gh = $rect.Bottom - $rect.Top
    if ($gw -le 10 -or $gh -le 10) {
      return @{ ok = $false; blocked = $true; error = 'Capture refusée : fenêtre autorisée réduite ou invisible.' }
    }
    $targetWinHwnd = $sHwnd
    $targetWinRect = $rect
    if ($null -ne $p.rx -and $null -ne $p.ry -and $null -ne $p.rw -and $null -ne $p.rh) {
      if ([int]$p.rx -lt $rect.Left -or [int]$p.ry -lt $rect.Top -or ([int]$p.rx + [int]$p.rw) -gt $rect.Right -or ([int]$p.ry + [int]$p.rh) -gt $rect.Bottom) {
        return @{ ok = $false; blocked = $true; error = 'Capture refusée : région demandée hors de la fenêtre autorisée.' }
      }
      if ($null -ne $p.grantZone) {
        $zx = [int]$p.grantZone.x; $zy = [int]$p.grantZone.y; $zw = [int]$p.grantZone.width; $zh = [int]$p.grantZone.height
        if ([int]$p.rx -lt $zx -or [int]$p.ry -lt $zy -or ([int]$p.rx + [int]$p.rw) -gt ($zx + $zw) -or ([int]$p.ry + [int]$p.rh) -gt ($zy + $zh)) {
          return @{ ok = $false; blocked = $true; error = 'Capture refusée : région demandée hors de la zone bornée autorisée.' }
        }
      }
      $rx = [int]$p.rx; $ry = [int]$p.ry; $rw = [int]$p.rw; $rh = [int]$p.rh
    } elseif ($null -ne $p.grantZone) {
      $cx1 = [Math]::Max($rect.Left, [int]$p.grantZone.x)
      $cy1 = [Math]::Max($rect.Top, [int]$p.grantZone.y)
      $cx2 = [Math]::Min($rect.Right, [int]$p.grantZone.x + [int]$p.grantZone.width)
      $cy2 = [Math]::Min($rect.Bottom, [int]$p.grantZone.y + [int]$p.grantZone.height)
      if (($cx2 - $cx1) -le 10 -or ($cy2 - $cy1) -le 10) {
        return @{ ok = $false; blocked = $true; error = 'Capture refusée : intersection fenêtre/zone trop petite ou vide.' }
      }
      $rx = $cx1; $ry = $cy1; $rw = ($cx2 - $cx1); $rh = ($cy2 - $cy1)
    } else {
      $rx = $rect.Left; $ry = $rect.Top; $rw = $gw; $rh = $gh
    }
  } elseif ($p.winQuery) {
    $wp = Match-WindowByQuery ([string]$p.winQuery)
    if (-not $wp) {
      return @{ ok = $false; blocked = $true; error = "Capture refusée : fenêtre '$($p.winQuery)' introuvable." }
    }
    $prot = Test-ProtectedWindow $wp.MainWindowHandle
    if ($prot) { return $prot }
    $rect = New-Object FsAtgWin32+RECT
    if ([FsAtgWin32]::GetWindowRect($wp.MainWindowHandle, [ref]$rect)) {
      $ww = $rect.Right - $rect.Left; $wh = $rect.Bottom - $rect.Top
      if ($ww -gt 40 -and $wh -gt 40) {
        $rx = $rect.Left; $ry = $rect.Top; $rw = $ww; $rh = $wh
        $targetWinHwnd = $wp.MainWindowHandle
        $targetWinRect = $rect
      }
    }
  }

  $bmp = New-Object System.Drawing.Bitmap($rw, $rh)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $protectedSurface = $false
  $captureMethod = 'copy_from_screen'
  $captured = $false

  if ($targetWinHwnd -ne [IntPtr]::Zero -and $null -ne $targetWinRect) {
    $allowPrintWin = ($p.requireUnoccluded -ne $true)
    if ($allowPrintWin) {
      try {
        $tw = $targetWinRect.Right - $targetWinRect.Left
        $th = $targetWinRect.Bottom - $targetWinRect.Top
        $winBmp = New-Object System.Drawing.Bitmap($tw, $th)
        $wg = [System.Drawing.Graphics]::FromImage($winBmp)
        $hdc = $wg.GetHdc()
        try {
          $pwOk = [FsAtgWin32]::PrintWindow($targetWinHwnd, $hdc, 2)
          if (-not $pwOk) { $pwOk = [FsAtgWin32]::PrintWindow($targetWinHwnd, $hdc, 0) }
        } finally {
          $wg.ReleaseHdc($hdc)
          $wg.Dispose()
        }
        if ($pwOk -and (Test-BitmapHasVisibleContent $winBmp)) {
          $srcRect = New-Object System.Drawing.Rectangle(($rx - $targetWinRect.Left), ($ry - $targetWinRect.Top), $rw, $rh)
          $dstRect = New-Object System.Drawing.Rectangle(0, 0, $rw, $rh)
          $g.DrawImage($winBmp, $dstRect, $srcRect, [System.Drawing.GraphicsUnit]::Pixel)
          $captured = $true
          $captureMethod = 'print_window'
        }
        $winBmp.Dispose()
      } catch {}
    }
    if (-not $captured) {
      # Fail closed if ANY visible window overlaps the capture rectangle (prevents out-of-scope leakage).
      $occ = Test-WindowOccluded $targetWinHwnd $rx $ry $rw $rh
      if ($occ.occluded) {
        $g.Dispose(); $bmp.Dispose()
        return @{
          ok = $false; blocked = $true; reason = 'window_occluded'
          error = "Capture refusée : la fenêtre autorisée est recouverte par une autre fenêtre (PID $($occ.byPid)) — risque d’exposition hors périmètre."
          occludedBy = $occ
        }
      }
      $captureMethod = 'copy_from_screen_unoccluded'
    }
  }

  if (-not $captured) {
    try {
      $g.CopyFromScreen($rx, $ry, 0, 0, (New-Object System.Drawing.Size($rw, $rh)))
    } catch {
      $protectedSurface = $true
      $g.Clear([System.Drawing.Color]::FromArgb(15, 23, 42))
      $fTitle = New-Object System.Drawing.Font('Segoe UI', 24, [System.Drawing.FontStyle]::Bold)
      $g.DrawString("France Student ATG v4.0.0 - Surface protegee ($rw x $rh)", $fTitle, [System.Drawing.Brushes]::White, 36, 36)
      $fTitle.Dispose()
    }
  }

  $markerDrawn = $false
  if ($null -ne $p.marker) {
    $mx = [int]$p.marker.x - $rx; $my = [int]$p.marker.y - $ry
    if ($mx -ge 0 -and $mx -lt $rw -and $my -ge 0 -and $my -lt $rh) {
      $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
      $redPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(245, 239, 68, 68), 3.5)
      $g.DrawEllipse($redPen, $mx - 20, $my - 20, 40, 40)
      $g.DrawLine($redPen, $mx - 26, $my, $mx + 26, $my)
      $g.DrawLine($redPen, $mx, $my - 26, $mx, $my + 26)
      $redPen.Dispose()
      $markerDrawn = $true
    }
  }
  $g.Dispose()

  $outW = $rw; $outH = $rh
  if ([int]$p.maxWidth -gt 0 -and $rw -gt [int]$p.maxWidth) {
    $outW = [int]$p.maxWidth
    $outH = [Math]::Max(1, [int][Math]::Round($rh * ($outW / [double]$rw)))
    $scaled = New-Object System.Drawing.Bitmap($outW, $outH)
    $sg = [System.Drawing.Graphics]::FromImage($scaled)
    $sg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $sg.DrawImage($bmp, 0, 0, $outW, $outH)
    $sg.Dispose(); $bmp.Dispose(); $bmp = $scaled
  }

  $dir = Split-Path -Parent $p.outPath
  if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Force $dir | Out-Null }
  if ([string]$p.fmt -eq 'jpeg') {
    $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' } | Select-Object -First 1
    $ep = New-Object System.Drawing.Imaging.EncoderParameters(1)
    $ep.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality, [long]$p.quality)
    $bmp.Save($p.outPath, $codec, $ep)
  } else {
    $bmp.Save($p.outPath, [System.Drawing.Imaging.ImageFormat]::Png)
  }
  $bmp.Dispose()
  $pos = [System.Windows.Forms.Cursor]::Position
  $fg = [FsAtgWin32]::GetForegroundWindow()
  $sb = New-Object System.Text.StringBuilder 512
  [void][FsAtgWin32]::GetWindowText($fg, $sb, 512)
  return @{
    ok = $true; action = 'screenshot'; path = $p.outPath; format = [string]$p.fmt
    width = $outW; height = $outH; captureWidth = $rw; captureHeight = $rh
    originX = $rx; originY = $ry
    scaleX = [Math]::Round($rw / [double]$outW, 4); scaleY = [Math]::Round($rh / [double]$outH, 4)
    markerDrawn = $markerDrawn; protectedSurface = $protectedSurface; captureMethod = $captureMethod
    screenIndex = $screenIndex; deviceName = $screen.DeviceName; screensCount = $allScreens.Count
    screenBounds = @{ x = $bounds.X; y = $bounds.Y; width = $bounds.Width; height = $bounds.Height }
    cursor = @{ x = $pos.X; y = $pos.Y }; activeWindow = $sb.ToString()
  }
}

function Resolve-TargetHwnd($p) {
  if ($p.pid) {
    $proc = Get-Process -Id ([int]$p.pid) -ErrorAction SilentlyContinue
    if ($proc -and $proc.MainWindowHandle -ne 0) { return @{ hwnd = $proc.MainWindowHandle; title = $proc.MainWindowTitle; pid = $proc.Id } }
    return @{ hwnd = [IntPtr]::Zero; title = ''; pid = 0 }
  }
  if ($p.query) {
    $proc = Match-WindowByQuery ([string]$p.query)
    if ($proc) { return @{ hwnd = $proc.MainWindowHandle; title = $proc.MainWindowTitle; pid = $proc.Id } }
    return @{ hwnd = [IntPtr]::Zero; title = ''; pid = 0 }
  }
  $gh = Resolve-GrantHwnd $p
  if ($gh -ne [IntPtr]::Zero) { return @{ hwnd = $gh; title = ''; pid = [int]$p.grantPid } }
  return @{ hwnd = [FsAtgWin32]::GetForegroundWindow(); title = ''; pid = 0 }
}

function Invoke-FocusWindow($p) {
  $t = Resolve-TargetHwnd $p
  if ($t.hwnd -eq [IntPtr]::Zero) { return @{ ok = $false; error = 'Fenêtre introuvable.' } }
  $prot = Test-ProtectedWindow $t.hwnd; if ($prot) { return $prot }
  $gr = Test-GrantWindow $t.hwnd $p; if ($gr) { return $gr }
  [void][FsAtgWin32]::ShowWindow($t.hwnd, 9)
  [void][FsAtgWin32]::SetForegroundWindow($t.hwnd)
  $proc = Get-Process | Where-Object { $_.MainWindowHandle -eq $t.hwnd } | Select-Object -First 1
  return @{ ok = $true; action = 'focus_window'; pid = $(if ($proc) { $proc.Id } else { $t.pid }); hwnd = [int64]$t.hwnd; title = $(if ($proc) { $proc.MainWindowTitle } else { $t.title }); processName = $(if ($proc) { $proc.ProcessName } else { '' }) }
}

function Find-UiaControl($rootEl, $p) {
  $wantName = Fold-UiLabel ([string]$p.targetName)
  $wantId = ([string]$p.targetId).ToLowerInvariant()
  $wantType = ([string]$p.targetType).ToLowerInvariant()
  if ($wantId -and -not $wantName -and -not $wantType) {
    try {
      $cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::AutomationIdProperty, [string]$p.targetId)
      $fast = $rootEl.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $cond)
      if ($fast -and (-not $fast.Current.IsOffscreen) -and $fast.Current.IsEnabled) {
        $c = $fast.Current; $rect = $c.BoundingRectangle
        $vr = (-not [double]::IsInfinity($rect.X)) -and (-not [double]::IsInfinity($rect.Y)) -and ($rect.Width -gt 1) -and ($rect.Height -gt 1)
        return @{ el = $fast; meta = @{ name = ([string]$c.Name).Trim(); controlType = ($c.ControlType.ProgrammaticName -replace '^ControlType\.', ''); automationId = ([string]$c.AutomationId).Trim(); x = $(if ($vr) { [int][math]::Round($rect.X + $rect.Width / 2.0) } else { $null }); y = $(if ($vr) { [int][math]::Round($rect.Y + $rect.Height / 2.0) } else { $null }) } }
      }
    } catch {}
  }
  $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
  $queue = New-Object System.Collections.ArrayList
  [void]$queue.Add($rootEl)
  $head = 0; $visited = 0; $maxVisit = 800
  while ($head -lt $queue.Count -and $visited -lt $maxVisit) {
    $node = $queue[$head]; $head++; $visited++
    $child = $null
    try { $child = $walker.GetFirstChild($node) } catch {}
    while ($child -and $visited -lt $maxVisit) {
      $visited++; [void]$queue.Add($child)
      try {
        $c = $child.Current
        $ct = ($c.ControlType.ProgrammaticName -replace '^ControlType\.', '')
        $nm = ([string]$c.Name).Trim()
        $aid = ([string]$c.AutomationId).Trim()
        $typeOk = (-not $wantType) -or ($ct.ToLowerInvariant() -eq $wantType)
        $idOk = (-not $wantId) -or ($aid.ToLowerInvariant() -eq $wantId)
        $nameOk = (-not $wantName) -or (Fold-UiLabel $nm).Contains($wantName)
        if ((-not $c.IsOffscreen) -and $c.IsEnabled -and $typeOk -and $idOk -and $nameOk) {
          $rect = $c.BoundingRectangle
          $vr = (-not [double]::IsInfinity($rect.X)) -and (-not [double]::IsInfinity($rect.Y)) -and ($rect.Width -gt 1) -and ($rect.Height -gt 1)
          return @{ el = $child; meta = @{ name = $nm; controlType = $ct; automationId = $aid; x = $(if ($vr) { [int][math]::Round($rect.X + $rect.Width / 2.0) } else { $null }); y = $(if ($vr) { [int][math]::Round($rect.Y + $rect.Height / 2.0) } else { $null }) } }
        }
      } catch {}
      try { $child = $walker.GetNextSibling($child) } catch { $child = $null }
    }
  }
  return $null
}

function Invoke-UiTree($p) {
  $t = Resolve-TargetHwnd $p
  $prot = Test-ProtectedWindow $t.hwnd; if ($prot) { return $prot }
  $gr = Test-GrantWindow $t.hwnd $p; if ($gr) { return $gr }
  if ($t.hwnd -eq [IntPtr]::Zero) {
    return @{ ok = $true; action = 'ui_tree'; windowTitle = ''; pid = 0; count = 0; visited = 0; controls = @(); note = 'Aucune fenêtre UIA accessible.' }
  }
  $rootEl = try { [System.Windows.Automation.AutomationElement]::FromHandle($t.hwnd) } catch { $null }
  if (-not $rootEl) {
    return @{ ok = $false; error = 'Fenêtre UIA inaccessible.' }
  }
  $winTitle = $t.title; if (-not $winTitle) { try { $winTitle = [string]$rootEl.Current.Name } catch {} }
  $winPid = $t.pid; if (-not $winPid) { try { $winPid = [int]$rootEl.Current.ProcessId } catch {} }
  $allowed = @('Button','Edit','Document','ComboBox','CheckBox','RadioButton','TabItem','MenuItem','ListItem','Hyperlink','TreeItem','Slider','Text')
  $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
  $queue = New-Object System.Collections.ArrayList
  [void]$queue.Add($rootEl)
  $controls = New-Object System.Collections.ArrayList
  $head = 0; $visited = 0; $maxVisit = 650; $maxEl = [int]$p.maxElements
  while ($head -lt $queue.Count -and $controls.Count -lt $maxEl -and $visited -lt $maxVisit) {
    $node = $queue[$head]; $head++; $visited++
    $child = $null; try { $child = $walker.GetFirstChild($node) } catch {}
    while ($child -and $visited -lt $maxVisit -and $controls.Count -lt $maxEl) {
      $visited++; [void]$queue.Add($child)
      try {
        $c = $child.Current
        $ct = ($c.ControlType.ProgrammaticName -replace '^ControlType\.', '')
        $nm = ([string]$c.Name).Trim()
        $aid = ([string]$c.AutomationId).Trim()
        $rect = $c.BoundingRectangle
        $vr = (-not [double]::IsInfinity($rect.X)) -and (-not [double]::IsInfinity($rect.Y)) -and ($rect.Width -gt 1) -and ($rect.Height -gt 1)
        $okText = ($ct -ne 'Text') -or ($nm.Length -gt 0 -and $nm.Length -le 90)
        if ((-not $c.IsOffscreen) -and $vr -and ($allowed -contains $ct) -and $okText -and ($nm -or $aid)) {
          [void]$controls.Add(@{
            name = $(if ($nm.Length -gt 120) { $nm.Substring(0, 120) } else { $nm })
            controlType = $ct; automationId = $aid
            x = [int][math]::Round($rect.X + $rect.Width / 2.0)
            y = [int][math]::Round($rect.Y + $rect.Height / 2.0)
            width = [int][math]::Round($rect.Width); height = [int][math]::Round($rect.Height)
            enabled = [bool]$c.IsEnabled
          })
        }
      } catch {}
      try { $child = $walker.GetNextSibling($child) } catch { $child = $null }
    }
  }
  return @{ ok = $true; action = 'ui_tree'; windowTitle = [string]$winTitle; pid = [int]$winPid; count = $controls.Count; visited = $visited; controls = $controls.ToArray() }
}

function Invoke-UiClick($p) {
  $t = Resolve-TargetHwnd $p
  $prot = Test-ProtectedWindow $t.hwnd; if ($prot) { return $prot }
  $gr = Test-GrantWindow $t.hwnd $p; if ($gr) { return $gr }
  $rootEl = if ($t.hwnd -ne [IntPtr]::Zero) { try { [System.Windows.Automation.AutomationElement]::FromHandle($t.hwnd) } catch { $null } } else { $null }
  if (-not $rootEl) { return @{ ok = $false; error = 'Fenêtre cible UIA introuvable.' } }
  $found = Find-UiaControl $rootEl $p
  if (-not $found) { return @{ ok = $false; error = "Contrôle UIA introuvable (name='$($p.targetName)', automationId='$($p.targetId)')." } }
  $hit = $found.el; $meta = $found.meta
  $nh = [IntPtr]$hit.Current.NativeWindowHandle
  $prot = Test-ProtectedWindow $nh; if ($prot) { return $prot }
  $gr = Test-GrantWindow $nh $p $t.hwnd; if ($gr) { return $gr }
  $fg = [FsAtgWin32]::GetForegroundWindow()
  $prot = Test-ProtectedWindow $fg; if ($prot) { return $prot }
  $gr = Test-GrantWindow $fg $p; if ($gr) { return $gr }
  if ($null -ne $p.grantZone) {
    if ($null -eq $meta.x -or $null -eq $meta.y) {
      return @{ ok = $false; blocked = $true; error = 'Action UIA refusée : coordonnées du contrôle indisponibles pour vérifier la zone bornée.' }
    }
    $ze = Test-ZonePoint ([int]$meta.x) ([int]$meta.y) $p; if ($ze) { return $ze }
  }
  $method = ''
  if ($p.useInvoke) {
    $pat = $null
    try { if ($hit.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pat) -and $pat) { $pat.Invoke(); $method = 'InvokePattern' } } catch {}
  }
  if (-not $method) {
    if ($null -eq $meta.x -or $null -eq $meta.y) { return @{ ok = $false; error = 'Contrôle sans InvokePattern ni rectangle cliquable.' } }
    $pe = Test-PointAllowed ([int]$meta.x) ([int]$meta.y) $p; if ($pe) { return $pe }
    [void][FsAtgWin32]::SetCursorPos([int]$meta.x, [int]$meta.y)
    Start-Sleep -Milliseconds 25
    [FsAtgWin32]::mouse_event(0x0002, 0, 0, 0, [IntPtr]::Zero)
    Start-Sleep -Milliseconds 20
    [FsAtgWin32]::mouse_event(0x0004, 0, 0, 0, [IntPtr]::Zero)
    $method = 'mouse_click'
  }
  return @{ ok = $true; action = 'ui_click'; method = $method; matched = $meta }
}

function Invoke-UiSetValue($p) {
  $t = Resolve-TargetHwnd $p
  $prot = Test-ProtectedWindow $t.hwnd; if ($prot) { return $prot }
  $gr = Test-GrantWindow $t.hwnd $p; if ($gr) { return $gr }
  $rootEl = if ($t.hwnd -ne [IntPtr]::Zero) { try { [System.Windows.Automation.AutomationElement]::FromHandle($t.hwnd) } catch { $null } } else { $null }
  if (-not $rootEl) { return @{ ok = $false; error = 'Fenêtre cible UIA introuvable.' } }
  $found = Find-UiaControl $rootEl $p
  if (-not $found) { return @{ ok = $false; error = "Champ UIA introuvable (name='$($p.targetName)', automationId='$($p.targetId)')." } }
  $hit = $found.el; $meta = $found.meta
  $nh = [IntPtr]$hit.Current.NativeWindowHandle
  $prot = Test-ProtectedWindow $nh; if ($prot) { return $prot }
  $gr = Test-GrantWindow $nh $p $t.hwnd; if ($gr) { return $gr }
  if ($null -ne $p.grantZone) {
    if ($null -eq $meta.x -or $null -eq $meta.y) {
      return @{ ok = $false; blocked = $true; error = 'Saisie UIA refusée : coordonnées du champ indisponibles pour vérifier la zone bornée.' }
    }
    $ze = Test-ZonePoint ([int]$meta.x) ([int]$meta.y) $p; if ($ze) { return $ze }
  }
  $method = ''
  $vPat = $null
  try {
    if ($hit.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vPat) -and $vPat -and (-not $vPat.Current.IsReadOnly)) {
      $vPat.SetValue([string]$p.value); $method = 'ValuePattern'
    }
  } catch {}
  if (-not $method) {
    try { $hit.SetFocus() } catch {}
    Start-Sleep -Milliseconds 30
    $fg = [FsAtgWin32]::GetForegroundWindow()
    $prot = Test-ProtectedWindow $fg; if ($prot) { return $prot }
    $gr = Test-GrantWindow $fg $p; if ($gr) { return $gr }
    [void][FsAtgWin32]::SendVkCombo(@(0x11, 0x41))
    Start-Sleep -Milliseconds 20
    [void][FsAtgWin32]::TypeUnicode([string]$p.value)
    $method = 'focus_type'
  }
  return @{ ok = $true; action = 'ui_set_value'; method = $method; length = ([string]$p.value).Length; matched = $meta }
}

function Invoke-MouseAction($p) {
  if ($null -ne $p.x -and $null -ne $p.y) {
    $pe = Test-PointAllowed ([int]$p.x) ([int]$p.y) $p; if ($pe) { return $pe }
    [void][FsAtgWin32]::SetCursorPos([int]$p.x, [int]$p.y)
    Start-Sleep -Milliseconds 25
  } else {
    $cur = [System.Windows.Forms.Cursor]::Position
    $pe = Test-PointAllowed $cur.X $cur.Y $p; if ($pe) { return $pe }
  }
  if ([string]$p.act -ne 'mouse_move') {
    $fg = [FsAtgWin32]::GetForegroundWindow()
    $prot = Test-ProtectedWindow $fg; if ($prot) { return $prot }
    $gr = Test-GrantWindow $fg $p; if ($gr) { return $gr }
  }
  switch ([string]$p.act) {
    'click' { [FsAtgWin32]::mouse_event(0x0002,0,0,0,[IntPtr]::Zero); Start-Sleep -Milliseconds 20; [FsAtgWin32]::mouse_event(0x0004,0,0,0,[IntPtr]::Zero) }
    'double_click' { [FsAtgWin32]::mouse_event(0x0002,0,0,0,[IntPtr]::Zero); [FsAtgWin32]::mouse_event(0x0004,0,0,0,[IntPtr]::Zero); Start-Sleep -Milliseconds 60; [FsAtgWin32]::mouse_event(0x0002,0,0,0,[IntPtr]::Zero); [FsAtgWin32]::mouse_event(0x0004,0,0,0,[IntPtr]::Zero) }
    'right_click' { [FsAtgWin32]::mouse_event(0x0008,0,0,0,[IntPtr]::Zero); Start-Sleep -Milliseconds 20; [FsAtgWin32]::mouse_event(0x0010,0,0,0,[IntPtr]::Zero) }
  }
  $fp = [System.Windows.Forms.Cursor]::Position
  return @{ ok = $true; action = [string]$p.act; cursor = @{ x = $fp.X; y = $fp.Y } }
}

function Invoke-Drag($p) {
  $fg = [FsAtgWin32]::GetForegroundWindow()
  $prot = Test-ProtectedWindow $fg; if ($prot) { return $prot }
  $gr = Test-GrantWindow $fg $p; if ($gr) { return $gr }
  $pe1 = Test-PointAllowed ([int]$p.x) ([int]$p.y) $p; if ($pe1) { return $pe1 }
  $pe2 = Test-PointAllowed ([int]$p.toX) ([int]$p.toY) $p; if ($pe2) { return $pe2 }
  [void][FsAtgWin32]::SetCursorPos([int]$p.x, [int]$p.y)
  Start-Sleep -Milliseconds 40
  [FsAtgWin32]::mouse_event(0x0002,0,0,0,[IntPtr]::Zero)
  try {
    for ($i = 1; $i -le 12; $i++) {
      $cx = [int]($p.x + (($p.toX - $p.x) * $i / 12))
      $cy = [int]($p.y + (($p.toY - $p.y) * $i / 12))
      $peStep = Test-PointAllowed $cx $cy $p; if ($peStep) { return $peStep }
      [void][FsAtgWin32]::SetCursorPos($cx, $cy)
      Start-Sleep -Milliseconds 12
    }
  } finally {
    [FsAtgWin32]::mouse_event(0x0004,0,0,0,[IntPtr]::Zero)
  }
  return @{ ok = $true; action = 'drag'; from = @{ x = $p.x; y = $p.y }; to = @{ x = $p.toX; y = $p.toY } }
}

function Invoke-Scroll($p) {
  $fg = [FsAtgWin32]::GetForegroundWindow()
  $prot = Test-ProtectedWindow $fg; if ($prot) { return $prot }
  $gr = Test-GrantWindow $fg $p; if ($gr) { return $gr }
  if ($null -ne $p.x -and $null -ne $p.y) {
    $pe = Test-PointAllowed ([int]$p.x) ([int]$p.y) $p; if ($pe) { return $pe }
    [void][FsAtgWin32]::SetCursorPos([int]$p.x, [int]$p.y)
    Start-Sleep -Milliseconds 20
  } else {
    $cur = [System.Windows.Forms.Cursor]::Position
    $pe = Test-PointAllowed $cur.X $cur.Y $p; if ($pe) { return $pe }
  }
  [FsAtgWin32]::mouse_event(0x0800, 0, 0, [int]$p.deltaY, [IntPtr]::Zero)
  return @{ ok = $true; action = 'scroll'; deltaY = [int]$p.deltaY }
}

function Invoke-TypeText($p) {
  $fg = [FsAtgWin32]::GetForegroundWindow()
  $prot = Test-ProtectedWindow $fg; if ($prot) { return $prot }
  $gr = Test-GrantWindow $fg $p; if ($gr) { return $gr }
  $sent = [FsAtgWin32]::TypeUnicode([string]$p.text)
  return @{ ok = $true; action = 'type'; length = ([string]$p.text).Length; events = $sent }
}

function Invoke-SendKeys($p) {
  $fg = [FsAtgWin32]::GetForegroundWindow()
  $prot = Test-ProtectedWindow $fg; if ($prot) { return $prot }
  $gr = Test-GrantWindow $fg $p; if ($gr) { return $gr }
  $vks = New-Object System.Collections.Generic.List[int]
  foreach ($v in @($p.vks)) { if ($v) { [void]$vks.Add([int]$v) } }
  foreach ($ch in @($p.fallbackChars)) {
    if ($ch) { $vk = [FsAtgWin32]::LookupVk(([string]$ch)[0]); if ($vk -gt 0) { [void]$vks.Add([int]$vk) } }
  }
  if ($vks.Count -eq 0) { return @{ ok = $false; error = "Aucune touche valide pour '$($p.raw)'." } }
  $sent = [FsAtgWin32]::SendVkCombo($vks.ToArray())
  return @{ ok = $true; action = [string]$p.act; key = [string]$p.raw; events = $sent }
}

function Invoke-ClipboardGet($p) {
  $fg = [FsAtgWin32]::GetForegroundWindow()
  $prot = Test-ProtectedWindow $fg; if ($prot) { return $prot }
  $gr = Test-GrantWindow $fg $p; if ($gr) { return $gr }
  $txt = Get-Clipboard -Raw -ErrorAction SilentlyContinue
  return @{ ok = $true; action = 'clipboard_get'; text = [string]$txt }
}

function Invoke-ClipboardSet($p) {
  $fg = [FsAtgWin32]::GetForegroundWindow()
  $prot = Test-ProtectedWindow $fg; if ($prot) { return $prot }
  $gr = Test-GrantWindow $fg $p; if ($gr) { return $gr }
  Set-Clipboard -Value ([string]$p.text)
  return @{ ok = $true; action = 'clipboard_set'; length = ([string]$p.text).Length }
}

function Invoke-OcrScreen($p) {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
  $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
  $null = [Windows.Media.Ocr.OcrEngine, Windows.Media.Ocr, ContentType=WindowsRuntime]
  $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  })[0]
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  if (-not $engine) { return @{ ok = $false; error = 'Moteur OCR Windows indisponible.' } }
  $t1 = $asTaskGeneric.MakeGenericMethod([Windows.Storage.StorageFile]).Invoke($null, @([Windows.Storage.StorageFile]::GetFileFromPathAsync([string]$p.path))); $t1.Wait()
  $t2 = $asTaskGeneric.MakeGenericMethod([Windows.Storage.Streams.IRandomAccessStream]).Invoke($null, @($t1.Result.OpenAsync([Windows.Storage.FileAccessMode]::Read))); $t2.Wait()
  $stream = $t2.Result
  $t3 = $asTaskGeneric.MakeGenericMethod([Windows.Graphics.Imaging.BitmapDecoder]).Invoke($null, @([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream))); $t3.Wait()
  $t4 = $asTaskGeneric.MakeGenericMethod([Windows.Graphics.Imaging.SoftwareBitmap]).Invoke($null, @($t3.Result.GetSoftwareBitmapAsync())); $t4.Wait()
  $softBmp = $t4.Result
  $t5 = $asTaskGeneric.MakeGenericMethod([Windows.Media.Ocr.OcrResult]).Invoke($null, @($engine.RecognizeAsync($softBmp))); $t5.Wait()
  $ocrRes = $t5.Result
  $lines = New-Object System.Collections.ArrayList
  foreach ($ln in $ocrRes.Lines) {
    $minX = 999999; $minY = 999999; $maxX = 0; $maxY = 0
    foreach ($w in @($ln.Words)) {
      $r = $w.BoundingRect
      if ($r.X -lt $minX) { $minX = $r.X }; if ($r.Y -lt $minY) { $minY = $r.Y }
      if (($r.X + $r.Width) -gt $maxX) { $maxX = $r.X + $r.Width }; if (($r.Y + $r.Height) -gt $maxY) { $maxY = $r.Y + $r.Height }
    }
    $cx = if ($maxX -gt $minX) { [int][math]::Round(($minX + $maxX) / 2.0) + [int]$p.originX } else { $null }
    $cy = if ($maxY -gt $minY) { [int][math]::Round(($minY + $maxY) / 2.0) + [int]$p.originY } else { $null }
    [void]$lines.Add(@{ text = [string]$ln.Text; x = $cx; y = $cy })
  }
  try { $softBmp.Dispose() } catch {}
  try { $stream.Dispose() } catch {}
  return @{ ok = $true; action = 'ocr_screen'; text = [string]$ocrRes.Text; lineCount = $lines.Count; lines = $lines.ToArray(); screenshotPath = [string]$p.path }
}

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  if (-not $line.Trim()) { continue }
  $reqId = ''
  try {
    $req = $line | ConvertFrom-Json
    $reqId = [string]$req.id
    $op = [string]$req.op
    $p = $req.p
    $res = switch ($op) {
      'screen_info'   { Invoke-ScreenInfo }
      'windows'       { Invoke-WindowsList $p }
      'screenshot'    { Invoke-Screenshot $p }
      'focus_window'  { Invoke-FocusWindow $p }
      'ui_tree'       { Invoke-UiTree $p }
      'ui_click'      { Invoke-UiClick $p }
      'ui_set_value'  { Invoke-UiSetValue $p }
      'mouse'         { Invoke-MouseAction $p }
      'drag'          { Invoke-Drag $p }
      'scroll'        { Invoke-Scroll $p }
      'type'          { Invoke-TypeText $p }
      'keys'          { Invoke-SendKeys $p }
      'clipboard_get' { Invoke-ClipboardGet $p }
      'clipboard_set' { Invoke-ClipboardSet $p }
      'ocr_screen'    { Invoke-OcrScreen $p }
      default         { @{ ok = $false; error = "Operation worker inconnue : $op" } }
    }
    $json = $res | ConvertTo-Json -Compress -Depth 6
    [Console]::Out.WriteLine("__FSATG_RES__:$($reqId):$json")
    [Console]::Out.Flush()
  } catch {
    $errJson = (@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress)
    [Console]::Out.WriteLine("__FSATG_RES__:$($reqId):$errJson")
    [Console]::Out.Flush()
  }
}
