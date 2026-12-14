<#
  cheeze. — локальный статический сервер без Node.js и Python.

  Отдаёт index.html, css, js, assets и статические паки задач data/puzzles.
  Приложение само увидит, что API недоступен, и будет играть по пакам.
  Для полной базы Lichess (6,2 млн задач в SQLite) используйте:
    node tools/import-lichess-puzzles.js   (один раз)
    node tools/serve.js                    (http://localhost:8123)

  При открытии index.html напрямую (file://) браузер не даст загрузить паки,
  поэтому нужен http:// — прогресс и задачи будут работать как обычно.

  Сервер слушает не только localhost, но и локальную сеть — по этой же
  ссылке можно открыть приложение с телефона, если он в той же Wi-Fi сети.

  Запуск:
    powershell -ExecutionPolicy Bypass -File .\serve.ps1
  Затем откройте:
    http://localhost:8080
#>

param(
  [int]$Port = 8080,
  [string]$Root = $PSScriptRoot
)

$Root = (Resolve-Path $Root).Path.TrimEnd('\')

$mime = @{
  '.html' = 'text/html; charset=utf-8'
  '.css'  = 'text/css; charset=utf-8'
  '.js'   = 'application/javascript; charset=utf-8'
  '.json' = 'application/json; charset=utf-8'
  '.svg'  = 'image/svg+xml'
  '.png'  = 'image/png'
  '.jpg'  = 'image/jpeg'
  '.jpeg' = 'image/jpeg'
  '.webp' = 'image/webp'
  '.ico'  = 'image/x-icon'
  '.woff2' = 'font/woff2'
}

# TcpListener, в отличие от HttpListener, не требует URL ACL и принимает
# подключения с телефона без прав администратора.
$listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Any, $Port)
try {
  $listener.Start()
} catch {
  Write-Host "Не удалось занять порт $Port" -ForegroundColor Red
  Write-Host "Попробуйте другой порт:  .\serve.ps1 -Port 8081" -ForegroundColor Yellow
  exit 1
}

function Send-Response {
  param(
    [System.Net.Sockets.NetworkStream]$Stream,
    [int]$StatusCode,
    [string]$StatusText,
    [string]$ContentType,
    [byte[]]$Body
  )

  $header = "HTTP/1.1 $StatusCode $StatusText`r`n" +
    "Content-Type: $ContentType`r`n" +
    "Content-Length: $($Body.Length)`r`n" +
    "Cache-Control: no-cache`r`n" +
    "Connection: close`r`n`r`n"

  $headerBytes = [System.Text.Encoding]::ASCII.GetBytes($header)
  $Stream.Write($headerBytes, 0, $headerBytes.Length)
  if ($Body.Length -gt 0) { $Stream.Write($Body, 0, $Body.Length) }
  $Stream.Flush()
}

Write-Host ""
Write-Host "  cheeze. — локальный сервер" -ForegroundColor Green
Write-Host "  На компьютере:  http://localhost:$Port" -ForegroundColor Cyan

$lanIps = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
  Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' } |
  Select-Object -ExpandProperty IPAddress -Unique

foreach ($ip in $lanIps) {
  Write-Host "  С телефона:     http://${ip}:$Port" -ForegroundColor Cyan
}
if (-not $lanIps) {
  Write-Host "  С телефона:     локальный IP не найден — проверьте Wi-Fi" -ForegroundColor Yellow
}

Write-Host "  Ctrl+C — остановить" -ForegroundColor DarkGray
Write-Host ""

try {
  while ($true) {
    $client = $listener.AcceptTcpClient()
    $stream = $null
    $reader = $null

    try {
      $client.ReceiveTimeout = 5000
      $client.SendTimeout = 5000
      $stream = $client.GetStream()
      $reader = New-Object System.IO.StreamReader($stream, [System.Text.Encoding]::ASCII, $false, 1024, $true)

      $requestLine = $reader.ReadLine()
      if ([string]::IsNullOrWhiteSpace($requestLine)) { continue }

      # Дочитываем заголовки до пустой строки.
      while ($true) {
        $line = $reader.ReadLine()
        if ($null -eq $line -or $line -eq '') { break }
      }

      $parts = $requestLine.Split(' ')
      $method = if ($parts.Length -gt 0) { $parts[0].ToUpperInvariant() } else { 'GET' }
      $rawPath = if ($parts.Length -gt 1) { $parts[1] } else { '/' }

      if ($method -ne 'GET' -and $method -ne 'HEAD') {
        $body = [System.Text.Encoding]::UTF8.GetBytes('405 Method Not Allowed')
        Send-Response $stream 405 'Method Not Allowed' 'text/plain; charset=utf-8' $body
        continue
      }

      $pathOnly = ($rawPath -split '\?')[0]
      $relative = [System.Uri]::UnescapeDataString($pathOnly)
      if ([string]::IsNullOrWhiteSpace($relative) -or $relative -eq '/') {
        $relative = '/index.html'
      }

      $fullPath = [System.IO.Path]::GetFullPath((Join-Path $Root $relative.TrimStart('/')))

      if (Test-Path -LiteralPath $fullPath -PathType Container) {
        $fullPath = Join-Path $fullPath 'index.html'
      }

      if (-not $fullPath.StartsWith($Root + '\', [System.StringComparison]::OrdinalIgnoreCase)) {
        $body = [System.Text.Encoding]::UTF8.GetBytes('403 Forbidden')
        Send-Response $stream 403 'Forbidden' 'text/plain; charset=utf-8' $body
      } elseif (Test-Path -LiteralPath $fullPath -PathType Leaf) {
        $bytes = [System.IO.File]::ReadAllBytes($fullPath)
        $extension = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
        $contentType = if ($mime.ContainsKey($extension)) { $mime[$extension] } else { 'application/octet-stream' }

        if ($method -eq 'HEAD') {
          Send-Response $stream 200 'OK' $contentType ([byte[]]::new(0))
        } else {
          Send-Response $stream 200 'OK' $contentType $bytes
        }
        $bytes = $null
      } else {
        $body = [System.Text.Encoding]::UTF8.GetBytes('404 Not Found')
        Send-Response $stream 404 'Not Found' 'text/plain; charset=utf-8' $body
      }
    } catch {
      # Оборванное соединение или таймаут — просто закрываем клиент.
    } finally {
      if ($reader) { try { $reader.Dispose() } catch { } }
      if ($stream) { try { $stream.Dispose() } catch { } }
      try { $client.Close() } catch { }
    }
  }
} finally {
  $listener.Stop()
}
