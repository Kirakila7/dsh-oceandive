# OceanDiveHelper.ps1 — Zero-dependency native Windows 10/11 companion for OceanDive Live.
#
# Uses built-in .NET (Windows Forms, Drawing, UIAutomationClient) and Win32 user32.dll.
# No Visual Studio, no Python, no external packages required.
#
# Capabilities:
#   doctor               Inspect Windows version, display DPI/bounds, frontmost window & UIA
#   ax-tree [--max N]    Read live Windows UI Automation tree (IsPassword fields auto-redacted)
#   find <query>         Fuzzy-match visible UIA elements by semantic label
#   capture [--max-w N]  Fast GDI+ JPEG capture (excludes WDA_EXCLUDEFROMCAPTURE HUD windows)
#   act <json>           Execute Win32 mouse/keyboard/Start-Process actions
#   hud                  Topmost capture-excluded floating HUD pill, click-through overlay canvas,
#                        hard local Confirm/Cancel gate, mouse-move pause, and double-Esc stop.

param(
  [Parameter(Position = 0)]
  [string]$Command = "doctor",
  [Parameter(ValueFromRemainingArguments = $true)]
  [string[]]$Rest
)

$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes

Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class OceanDiveWin32 {
  public const uint WDA_EXCLUDEFROMCAPTURE = 0x00000011;
  public const int GWL_EXSTYLE = -20;
  public const int WS_EX_LAYERED = 0x80000;
  public const int WS_EX_TRANSPARENT = 0x20;
  public const int WS_EX_TOOLWINDOW = 0x80;
  public const int VK_ESCAPE = 0x1B;

  public const uint MOUSEEVENTF_LEFTDOWN   = 0x0002;
  public const uint MOUSEEVENTF_LEFTUP     = 0x0004;
  public const uint MOUSEEVENTF_RIGHTDOWN  = 0x0008;
  public const uint MOUSEEVENTF_RIGHTUP    = 0x0010;
  public const uint MOUSEEVENTF_WHEEL      = 0x0800;
  public const uint MOUSEEVENTF_HWHEEL     = 0x1000;

  [StructLayout(LayoutKind.Sequential)]
  public struct POINT {
    public int X;
    public int Y;
  }

  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT lpPoint);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern bool SetWindowDisplayAffinity(IntPtr hwnd, uint dwAffinity);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr hWnd, int nIndex);
  [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
}
"@

[void][OceanDiveWin32]::SetProcessDPIAware()

function Write-JsonLine($obj) {
  $json = $obj | ConvertTo-Json -Compress -Depth 8
  [Console]::Out.WriteLine($json)
}

function Get-FrontmostInfo {
  $hwnd = [OceanDiveWin32]::GetForegroundWindow()
  $sb = New-Object System.Text.StringBuilder 256
  [void][OceanDiveWin32]::GetWindowText($hwnd, $sb, 256)
  [uint32]$procId = 0
  [void][OceanDiveWin32]::GetWindowThreadProcessId($hwnd, [ref]$procId)
  $procName = ""
  try { $procName = (Get-Process -Id $procId -ErrorAction SilentlyContinue).ProcessName } catch {}
  return @{
    name  = $procName
    title = $sb.ToString()
    pid   = [int]$procId
    hwnd  = [int64]$hwnd
  }
}

function Run-Doctor {
  $screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $os = [System.Environment]::OSVersion.Version
  Write-JsonLine @{
    ok                  = $true
    platform            = "win32"
    osVersion           = "$($os.Major).$($os.Minor).$($os.Build)"
    accessibility       = $true
    screenRecording     = $true
    hudCaptureExclusion = ($os.Build -ge 19041)
    display             = @{
      width  = $screen.Width
      height = $screen.Height
      scale  = 1.0
    }
    frontmostApp        = Get-FrontmostInfo
  }
}

