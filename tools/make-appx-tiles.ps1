# Generates a COMPLETE, clearly-branded MSIX tile set into build/appx/ so the
# Store can never fall back to a default tile image (policy 10.1.1.11) and the
# tiles read as a designed app tile, not a generic framed-photo placeholder.
#
# Produces (electron-builder maps these into the appx + manifest):
#   StoreLogo.png (50)        Square44x44Logo.png (44)   -> plain logo, transparent (app-icon style)
#   SmallTile.png (71)        -> Square71x71Logo, branded bg, logo only
#   Square150x150Logo.png (150)  Wide310x150Logo.png (310x150)  LargeTile.png (310)
#                             -> branded bg + logo + "SamuelWize Wallpapers" wordmark
# Run:  powershell -ExecutionPolicy Bypass -File tools\make-appx-tiles.ps1
# ---------------------------------------------------------------------------
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root    = Split-Path $PSScriptRoot -Parent
$src     = Join-Path $root 'build\icon.png'
$appxDir = Join-Path $root 'build\appx'
New-Item -ItemType Directory -Force -Path $appxDir | Out-Null
$logo = [System.Drawing.Image]::FromFile($src)

$GOLD = [System.Drawing.Color]::FromArgb(0xD0,0xB4,0x72)
$BONE = [System.Drawing.Color]::FromArgb(0xEF,0xE9,0xE1)

function New-Graphics($bmp){
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode   = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.SmoothingMode     = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAlias
  return $g
}
function Fill-Brand($g,$w,$h){
  $r = New-Object System.Drawing.Rectangle 0,0,$w,$h
  $c1 = [System.Drawing.Color]::FromArgb(0x1B,0x33,0x20)   # deep green top
  $c2 = [System.Drawing.Color]::FromArgb(0x0A,0x14,0x0B)   # near-black green bottom
  $br = New-Object System.Drawing.Drawing2D.LinearGradientBrush($r,$c1,$c2,90)
  $g.FillRectangle($br,$r); $br.Dispose()
  # thin gold inset border = "designed" look
  $pen = New-Object System.Drawing.Pen($GOLD, [Math]::Max(1,[int]($w*0.012)))
  $inset = [Math]::Max(1,[int]($w*0.02))
  $g.DrawRectangle($pen, $inset,$inset, $w-2*$inset-1, $h-2*$inset-1); $pen.Dispose()
}
# plain logo, transparent bg (app-list icon / store logo)
function Save-PlainLogo($out,$size){
  $bmp = New-Object System.Drawing.Bitmap($size,$size); $g = New-Graphics $bmp
  $g.Clear([System.Drawing.Color]::Transparent); $g.DrawImage($logo,0,0,$size,$size)
  $g.Dispose(); $bmp.Save($out,[System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
}
# square branded tile, logo (+ optional two-line wordmark)
function Save-SquareTile($out,$size,$withText){
  $bmp = New-Object System.Drawing.Bitmap($size,$size); $g = New-Graphics $bmp
  Fill-Brand $g $size $size
  if($withText){
    $lsz = [int]($size*0.50); $lx = [int](($size-$lsz)/2); $ly = [int]($size*0.10)
    $g.DrawImage($logo,$lx,$ly,$lsz,$lsz)
    $f1 = New-Object System.Drawing.Font('Segoe UI',[single]($size*0.108),[System.Drawing.FontStyle]::Bold)
    $f2 = New-Object System.Drawing.Font('Segoe UI',[single]($size*0.098),[System.Drawing.FontStyle]::Bold)
    $sf = New-Object System.Drawing.StringFormat; $sf.Alignment='Center'
    $bb = New-Object System.Drawing.SolidBrush($BONE); $gb = New-Object System.Drawing.SolidBrush($GOLD)
    $rect1 = New-Object System.Drawing.RectangleF(0,[single]($size*0.63),$size,[single]($size*0.18))
    $rect2 = New-Object System.Drawing.RectangleF(0,[single]($size*0.79),$size,[single]($size*0.18))
    $g.DrawString('SamuelWize',$f1,$bb,$rect1,$sf)
    $g.DrawString('Wallpapers',$f2,$gb,$rect2,$sf)
    $f1.Dispose();$f2.Dispose();$bb.Dispose();$gb.Dispose();$sf.Dispose()
  } else {
    $lsz = [int]($size*0.66); $off = [int](($size-$lsz)/2)
    $g.DrawImage($logo,$off,$off,$lsz,$lsz)
  }
  $g.Dispose(); $bmp.Save($out,[System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
}
# wide branded tile: logo left, wordmark right (auto-fit so text never clips)
function Save-WideTile($out,$w,$h){
  $bmp = New-Object System.Drawing.Bitmap($w,$h); $g = New-Graphics $bmp
  Fill-Brand $g $w $h
  $lsz = [int]($h*0.60); $lx = [int]($h*0.12); $ly = [int](($h-$lsz)/2)
  $g.DrawImage($logo,$lx,$ly,$lsz,$lsz)
  $tx = $lx + $lsz + [int]($h*0.12)
  $avail = $w - $tx - [int]($h*0.08)
  # measure at a base size, then scale down to fit the available width
  $base = 40.0
  $fb = New-Object System.Drawing.Font('Segoe UI',[single]$base,[System.Drawing.FontStyle]::Bold)
  $mw = [Math]::Max($g.MeasureString('SamuelWize',$fb).Width, $g.MeasureString('Wallpapers',$fb).Width)
  $fb.Dispose()
  $fs = [Math]::Min([double]($h*0.20), $base * $avail / $mw)
  $f1 = New-Object System.Drawing.Font('Segoe UI',[single]$fs,[System.Drawing.FontStyle]::Bold)
  $f2 = New-Object System.Drawing.Font('Segoe UI',[single]($fs*0.94),[System.Drawing.FontStyle]::Bold)
  $bb = New-Object System.Drawing.SolidBrush($BONE); $gb = New-Object System.Drawing.SolidBrush($GOLD)
  $lineH = $fs * 1.18
  $blockTop = ($h - 2*$lineH) / 2
  $g.DrawString('SamuelWize',$f1,$bb,[single]$tx,[single]$blockTop)
  $g.DrawString('Wallpapers',$f2,$gb,[single]$tx,[single]($blockTop+$lineH))
  $f1.Dispose();$f2.Dispose();$bb.Dispose();$gb.Dispose()
  $g.Dispose(); $bmp.Save($out,[System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
}

Save-PlainLogo  (Join-Path $appxDir 'StoreLogo.png')        50
Save-PlainLogo  (Join-Path $appxDir 'Square44x44Logo.png')  44
Save-SquareTile (Join-Path $appxDir 'SmallTile.png')        71   $false
Save-SquareTile (Join-Path $appxDir 'Square150x150Logo.png') 150 $true
Save-SquareTile (Join-Path $appxDir 'LargeTile.png')        310  $true
Save-WideTile   (Join-Path $appxDir 'Wide310x150Logo.png')  310 150

$logo.Dispose()
"Generated tiles in build/appx:"
Get-ChildItem $appxDir -Filter *.png | ForEach-Object { $i=[System.Drawing.Image]::FromFile($_.FullName); "  {0}  {1}x{2}" -f $_.Name,$i.Width,$i.Height; $i.Dispose() }
