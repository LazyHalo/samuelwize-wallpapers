# Signs a TEST COPY of the Store appx so it can be sideloaded in a VM.
# Leaves the original (unsigned) appx untouched for Partner Center upload.
#
# The electron-builder bundled signtool is too old to sign appx on Win11, and
# no Windows SDK is installed, so this fetches a modern signtool once via the
# Microsoft.Windows.SDK.BuildTools NuGet package (cached in tools/.tools/).
#
# Order of use:  make-test-cert.ps1  ->  npm run dist:store  ->  THIS  ->  sandbox-test.wsb
# ---------------------------------------------------------------------------
$ErrorActionPreference = 'Stop'
$distStore = Join-Path (Split-Path $PSScriptRoot -Parent) 'dist-store'
$pfx       = Join-Path $PSScriptRoot 'test-cert.pfx'
$password  = 'test1234'

if (-not (Test-Path $pfx)) {
  Write-Host "Missing test-cert.pfx - run make-test-cert.ps1 first." -ForegroundColor Red; return
}
$src = Get-ChildItem "$distStore\*" -Include *.appx,*.msix -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -notlike '*test-signed*' } | Select-Object -First 1
if (-not $src) {
  Write-Host "No .appx in dist-store - run 'npm run dist:store' first." -ForegroundColor Red; return
}

# Work on a copy so the upload artifact stays unsigned
$signed = Join-Path $distStore ("$($src.BaseName) (test-signed)$($src.Extension)")
Copy-Item $src.FullName $signed -Force

# Ensure a modern signtool (cached after first run)
$toolDir  = Join-Path $PSScriptRoot '.tools'
$signtool = Get-ChildItem $toolDir -Filter signtool.exe -Recurse -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -match '\\x64\\' } | Select-Object -First 1
if (-not $signtool) {
  Write-Host "Fetching a modern signtool (one-time, ~30 MB)..." -ForegroundColor Cyan
  New-Item -ItemType Directory -Force -Path $toolDir | Out-Null
  $zip = Join-Path $toolDir 'sdk-buildtools.zip'
  Invoke-WebRequest -Uri 'https://www.nuget.org/api/v2/package/Microsoft.Windows.SDK.BuildTools' -OutFile $zip
  Expand-Archive -Path $zip -DestinationPath (Join-Path $toolDir 'pkg') -Force
  $signtool = Get-ChildItem (Join-Path $toolDir 'pkg') -Filter signtool.exe -Recurse |
    Where-Object { $_.FullName -match '\\x64\\' } | Select-Object -First 1
}
if (-not $signtool) { Write-Host "Could not obtain signtool.exe" -ForegroundColor Red; return }

Write-Host "Signing test copy: $(Split-Path $signed -Leaf)"
& $signtool.FullName sign /fd SHA256 /f $pfx /p $password $signed
if ($LASTEXITCODE -eq 0) {
  Write-Host ""
  Write-Host "Signed OK. Now double-click tools\sandbox-test.wsb to test in a clean VM." -ForegroundColor Green
} else {
  Write-Host "signtool failed (exit $LASTEXITCODE)." -ForegroundColor Red
}
