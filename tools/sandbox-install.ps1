# Runs automatically inside Windows Sandbox (launched by sandbox-test.wsb).
# Trusts the test cert, then installs the .appx so you can launch + verify it.
# ---------------------------------------------------------------------------
$build = "C:\Users\WDAGUtilityAccount\Desktop\build"
$tools = "C:\Users\WDAGUtilityAccount\Desktop\tools"
Write-Host "=== SamuelWize Wallpapers - Sandbox test install ===" -ForegroundColor Cyan

# 1. Trust the test certificate (search both mapped folders)
$cer = @(
  Get-ChildItem "$build\*"  -Include *.cer -ErrorAction SilentlyContinue
  Get-ChildItem "$tools\*"  -Include *.cer -ErrorAction SilentlyContinue
) | Select-Object -First 1

if ($cer) {
  Write-Host "Trusting test certificate: $($cer.Name)"
  Import-Certificate -FilePath $cer.FullName -CertStoreLocation Cert:\LocalMachine\TrustedPeople | Out-Null
} else {
  Write-Host "No .cer found. If install fails with a trust error, run tools\make-test-cert.ps1 on the host first." -ForegroundColor Yellow
}

# 2. Install the package (prefer the test-signed copy; unsigned can't sideload)
$pkgs = Get-ChildItem "$build\*" -Include *.appx,*.msix -ErrorAction SilentlyContinue
$pkg  = $pkgs | Where-Object { $_.Name -like '*test-signed*' } | Select-Object -First 1
if (-not $pkg) { $pkg = $pkgs | Select-Object -First 1 }
if (-not $pkg) {
  Write-Host "No .appx/.msix found in $build - run 'npm run dist:store' on the host first." -ForegroundColor Red
  return
}
if ($pkg.Name -notlike '*test-signed*') {
  Write-Host "Only an UNSIGNED package is present - sideload will fail. Run tools\sign-for-test.ps1 on the host first." -ForegroundColor Yellow
}

Write-Host "Installing: $($pkg.Name)"
try {
  Add-AppxPackage -Path $pkg.FullName
  Write-Host ""
  Write-Host "Installed OK. Open the Start menu, search 'SamuelWize', and launch it." -ForegroundColor Green
  Write-Host "Verify: app starts (no crash), wallpaper renders behind the desktop icons," -ForegroundColor Green
  Write-Host "and the tray shows 'Updates managed by Microsoft Store'." -ForegroundColor Green
} catch {
  Write-Host "Install FAILED: $($_.Exception.Message)" -ForegroundColor Red
}