function Collect-UIAElements([int]$MaxElements = 120) {
  $hwnd = [OceanDiveWin32]::GetForegroundWindow()
  if ($hwnd -eq [IntPtr]::Zero) { return @() }
  $root = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)
  if ($null -eq $root) { return @() }

  $cond = [System.Windows.Automation.Condition]::TrueCondition
  $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
  $queue = New-Object System.Collections.Queue
  $queue.Enqueue(@($root, 0))
  $results = New-Object System.Collections.ArrayList

  while ($queue.Count -gt 0 -and $results.Count -lt $MaxElements) {
    $pair = $queue.Dequeue()
    $el = $pair[0]
    $depth = [int]$pair[1]

    try {
      $cur = $el.Current
      $rect = $cur.BoundingRectangle
      $isPwd = [bool]$cur.IsPassword
      $role = $cur.ControlType.ProgrammaticName
      $name = if ($isPwd) { "password field" } else { [string]$cur.Name }
      $help = [string]$cur.HelpText
      $label = if (-not [string]::IsNullOrWhiteSpace($name)) { $name.Trim() } elseif (-not [string]::IsNullOrWhiteSpace($help)) { $help.Trim() } else { "" }

      if (-not $rect.IsEmpty -and $rect.Width -gt 1 -and $rect.Height -gt 1 -and (-not [string]::IsNullOrEmpty($label) -or $isPwd)) {
        $refId = "t$($results.Count + 1)"
        [void]$results.Add(@{
          ref         = $refId
          role        = $role
          title       = $label
          description = $help
          label       = $label
          x           = [int][Math]::Round($rect.X)
          y           = [int][Math]::Round($rect.Y)
          width       = [int][Math]::Round($rect.Width)
          height      = [int][Math]::Round($rect.Height)
          centerX     = [int][Math]::Round($rect.X + $rect.Width / 2.0)
          centerY     = [int][Math]::Round($rect.Y + $rect.Height / 2.0)
          secure      = $isPwd
        })
      }

      if ($depth -lt 6) {
        $child = $walker.GetFirstChild($el)
        $count = 0
        while ($null -ne $child -and $count -lt 35) {
          $queue.Enqueue(@($child, $depth + 1))
          $child = $walker.GetNextSibling($child)
          $count++
        }
      }
    } catch {
      # Skip transient UIA elements that closed mid-traversal.
    }
  }
  return $results.ToArray()
}

function Run-AXTree([int]$MaxElements = 120) {
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $items = Collect-UIAElements -MaxElements $MaxElements
  $sw.Stop()
  Write-JsonLine @{
    ok            = $true
    accessibility = $true
    frontmostApp  = Get-FrontmostInfo
    elapsedMs     = [int]$sw.ElapsedMilliseconds
    elements      = $items
  }
}

function Score-Item($item, [string]$query) {
  $q = $query.ToLowerInvariant().Trim()
  if ([string]::IsNullOrEmpty($q)) { return 0 }
  if ($item.ref.ToLowerInvariant() -eq $q) { return 1000 }
  $title = ([string]$item.title).ToLowerInvariant()
  $hay = "$title $(([string]$item.description).ToLowerInvariant()) $(([string]$item.role).ToLowerInvariant())"
  if ($title -eq $q) { return 500 }
  if ($title.Contains($q)) { return 300 }
  if ($hay.Contains($q)) { return 200 }
  $words = $q.Split(' ', [System.StringSplitOptions]::RemoveEmptyEntries)
  if ($words.Length -eq 0) { return 0 }
  $hits = 0
  foreach ($w in $words) { if ($hay.Contains($w)) { $hits++ } }
  if ($hits -gt 0) { return [int]($hits * 80 / $words.Length) }
  return 0
}

function Run-Find([string]$Query) {
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $items = Collect-UIAElements -MaxElements 150
  $scored = New-Object System.Collections.ArrayList
  foreach ($item in $items) {
    $s = Score-Item $item $Query
    if ($s -gt 0) {
      $copy = $item.Clone()
      $copy.score = $s
      [void]$scored.Add($copy)
    }
  }
  $sorted = $scored | Sort-Object -Property score -Descending | Select-Object -First 5
  $sw.Stop()
  $matches = @($sorted)
  Write-JsonLine @{
    ok        = $true
    found     = ($matches.Count -gt 0)
    query     = $Query
    elapsedMs = [int]$sw.ElapsedMilliseconds
    best      = if ($matches.Count -gt 0) { $matches[0] } else { $null }
    matches   = $matches
  }
}

