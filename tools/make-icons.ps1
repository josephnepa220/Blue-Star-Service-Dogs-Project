<#
  Regenerates the PNG app icons in assets/ using System.Drawing (built into Windows).
  Draws a white five-pointed star on the brand blue (same art as assets/icon.svg).
  Usage: powershell -ExecutionPolicy Bypass -File tools/make-icons.ps1
#>
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$assets = Join-Path (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)) 'assets'

# Brand blue: keep in sync with --accent in css/app.css, theme_color in manifest.webmanifest
# and the theme-color meta in index.html.
$brandBlue = '#1b5cb8'

# Star from the in-app icon set (24x24 viewBox):
#   M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z
# as absolute points. Its bounding box is x 2..22, y 2..21; it is placed with
# (12, 12) at the icon centre, which sits slightly below the box centre so the
# star looks optically centred.
$starPoints = @(
  @(12, 2), @(15.1, 8.3), @(22, 9.3), @(17, 14.2), @(18.2, 21),
  @(12, 17.8), @(5.8, 21), @(7, 14.2), @(2, 9.3), @(8.9, 8.3)
)

function New-Icon([int]$size, [string]$name, [bool]$fullBleed, [double]$starScale) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $blueColor = [System.Drawing.ColorTranslator]::FromHtml($brandBlue)
  $blue = New-Object System.Drawing.SolidBrush ($blueColor)
  $white = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)

  if ($fullBleed) {
    # Clear (not FillRectangle) so the edges stay fully opaque with anti-aliasing on.
    $g.Clear($blueColor)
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
    $g.FillPath($blue, $bg)
  }

  # 1 star unit = $s pixels; the star spans 20 units wide.
  $s = $size / 24.0 * $starScale
  $cx = $size / 2.0
  $cy = $size / 2.0
  $pts = New-Object 'System.Drawing.PointF[]' $starPoints.Count
  for ($i = 0; $i -lt $starPoints.Count; $i++) {
    $x = $starPoints[$i][0]
    $y = $starPoints[$i][1]
    $pts[$i] = New-Object System.Drawing.PointF ([single]($cx + ($x - 12) * $s)), ([single]($cy + ($y - 12) * $s))
  }
  $g.FillPolygon($white, $pts)

  $out = Join-Path $assets $name
  $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
  $blue.Dispose()
  $white.Dispose()
  $g.Dispose()
  $bmp.Dispose()
  Write-Host "Wrote $out"
}

# Rounded square (any purpose): star is 50% of the icon width.
New-Icon 192 'icon-192.png' $false 0.6
New-Icon 512 'icon-512.png' $false 0.6
# Full bleed. Maskable keeps the star well inside the 80% safe-zone circle.
New-Icon 512 'icon-maskable-512.png' $true 0.48
New-Icon 180 'icon-180.png' $true 0.56
