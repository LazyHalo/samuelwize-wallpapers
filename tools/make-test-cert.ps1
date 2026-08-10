# Run ONCE on the host (normal PowerShell, no admin needed).
# Creates a self-signed certificate whose Subject EXACTLY matches the appx
# Publisher in electron-builder.store.yml. Used ONLY to sign the appx for local
# sideload / VM testing (the Microsoft Store re-signs on submission, so the
# uploaded package stays unsigned).
#
# Outputs into tools/:
#   test-cert.pfx  -> sign-for-test.ps1 signs the appx with this
#   test-cert.cer  -> the VM imports this to trust the signature
# ---------------------------------------------------------------------------

$publisher = "CN=F98D1CD8-099A-4051-92BC-DF6887FB2928"   # must match appx `publisher`
$password  = "test1234"                                   # LOCAL TEST ONLY
$pfxPath   = Join-Path $PSScriptRoot "test-cert.pfx"
$cerPath   = Join-Path $PSScriptRoot "test-cert.cer"

# Remove any earlier test cert with the same subject so we don't pile up duplicates
Get-ChildItem Cert:\CurrentUser\My | Where-Object { $_.Subject -eq $publisher } |
  ForEach-Object { Remove-Item "Cert:\CurrentUser\My\$($_.Thumbprint)" -Force }

$cert = New-SelfSignedCertificate -Type Custom -Subject $publisher `
  -KeyUsage DigitalSignature -FriendlyName "SamuelWize Wallpapers Test Cert" `
  -CertStoreLocation "Cert:\CurrentUser\My" `
  -KeyExportPolicy Exportable `
  -TextExtension @("2.5.29.37={text}1.3.6.1.5.5.7.3.3", "2.5.29.19={text}")

$sec = ConvertTo-SecureString -String $password -Force -AsPlainText
Export-PfxCertificate -Cert "Cert:\CurrentUser\My\$($cert.Thumbprint)" -FilePath $pfxPath -Password $sec | Out-Null
Export-Certificate    -Cert "Cert:\CurrentUser\My\$($cert.Thumbprint)" -FilePath $cerPath | Out-Null

Write-Host ""
Write-Host "Created test certificate (subject $publisher):" -ForegroundColor Green
Write-Host "  $pfxPath   (password: $password)"
Write-Host "  $cerPath"
