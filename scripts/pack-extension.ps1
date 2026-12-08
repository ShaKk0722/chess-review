# Builds the extension zip to share with friends: dist/chess-review-extension-<version>.zip
# Uses the tar.exe built into Windows 10+ (standard zip, extracts on any OS).
$root = Split-Path -Parent $PSScriptRoot
$ext = Join-Path $root 'extension'
$version = (Get-Content (Join-Path $ext 'manifest.json') -Raw | ConvertFrom-Json).version
$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force $dist | Out-Null
$zip = Join-Path $dist "chess-review-extension-$version.zip"
if (Test-Path $zip) { Remove-Item $zip -Force }
& "$env:SystemRoot\System32\tar.exe" -a -c -f $zip -C $root extension
Write-Host "Created: $zip"
