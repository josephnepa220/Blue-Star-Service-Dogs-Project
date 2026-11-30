<#
  Service Dog Companion - local web server.

  Usage:
    powershell -ExecutionPolicy Bypass -File start.ps1            (this computer only)
    powershell -ExecutionPolicy Bypass -File start.ps1 -Lan       (also reachable from a tablet on the same Wi-Fi)
    powershell -ExecutionPolicy Bypass -File start.ps1 -Port 8080 -NoBrowser

  Press Ctrl+C to stop the server.
  Uses only PowerShell and .NET that ship with Windows. Nothing is installed.
#>
param(
  [int]$Port = 5173,
  [switch]$Lan,
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$root = [System.IO.Path]::GetFullPath((Split-Path -Parent $MyInvocation.MyCommand.Path))

$mimeTypes = @{
  '.html' = 'text/html; charset=utf-8'
  '.js' = 'text/javascript; charset=utf-8'
  '.mjs' = 'text/javascript; charset=utf-8'
  '.css' = 'text/css; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.webmanifest' = 'application/manifest+json; charset=utf-8'
  '.svg' = 'image/svg+xml'
  '.png' = 'image/png'
  '.jpg' = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
  '.ico' = 'image/x-icon'
  '.woff2' = 'font/woff2'
  '.mp4' = 'video/mp4'
  '.webm' = 'video/webm'
  '.txt' = 'text/plain; charset=utf-8'
  '.md' = 'text/markdown; charset=utf-8'
}

function Send-Response($stream, [int]$status, [string]$reason, [hashtable]$headers, [byte[]]$body, [bool]$headOnly) {
  if ($null -eq $body) { $body = [byte[]]@() }
  $sb = New-Object System.Text.StringBuilder
  [void]$sb.Append("HTTP/1.1 $status $reason`r`n")
  foreach ($k in $headers.Keys) { [void]$sb.Append("${k}: $($headers[$k])`r`n") }
  [void]$sb.Append("Content-Length: $($body.Length)`r`n")
  [void]$sb.Append("Connection: close`r`n")
  [void]$sb.Append("X-Content-Type-Options: nosniff`r`n")
  [void]$sb.Append("`r`n")
  $headBytes = [System.Text.Encoding]::ASCII.GetBytes($sb.ToString())
  $stream.Write($headBytes, 0, $headBytes.Length)
  if (-not $headOnly -and $body.Length -gt 0) { $stream.Write($body, 0, $body.Length) }
  $stream.Flush()
}

function Send-Text($stream, [int]$status, [string]$reason, [string]$text, [bool]$headOnly) {
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($text)
  Send-Response $stream $status $reason @{ 'Content-Type' = 'text/plain; charset=utf-8' } $bytes $headOnly
}

function Handle-Client($client) {
  $status = 0
  $target = ''
  $method = ''
  try {
    $client.ReceiveTimeout = 3000
    $client.SendTimeout = 15000
    $stream = $client.GetStream()
    $buffer = New-Object byte[] 8192
    $ms = New-Object System.IO.MemoryStream
    $headerText = $null
    while ($ms.Length -lt 65536) {
      $n = $stream.Read($buffer, 0, $buffer.Length)
      if ($n -le 0) { break }
      $ms.Write($buffer, 0, $n)
      $text = [System.Text.Encoding]::ASCII.GetString($ms.ToArray())
      $end = $text.IndexOf("`r`n`r`n")
      if ($end -ge 0) { $headerText = $text.Substring(0, $end); break }
    }
    if ($null -eq $headerText) { return }

    $requestLine = ($headerText -split "`r`n")[0]
    $parts = $requestLine -split ' '
    if ($parts.Length -lt 2) { return }
    $method = $parts[0]
    $target = $parts[1]
    $headOnly = ($method -eq 'HEAD')

    if ($method -ne 'GET' -and $method -ne 'HEAD') {
      $status = 405
      Send-Text $stream 405 'Method Not Allowed' 'Only GET and HEAD are supported.' $false
      return
    }

    $path = $target
    $q = $path.IndexOfAny([char[]]@('?', '#'))
    if ($q -ge 0) { $path = $path.Substring(0, $q) }
    $path = [System.Uri]::UnescapeDataString($path)
    if ($path -eq '' -or -not $path.StartsWith('/')) { $path = '/' + $path }

    $relative = $path.TrimStart('/').Replace('/', '\')
    $full = [System.IO.Path]::GetFullPath([System.IO.Path]::Combine($root, $relative))
    $insideRoot = ($full -eq $root) -or $full.StartsWith($root.TrimEnd('\') + '\', [System.StringComparison]::OrdinalIgnoreCase)
    $hidden = ($relative -split '\\') | Where-Object { $_.StartsWith('.') }
    if (-not $insideRoot -or $hidden) {
      $status = 404
      Send-Text $stream 404 'Not Found' 'Not found.' $headOnly
      return
    }

    if ([System.IO.Directory]::Exists($full)) {
      if (-not $path.EndsWith('/')) {
        $status = 301
        Send-Response $stream 301 'Moved Permanently' @{ 'Location' = ($path + '/') } $null $headOnly
        return
      }
      $full = [System.IO.Path]::Combine($full, 'index.html')
    }

    if (-not [System.IO.File]::Exists($full)) {
      $status = 404
      Send-Text $stream 404 'Not Found' 'Not found.' $headOnly
      return
    }

    $ext = [System.IO.Path]::GetExtension($full).ToLowerInvariant()
    $type = $mimeTypes[$ext]
    if (-not $type) { $type = 'application/octet-stream' }
    $bytes = [System.IO.File]::ReadAllBytes($full)
    $status = 200
    Send-Response $stream 200 'OK' @{ 'Content-Type' = $type; 'Cache-Control' = 'no-cache' } $bytes $headOnly
  }
  catch {
    # Timeouts from idle browser pre-connections and closed sockets are expected; ignore them.
  }
  finally {
    if ($status -ne 0) { Write-Host ("{0} {1} {2}" -f $status, $method, $target) }
    $client.Close()
  }
}

$listeners = @()
if ($Lan) {
  $l = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::IPv6Any, $Port)
  $l.Server.DualMode = $true
  $listeners += $l
} else {
  $listeners += New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $Port)
  $listeners += New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::IPv6Loopback, $Port)
}

$started = @()
foreach ($l in $listeners) {
  try { $l.Start(); $started += $l } catch { }
}
if ($started.Count -eq 0) {
  Write-Host ""
  Write-Host "Could not start: port $Port is already in use." -ForegroundColor Red
  Write-Host "The app may already be running. Open http://localhost:$Port/ in your browser,"
  Write-Host "or start on another port:  powershell -ExecutionPolicy Bypass -File start.ps1 -Port 5174"
  exit 1
}

$url = "http://localhost:$Port/"
Write-Host ""
Write-Host "Service Dog Companion is running." -ForegroundColor Green
Write-Host "  On this computer:  $url"
if ($Lan) {
  try {
    $ips = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction Stop |
      Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
      Select-Object -ExpandProperty IPAddress
    foreach ($ip in $ips) { Write-Host "  On your tablet:    http://${ip}:$Port/" }
    Write-Host "  (Tablet must be on the same Wi-Fi. Allow access if Windows Firewall asks.)"
  } catch {
    Write-Host "  On your tablet: use this computer's IP address with port $Port."
  }
}
Write-Host "  Press Ctrl+C to stop."
Write-Host ""

if (-not $NoBrowser) {
  try { Start-Process $url } catch { }
}

try {
  while ($true) {
    $handled = $false
    foreach ($l in $started) {
      if ($l.Pending()) {
        $client = $l.AcceptTcpClient()
        Handle-Client $client
        $handled = $true
      }
    }
    if (-not $handled) { Start-Sleep -Milliseconds 10 }
  }
}
finally {
  foreach ($l in $started) { try { $l.Stop() } catch { } }
  Write-Host "Server stopped."
}
