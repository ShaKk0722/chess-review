# Tạo file zip extension để gửi cho bạn bè: dist/chess-review-extension-<version>.zip
# Dùng tar.exe có sẵn trong Windows 10+ (zip chuẩn, giải nén được trên mọi hệ điều hành).
$root = Split-Path -Parent $PSScriptRoot
$ext = Join-Path $root 'extension'
$version = (Get-Content (Join-Path $ext 'manifest.json') -Raw | ConvertFrom-Json).version
$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null
$zip = Join-Path $dist "chess-review-extension-$version.zip"
if (Test-Path $zip) { Remove-Item $zip -Force }
& "$env:SystemRoot\System32\tar.exe" -a -c -f $zip -C $root extension
Write-Host "Da tao: $zip"
