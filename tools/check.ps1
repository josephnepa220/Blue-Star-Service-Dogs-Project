<#
  Static project check. Stands in for a build step, since the app has none.
  Verifies that every relative import, HTML reference, manifest icon, and
  service-worker precache entry points at a real file, that JSON parses, and
  that every app module is precached for offline use.

  Usage: powershell -ExecutionPolicy Bypass -File tools/check.ps1
  Exit code 0 = pass, 1 = failures.
#>
$ErrorActionPreference = 'Stop'
$root = [System.IO.Path]::GetFullPath((Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)))
$failures = New-Object System.Collections.Generic.List[string]
$checks = 0

function Rel([string]$full) { return $full.Substring($root.Length + 1).Replace('\', '/') }
function Fail([string]$msg) { $script:failures.Add($msg) }

# 1. Relative imports in every JavaScript file
$jsFiles = @(Get-ChildItem -Path (Join-Path $root 'src'), (Join-Path $root 'tests') -Recurse -Filter *.js -File)
$jsFiles += Get-Item (Join-Path $root 'sw.js')
$importRe = [regex]'(?:import|export)\s[^;]*?from\s+[''"](\.{1,2}/[^''"]+)[''"]|import\(\s*[''"](\.{1,2}/[^''"]+)[''"]\s*\)|new URL\(\s*[''"](\.{1,2}/[^''"]+)[''"]\s*,\s*import\.meta\.url'
foreach ($f in $jsFiles) {
  $text = [System.IO.File]::ReadAllText($f.FullName)
  foreach ($m in $importRe.Matches($text)) {
    $spec = @($m.Groups[1].Value, $m.Groups[2].Value, $m.Groups[3].Value) | Where-Object { $_ } | Select-Object -First 1
    $target = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($f.DirectoryName, $spec.Replace('/', '\')))
    $checks++
    if (-not [System.IO.File]::Exists($target)) { Fail "$(Rel $f.FullName): import '$spec' not found" }
  }
}

# 2. JSON files parse
foreach ($j in @('manifest.webmanifest', 'src/content/seed.json', 'src/content/blue-star.json')) {
  $checks++
  try { [System.IO.File]::ReadAllText((Join-Path $root $j)) | ConvertFrom-Json | Out-Null }
  catch { Fail "${j}: invalid JSON ($($_.Exception.Message))" }
}

# 3. Manifest icons exist
$manifest = [System.IO.File]::ReadAllText((Join-Path $root 'manifest.webmanifest')) | ConvertFrom-Json
foreach ($icon in $manifest.icons) {
  $checks++
  if (-not (Test-Path (Join-Path $root $icon.src))) { Fail "manifest icon missing: $($icon.src)" }
}

# 4. Local src/href references in HTML pages
$htmlFiles = @(Get-Item (Join-Path $root 'index.html')) + @(Get-ChildItem (Join-Path $root 'tests') -Filter *.html -File)
$refRe = [regex]'(?:src|href)="([^"#:]+)"'
foreach ($f in $htmlFiles) {
  $text = [System.IO.File]::ReadAllText($f.FullName)
  foreach ($m in $refRe.Matches($text)) {
    $ref = $m.Groups[1].Value.Split('?')[0]
    if (-not $ref) { continue }
    $target = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($f.DirectoryName, $ref.Replace('/', '\')))
    $checks++
    if (-not (Test-Path $target)) { Fail "$(Rel $f.FullName): reference '$ref' not found" }
  }
}

# 5. Service worker precache list
$sw = [System.IO.File]::ReadAllText((Join-Path $root 'sw.js'))
$block = [regex]::Match($sw, 'const SHELL = \[(.*?)\];', 'Singleline').Groups[1].Value
$shell = @([regex]::Matches($block, "'([^']+)'") | ForEach-Object { $_.Groups[1].Value })
foreach ($entry in $shell) {
  if ($entry -eq './') { continue }
  $checks++
  if (-not (Test-Path (Join-Path $root $entry))) { Fail "sw.js precaches missing file: $entry" }
}

# 6. Every app module is precached (otherwise it fails offline)
foreach ($f in Get-ChildItem (Join-Path $root 'src') -Recurse -File) {
  $rel = Rel $f.FullName
  $checks++
  if ($shell -notcontains $rel) { Fail "sw.js does not precache $rel (app would break offline)" }
}

Write-Host ""
if ($failures.Count -eq 0) {
  Write-Host "PASS: $checks checks, 0 failures." -ForegroundColor Green
  exit 0
}
foreach ($msg in $failures) { Write-Host "FAIL: $msg" -ForegroundColor Red }
Write-Host "$($failures.Count) failure(s) in $checks checks." -ForegroundColor Red
exit 1
