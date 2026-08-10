# Builds the Microsoft Store commerce helper (SamuelWizeStore.exe) as a trimmed,
# self-contained single-file exe (~12 MB, no .NET runtime needed by end users).
# Output: native/msstore/publish/SamuelWizeStore.exe
# electron-builder.store.yml bundles that exe into the Store package.
# Run:  powershell -ExecutionPolicy Bypass -File tools\build-msstore-helper.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$proj = Join-Path $root 'native\msstore\MsStore.csproj'
$out  = Join-Path $root 'native\msstore\publish'
Write-Host "Building Store helper..." -ForegroundColor Cyan
dotnet publish $proj -c Release -o $out
$exe = Join-Path $out 'SamuelWizeStore.exe'
if (Test-Path $exe) {
  $mb = [math]::Round((Get-Item $exe).Length/1MB,1)
  Write-Host "OK -> $exe ($mb MB)" -ForegroundColor Green
} else {
  Write-Host "FAILED: exe not produced" -ForegroundColor Red; exit 1
}
