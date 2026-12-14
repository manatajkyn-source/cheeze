<#
  cheeze. — сборка статического сайта для публикации в интернете.

  Копирует index.html, css, js и assets в .deploy/dist — с этой папкой
  работают wrangler (Cloudflare) и любой другой статический хостинг.

  Запуск:
    powershell -ExecutionPolicy Bypass -File .\tools\build-deploy.ps1
#>

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$dist = Join-Path $root '.deploy\dist'

if (Test-Path -LiteralPath $dist) {
  Remove-Item -LiteralPath $dist -Recurse -Force
}
New-Item -ItemType Directory -Path $dist -Force | Out-Null

$items = @('index.html', 'css', 'js', 'assets', 'data')

foreach ($item in $items) {
  $source = Join-Path $root $item
  if (Test-Path -LiteralPath $source) {
    Copy-Item -LiteralPath $source -Destination $dist -Recurse -Force
  } else {
    Write-Host "  пропущено: $item" -ForegroundColor Yellow
  }
}

# Служебные файлы сайта
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'robots.txt') -Destination $dist -Force
if (Test-Path -LiteralPath (Join-Path $PSScriptRoot '404.html')) {
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot '404.html') -Destination $dist -Force
}

$count = (Get-ChildItem -LiteralPath $dist -Recurse -File).Count
Write-Host "  Готово: .deploy\dist ($count файлов)" -ForegroundColor Green
Write-Host "  Следующий шаг: cd .deploy; npx wrangler deploy" -ForegroundColor Cyan
