<#
  Regenerates the PNG app icons in assets/ using System.Drawing (built into Windows).
  Usage: powershell -ExecutionPolicy Bypass -File tools/make-icons.ps1
#>
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$assets = Join-Path (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)) 'assets'

function New-Icon([int]$size, [string]$name, [bool]$fullBleed, [double]$pawScale) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)
  $teal = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#0f6b5c'))
  $white = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)

  if ($fullBleed) {
    $g.FillRectangle($teal, 0, 0, $size, $size)
  } else {
    $r = [single]($size * 0.22)
    $d = 2 * $r
    $bg = New-Object System.Drawing.Drawing2D.GraphicsPath
    $bg.AddArc(0, 0, $d, $d, 180, 90)
    $bg.AddArc($size - $d, 0, $d, $d, 270, 90)
    $bg.AddArc($size - $d, $size - $d, $d, $d, 0, 90)
    $bg.AddArc(0, $size - $d, $d, $d, 90, 90)
    $bg.CloseFigure()
    $g.FillPath($teal, $bg)
  }

  $s = $size / 24.0 * $pawScale
  $cx = $size / 2.0
  $cy = $size / 2.0
  function P([double]$x, [double]$y) { New-Object System.Drawing.PointF ([single]($cx + ($x - 12) * $s)), ([single]($cy + ($y - 11.4) * $s)) }

  foreach ($e in @(@(6, 9), @(10, 5.5), @(14, 5.5), @(18, 9))) {
    $p = P ($e[0] - 2.2) ($e[1] - 2.8)
    $g.FillEllipse($white, $p.X, $p.Y, [single](4.4 * $s), [single](5.6 * $s))
  }

  $pad = New-Object System.Drawing.Drawing2D.GraphicsPath
  $pad.AddBezier((P 12 11), (P 8.7 11), (P 6 14.6), (P 6 17.2))
  $pad.AddBezier((P 6 17.2), (P 6 19), (P 7.4 20), (P 9 20))
  $pad.AddBezier((P 9 20), (P 10.2 20), (P 11 19.4), (P 12 19.4))
  $pad.AddBezier((P 12 19.4), (P 13 19.4), (P 13.8 20), (P 15 20))
  $pad.AddBezier((P 15 20), (P 16.6 20), (P 18 19), (P 18 17.2))
  $pad.AddBezier((P 18 17.2), (P 18 14.6), (P 15.3 11), (P 12 11))
  $pad.CloseFigure()
  $g.FillPath($white, $pad)

  $out = Join-Path $assets $name
  $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose()
  $bmp.Dispose()
  Write-Host "Wrote $out"
}

New-Icon 192 'icon-192.png' $false 0.62
New-Icon 512 'icon-512.png' $false 0.62
New-Icon 512 'icon-maskable-512.png' $true 0.48
New-Icon 180 'icon-180.png' $true 0.58
