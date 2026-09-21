# ChromaSheet local static server (Windows PowerShell 5.1+)
# Serves the dist/ folder on http://127.0.0.1:4521/
param(
  [int]$Port = 4521,
  [string]$Root = ""
)

$ErrorActionPreference = "Stop"

if (-not $Root) {
  $here = Split-Path -Parent $MyInvocation.MyCommand.Path
  $candidate = Join-Path (Split-Path -Parent $here) "dist"
  if (-not (Test-Path (Join-Path $candidate "index.html"))) {
    $candidate = Join-Path $here "dist"
  }
  $Root = $candidate
}

$Root = (Resolve-Path $Root).Path

$mime = @{
  ".html" = "text/html; charset=utf-8"
  ".js"   = "text/javascript; charset=utf-8"
  ".mjs"  = "text/javascript; charset=utf-8"
  ".css"  = "text/css; charset=utf-8"
  ".json" = "application/json"
  ".svg"  = "image/svg+xml"
  ".png"  = "image/png"
  ".jpg"  = "image/jpeg"
  ".jpeg" = "image/jpeg"
  ".webp" = "image/webp"
  ".gif"  = "image/gif"
  ".ico"  = "image/x-icon"
  ".woff" = "font/woff"
  ".woff2"= "font/woff2"
  ".map"  = "application/json"
  ".txt"  = "text/plain; charset=utf-8"
}

$listener = New-Object System.Net.HttpListener
$prefix = "http://127.0.0.1:$Port/"
$listener.Prefixes.Add($prefix)
try {
  $listener.Start()
} catch {
  Write-Host "Could not listen on $prefix — is another ChromaSheet window already open?"
  Write-Host $_.Exception.Message
  exit 1
}

Write-Host ""
Write-Host "ChromaSheet is running."
Write-Host "Open: $prefix"
Write-Host "Leave this window open while you use the app."
Write-Host "Press Ctrl+C to stop."
Write-Host ""

Start-Process $prefix

while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  $req = $ctx.Request
  $res = $ctx.Response
  try {
    $rel = [Uri]::UnescapeDataString($req.Url.LocalPath.TrimStart("/"))
    if ([string]::IsNullOrWhiteSpace($rel)) { $rel = "index.html" }
    $rel = $rel -replace "/", [IO.Path]::DirectorySeparatorChar
    $full = [IO.Path]::GetFullPath((Join-Path $Root $rel))
    if (-not $full.StartsWith($Root, [StringComparison]::OrdinalIgnoreCase)) {
      $res.StatusCode = 403
      $res.Close()
      continue
    }
    if (-not (Test-Path -LiteralPath $full -PathType Leaf)) {
      $full = Join-Path $Root "index.html"
    }
    $bytes = [IO.File]::ReadAllBytes($full)
    $ext = [IO.Path]::GetExtension($full).ToLowerInvariant()
    if ($mime.ContainsKey($ext)) {
      $res.ContentType = $mime[$ext]
    } else {
      $res.ContentType = "application/octet-stream"
    }
    $res.ContentLength64 = $bytes.Length
    $res.AddHeader("Cache-Control", "no-cache")
    $res.OutputStream.Write($bytes, 0, $bytes.Length)
  } catch {
    try { $res.StatusCode = 500 } catch { }
  } finally {
    $res.Close()
  }
}
