<#
  Regenerates the PNG app icons in assets/ using System.Drawing (built into Windows).
  Draws Blue Star's faceted navy star on white (same art as assets/icon.svg).
  Usage: powershell -ExecutionPolicy Bypass -File tools/make-icons.ps1
#>
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$assets = Join-Path (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)) 'assets'

# Keep in sync with assets/icon.svg and the 'brand' icon in src/ui/icons.js.
$dark = '#0b1640'   # right-hand facet of each point
$light = '#1f3166'  # left-hand facet of each point
$edge = '#08102e'   # outline
$innerRatio = 0.4   # inner corners sit at 40% of the point radius

function New-Icon([int]$size, [string]$name, [bool]$fullBleed, [double]$radiusOf512) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $white = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)

  if ($fullBleed) {
    # Clear (not FillRectangle) so the edges stay fully opaque with anti-aliasing on.
    $g.Clear([System.Drawing.Color]::White)
  } else {
    $g.Clear([System.Drawing.Color]::Transparent)
    $r = [single]($size * 0.22)
    $d = 2 * $r
    $bg = New-Object System.Drawing.Drawing2D.GraphicsPath
    $bg.AddArc(0, 0, $d, $d, 180, 90)
    $bg.AddArc($size - $d, 0, $d, $d, 270, 90)
    $bg.AddArc($size - $d, $size - $d, $d, $d, 0, 90)
    $bg.AddArc(0, $size - $d, $d, $d, 90, 90)
    $bg.CloseFigure()
    $g.FillPath($white, $bg)
  }

  $R = $radiusOf512 * $size / 512.0
  $cx = $size / 2.0
  # Optically centred: half the gap between the top point and the lower points.
  $cy = $size / 2.0 + $R * (1 - [Math]::Cos([Math]::PI / 5)) / 2
  $pt = {
    param([double]$deg, [double]$rad)
    $a = $deg * [Math]::PI / 180
    New-Object System.Drawing.PointF ([single]($cx + $rad * [Math]::Cos($a))), ([single]($cy + $rad * [Math]::Sin($a)))
  }
  $tips = @(); $inner = @()
  for ($k = 0; $k -lt 5; $k++) {
    $tips += & $pt (-90 + 72 * $k) $R
    $inner += & $pt (-54 + 72 * $k) ($R * $innerRatio)
  }
  $outline = New-Object 'System.Drawing.PointF[]' 10
  for ($k = 0; $k -lt 5; $k++) { $outline[2 * $k] = $tips[$k]; $outline[2 * $k + 1] = $inner[$k] }
  $edgeColor = [System.Drawing.ColorTranslator]::FromHtml($edge)
  $pen = New-Object System.Drawing.Pen ($edgeColor), ([single]($R / 20))
  $pen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round
  $g.FillPolygon((New-Object System.Drawing.SolidBrush ($edgeColor)), $outline)
  $g.DrawPolygon($pen, $outline)

  $center = New-Object System.Drawing.PointF ([single]$cx), ([single]$cy)
  $lightBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml($light))
  $darkBrush = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml($dark))
  for ($k = 0; $k -lt 5; $k++) {
    $prev = $inner[($k + 4) % 5]
    $g.FillPolygon($lightBrush, [System.Drawing.PointF[]]@($center, $prev, $tips[$k]))
    $g.FillPolygon($darkBrush, [System.Drawing.PointF[]]@($center, $tips[$k], $inner[$k]))
  }

  $out = Join-Path $assets $name
  $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
  $white.Dispose(); $lightBrush.Dispose(); $darkBrush.Dispose(); $pen.Dispose()
  $g.Dispose()
  $bmp.Dispose()
  Write-Host "Wrote $out"
}

# Rounded white square (any purpose).
New-Icon 192 'icon-192.png' $false 196
New-Icon 512 'icon-512.png' $false 196
# Full bleed. Maskable keeps the star inside the 80% safe-zone circle; iOS rounds the 180 icon itself.
New-Icon 512 'icon-maskable-512.png' $true 150
New-Icon 180 'icon-180.png' $true 196