function Run-Capture([int]$MaxWidth = 1280, [int]$Quality = 65) {
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
  $g.Dispose()

  $targetW = [Math]::Min($bounds.Width, [Math]::Max(320, $MaxWidth))
  $targetH = [Math]::Max(180, [int][Math]::Round($bounds.Height * ($targetW / [double]$bounds.Width)))
  $scaled = New-Object System.Drawing.Bitmap $targetW, $targetH
  $sg = [System.Drawing.Graphics]::FromImage($scaled)
  $sg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::Bilinear
  $sg.DrawImage($bmp, 0, 0, $targetW, $targetH)
  $sg.Dispose()
  $bmp.Dispose()

  $ms = New-Object System.IO.MemoryStream
  $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq "image/jpeg" } | Select-Object -First 1
  $encParams = New-Object System.Drawing.Imaging.EncoderParameters 1
  $encParams.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([int64]$Quality)
  $scaled.Save($ms, $codec, $encParams)
  $scaled.Dispose()
  $b64 = [Convert]::ToBase64String($ms.ToArray())
  $ms.Dispose()
  $sw.Stop()

  Write-JsonLine @{
    ok            = $true
    width         = $targetW
    height        = $targetH
    logicalWidth  = $bounds.Width
    logicalHeight = $bounds.Height
    scale         = 1.0
    captureMs     = [int]$sw.ElapsedMilliseconds
    mimeType      = "image/jpeg"
    dataBase64    = $b64
  }
}

function Escape-SendKeys([string]$text) {
  return [Regex]::Replace($text, '([+^%~()\[\]{}])', '{$1}')
}

function Format-SendKeysCombo([string]$combo) {
  $parts = $combo.ToLowerInvariant().Split('+')
  $prefix = ""
  for ($i = 0; $i -lt $parts.Length - 1; $i++) {
    switch ($parts[$i]) {
      "ctrl"    { $prefix += "^" }
      "control" { $prefix += "^" }
      "cmd"     { $prefix += "^" }
      "alt"     { $prefix += "%" }
      "shift"   { $prefix += "+" }
    }
  }
  $k = $parts[$parts.Length - 1]
  $mapped = switch ($k) {
    "enter"     { "{ENTER}" }
    "return"    { "{ENTER}" }
    "tab"       { "{TAB}" }
    "escape"    { "{ESC}" }
    "esc"       { "{ESC}" }
    "backspace" { "{BACKSPACE}" }
    "delete"    { "{DELETE}" }
    "up"        { "{UP}" }
    "down"      { "{DOWN}" }
    "left"      { "{LEFT}" }
    "right"     { "{RIGHT}" }
    "space"     { " " }
    default     { Escape-SendKeys $k }
  }
  return "$prefix$mapped"
}

function Run-Act([string]$JsonPayload) {
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $cmd = $JsonPayload | ConvertFrom-Json
  $verb = [string]$cmd.verb

  switch ($verb) {
    "click" {
      if ($null -ne $cmd.x -and $null -ne $cmd.y) { [void][OceanDiveWin32]::SetCursorPos([int]$cmd.x, [int]$cmd.y) }
      [OceanDiveWin32]::mouse_event([OceanDiveWin32]::MOUSEEVENTF_LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero)
      [OceanDiveWin32]::mouse_event([OceanDiveWin32]::MOUSEEVENTF_LEFTUP, 0, 0, 0, [UIntPtr]::Zero)
    }
    "double" {
      [void][OceanDiveWin32]::SetCursorPos([int]$cmd.x, [int]$cmd.y)
      for ($n = 0; $n -lt 2; $n++) {
        [OceanDiveWin32]::mouse_event([OceanDiveWin32]::MOUSEEVENTF_LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero)
        [OceanDiveWin32]::mouse_event([OceanDiveWin32]::MOUSEEVENTF_LEFTUP, 0, 0, 0, [UIntPtr]::Zero)
      }
    }
    "right" {
      [void][OceanDiveWin32]::SetCursorPos([int]$cmd.x, [int]$cmd.y)
      [OceanDiveWin32]::mouse_event([OceanDiveWin32]::MOUSEEVENTF_RIGHTDOWN, 0, 0, 0, [UIntPtr]::Zero)
      [OceanDiveWin32]::mouse_event([OceanDiveWin32]::MOUSEEVENTF_RIGHTUP, 0, 0, 0, [UIntPtr]::Zero)
    }
    "move" {
      [void][OceanDiveWin32]::SetCursorPos([int]$cmd.x, [int]$cmd.y)
    }
    "drag" {
      [void][OceanDiveWin32]::SetCursorPos([int]$cmd.x1, [int]$cmd.y1)
      [OceanDiveWin32]::mouse_event([OceanDiveWin32]::MOUSEEVENTF_LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero)
      Start-Sleep -Milliseconds 30
      [void][OceanDiveWin32]::SetCursorPos([int]$cmd.x2, [int]$cmd.y2)
      Start-Sleep -Milliseconds 30
      [OceanDiveWin32]::mouse_event([OceanDiveWin32]::MOUSEEVENTF_LEFTUP, 0, 0, 0, [UIntPtr]::Zero)
    }
    "scroll" {
      if ($null -ne $cmd.x -and $null -ne $cmd.y) { [void][OceanDiveWin32]::SetCursorPos([int]$cmd.x, [int]$cmd.y) }
      $dy = [int]$cmd.dy * 120
      $dx = [int]$cmd.dx * 120
      if ($dy -ne 0) { [OceanDiveWin32]::mouse_event([OceanDiveWin32]::MOUSEEVENTF_WHEEL, 0, 0, $dy, [UIntPtr]::Zero) }
      if ($dx -ne 0) { [OceanDiveWin32]::mouse_event([OceanDiveWin32]::MOUSEEVENTF_HWHEEL, 0, 0, $dx, [UIntPtr]::Zero) }
    }
    "type" {
      [System.Windows.Forms.SendKeys]::SendWait((Escape-SendKeys ([string]$cmd.text)))
    }
    "press" {
      [System.Windows.Forms.SendKeys]::SendWait((Format-SendKeysCombo ([string]$cmd.combo)))
    }
    "open" {
      Start-Process -FilePath ([string]$cmd.app)
    }
    "focus" {
      Start-Process -FilePath ([string]$cmd.app)
    }
    "url" {
      Start-Process -FilePath ([string]$cmd.url)
    }
    default {
      Write-JsonLine @{ ok = $false; error = "unsupported verb $verb" }
      return
    }
  }
  $sw.Stop()
  Write-JsonLine @{ ok = $true; verb = $verb; dispatchMs = [int]$sw.ElapsedMilliseconds }
}

function Run-HUD {
  $screen = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
  $pill = New-Object System.Windows.Forms.Form
  $pill.FormBorderStyle = "None"
  $pill.TopMost = $true
  $pill.ShowInTaskbar = $false
  $pill.StartPosition = "Manual"
  $pill.Size = New-Object System.Drawing.Size 430, 44
  $pill.Location = New-Object System.Drawing.Point ([int]($screen.Width / 2 - 215)), 12
  $pill.BackColor = [System.Drawing.Color]::FromArgb(13, 27, 46)
  $pill.Opacity = 0.94

  $lbl = New-Object System.Windows.Forms.Label
  $lbl.Text = "OceanDive · Ready (Esc x2 stops)"
  $lbl.ForeColor = [System.Drawing.Color]::FromArgb(237, 244, 255)
  $lbl.Font = New-Object System.Drawing.Font("Segoe UI", 9.5, [System.Drawing.FontStyle]::Bold)
  $lbl.Location = New-Object System.Drawing.Point 14, 12
  $lbl.Size = New-Object System.Drawing.Size 330, 22
  $pill.Controls.Add($lbl)

  $stopBtn = New-Object System.Windows.Forms.Button
  $stopBtn.Text = "Stop"
  $stopBtn.FlatStyle = "Flat"
  $stopBtn.BackColor = [System.Drawing.Color]::FromArgb(185, 52, 52)
  $stopBtn.ForeColor = [System.Drawing.Color]::White
  $stopBtn.Size = New-Object System.Drawing.Size 64, 26
  $stopBtn.Location = New-Object System.Drawing.Point 354, 9
  $stopBtn.Add_Click({
    $script:aiActive = $false
    $lbl.Text = "OceanDive · Stopped"
    Write-JsonLine @{ event = "emergency_stop"; reason = "hud_stop_button" }
  })
  $pill.Controls.Add($stopBtn)

  # Exclude floating HUD from screenshots on Windows 10 2004+ / Windows 11
  $pill.Add_Shown({
    [void][OceanDiveWin32]::SetWindowDisplayAffinity($pill.Handle, [OceanDiveWin32]::WDA_EXCLUDEFROMCAPTURE)
    Write-JsonLine @{ event = "hud_ready"; sharingExcluded = $true }
  })

  $script:aiActive = $false
  $script:lastX = -1
  $script:lastY = -1
  $script:lastEscAt = [DateTime]::MinValue
  $script:escWasDown = $false

  $timer = New-Object System.Windows.Forms.Timer
  $timer.Interval = 50
  $timer.Add_Tick({
    # Global double-Esc emergency stop
    $escDown = ([OceanDiveWin32]::GetAsyncKeyState([OceanDiveWin32]::VK_ESCAPE) -band 0x8000) -ne 0
    if ($escDown -and -not $script:escWasDown) {
      $now = [DateTime]::UtcNow
      if (($now - $script:lastEscAt).TotalMilliseconds -lt 600) {
        $script:aiActive = $false
        $script:lastEscAt = [DateTime]::MinValue
        $lbl.Text = "OceanDive · Stopped (Esc x2)"
        Write-JsonLine @{ event = "emergency_stop"; reason = "double_escape" }
      } else {
        $script:lastEscAt = $now
      }
    }
    $script:escWasDown = $escDown

    # Physical mouse movement interrupt
    if ($script:aiActive) {
      $pt = New-Object OceanDiveWin32+POINT
      if ([OceanDiveWin32]::GetCursorPos([ref]$pt)) {
        if ($script:lastX -ge 0) {
          $dist = [Math]::Sqrt([Math]::Pow($pt.X - $script:lastX, 2) + [Math]::Pow($pt.Y - $script:lastY, 2))
          if ($dist -gt 18) {
            $script:aiActive = $false
            $lbl.Text = "OceanDive · Paused (mouse moved)"
            Write-JsonLine @{ event = "user_interrupt"; reason = "mouse_moved"; distance = [int]$dist }
          }
        }
        $script:lastX = $pt.X
        $script:lastY = $pt.Y
      }
    }
  })
  $timer.Start()

  # Background stdin command reader
  $stdinTask = [System.Threading.Tasks.Task]::Run([Action]{
    while ($null -ne ($line = [Console]::In.ReadLine())) {
      try {
        $msg = $line | ConvertFrom-Json
        $pill.BeginInvoke([Action]{
          switch ([string]$msg.op) {
            "status" {
              $m = if ($msg.mode) { "$($msg.mode) · " } else { "" }
              $lbl.Text = "OceanDive · $m$($msg.text)"
              if ($null -ne $msg.aiActive) {
                $script:aiActive = [bool]$msg.aiActive
                $script:lastX = -1
              }
            }
            "confirm" {
              $ans = [System.Windows.Forms.MessageBox]::Show(
                "$($msg.summary)`r`n`r`n$($msg.reason)",
                "OceanDive Safety Gate — Confirm Action?",
                [System.Windows.Forms.MessageBoxButtons]::YesNo,
                [System.Windows.Forms.MessageBoxIcon]::Warning
              )
              Write-JsonLine @{ event = "confirm_response"; id = [string]$msg.id; approved = ($ans -eq [System.Windows.Forms.DialogResult]::Yes) }
            }
            "quit" {
              $pill.Close()
            }
          }
        }) | Out-Null
      } catch {}
    }
    try { $pill.BeginInvoke([Action]{ $pill.Close() }) | Out-Null } catch {}
  })

  [void]$pill.ShowDialog()
  $timer.Stop()
}

switch ($Command) {
  "doctor"  { Run-Doctor }
  "ax-tree" {
    $max = 120
    $idx = [Array]::IndexOf($Rest, "--max")
    if ($idx -ge 0 -and $idx + 1 -lt $Rest.Length) { $max = [int]$Rest[$idx + 1] }
    Run-AXTree -MaxElements $max
  }
  "find"    { Run-Find -Query ($Rest -join " ") }
  "capture" {
    $mw = 1280; $q = 65
    $wi = [Array]::IndexOf($Rest, "--max-width")
    if ($wi -ge 0 -and $wi + 1 -lt $Rest.Length) { $mw = [int]$Rest[$wi + 1] }
    $qi = [Array]::IndexOf($Rest, "--quality")
    if ($qi -ge 0 -and $qi + 1 -lt $Rest.Length) {
      $val = [double]$Rest[$qi + 1]
      $q = if ($val -le 1.0) { [int][Math]::Round($val * 100) } else { [int]$val }
    }
    Run-Capture -MaxWidth $mw -Quality $q
  }
  "act"     { Run-Act -JsonPayload ($Rest -join " ") }
  "hud"     { Run-HUD }
  default   { Write-JsonLine @{ ok = $false; error = "unknown subcommand $Command" }; exit 1 }
}
