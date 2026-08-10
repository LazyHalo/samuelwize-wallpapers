# Generates branded 300x300 Microsoft Store add-on icons for the paid packs,
# matching the Star Cruise style: a center crop of the pack's thumbnail (HUD bands
# trimmed), a dark vignette, an auto-fitted title + subtitle wordmark, and a gold
# border. Output: store-screenshots/addon-<id>-300.png
# Run: powershell -ExecutionPolicy Bypass -File tools\make-addon-icons.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = Split-Path $PSScriptRoot -Parent
$W = Join-Path $root 'wallpapers'
$OUT = Join-Path $root 'store-screenshots'

$GOLD  = [System.Drawing.Color]::FromArgb(0xF0,0xD8,0x9A)
$MUTED = [System.Drawing.Color]::FromArgb(0xA8,0x9A,0x6E)
$BORDER= [System.Drawing.Color]::FromArgb(0xD0,0xB4,0x72)

# Largest font (<= max) that fits `text` within `avail` px, measured on $g.
function Fit-Font($g, $text, $max, $avail) {
  $probe = New-Object System.Drawing.Font('Segoe UI', [single]$max, [System.Drawing.FontStyle]::Bold)
  $w = $g.MeasureString($text, $probe).Width; $probe.Dispose()
  $size = if ($w -le $avail) { $max } else { [double]$max * $avail / $w }
  return New-Object System.Drawing.Font('Segoe UI', [single]$size, [System.Drawing.FontStyle]::Bold)
}

function New-AddonIcon($id, $title, $sub, $vBias=0.5, $dark=0, $topCover=0) {
  $vBias=[double]$vBias; $dark=[int]$dark; $topCover=$topCover
  $tf = Join-Path (Join-Path $W $id) 'thumb.png'
  $img = [System.Drawing.Image]::FromFile($tf)
  $side = [int]([Math]::Min($img.Width, $img.Height) * 0.82)  # trim ~9% (HUD bands)
  $sx = [int](($img.Width - $side) / 2); $sy = [int](($img.Height - $side) * $vBias)
  $bmp = New-Object System.Drawing.Bitmap(300,300)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode=[System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode=[System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.SmoothingMode=[System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.TextRenderingHint=[System.Drawing.Text.TextRenderingHint]::AntiAlias
  $g.DrawImage($img, (New-Object System.Drawing.Rectangle 0,0,300,300), $sx,$sy,$side,$side, [System.Drawing.GraphicsUnit]::Pixel)
  # optional overall darken to mute any baked-in text
  if ($dark -gt 0) { $db = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb($dark,5,7,16)); $g.FillRectangle($db,(New-Object System.Drawing.Rectangle 0,0,300,300)); $db.Dispose() }
  # optional opaque top band to bury a baked title card, then a fade
  if ($topCover -gt 0) {
    $cb = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(238,5,7,16)); $g.FillRectangle($cb,(New-Object System.Drawing.Rectangle 0,0,300,$topCover)); $cb.Dispose()
    $fr = New-Object System.Drawing.Rectangle 0,$topCover,300,60
    $fg = New-Object System.Drawing.Drawing2D.LinearGradientBrush($fr,[System.Drawing.Color]::FromArgb(238,5,7,16),[System.Drawing.Color]::FromArgb(0,5,7,16),90); $g.FillRectangle($fg,$fr); $fg.Dispose()
  }
  # top + bottom vignette
  $tr = New-Object System.Drawing.Rectangle 0,0,300,80
  $tg = New-Object System.Drawing.Drawing2D.LinearGradientBrush($tr,[System.Drawing.Color]::FromArgb(150,5,7,16),[System.Drawing.Color]::FromArgb(0,5,7,16),90); $g.FillRectangle($tg,$tr); $tg.Dispose()
  $br = New-Object System.Drawing.Rectangle 0,150,300,150
  $bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush($br,[System.Drawing.Color]::FromArgb(0,5,7,16),[System.Drawing.Color]::FromArgb(240,5,7,16),90); $g.FillRectangle($bg,$br); $bg.Dispose()
  # wordmark (auto-fit)
  $sf = New-Object System.Drawing.StringFormat; $sf.Alignment='Center'
  $tFont = Fit-Font $g $title 26 268
  $sFont = Fit-Font $g $sub 11 276
  $shadow = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(210,0,0,0))
  $gb = New-Object System.Drawing.SolidBrush($GOLD)
  $mb = New-Object System.Drawing.SolidBrush($MUTED)
  $g.DrawString($title,$tFont,$shadow,(New-Object System.Drawing.RectangleF 1.5,236.5,300,44),$sf)
  $g.DrawString($title,$tFont,$gb,(New-Object System.Drawing.RectangleF 0,235,300,44),$sf)
  $g.DrawString($sub,$sFont,$mb,(New-Object System.Drawing.RectangleF 0,273,300,20),$sf)
  $pen = New-Object System.Drawing.Pen($BORDER,3); $g.DrawRectangle($pen,1,1,297,297); $pen.Dispose()
  $out = Join-Path $OUT ("addon-$id-300.png")
  $g.Dispose(); $bmp.Save($out,[System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose(); $img.Dispose()
  $tFont.Dispose(); $sFont.Dispose(); $shadow.Dispose(); $gb.Dispose(); $mb.Dispose()
  "  addon-$id-300.png"
}

"Generated:"
New-AddonIcon 'baobab-circuit'    'BAOBAB CIRCUIT'   'SAVANNA SAFARI RALLY'
New-AddonIcon 'coast-to-coast'    'COAST TO COAST'   'THE AMERICAN DREAM MACHINE' 1.0 0 58
New-AddonIcon 'dungeon-dash'      'DUNGEON DASH'     'SWORD & SHIELD ARCADE'
New-AddonIcon 'floating-world'    'AETHERDRIFT'      'KINGDOM OF THE FLOATING WORLD'
New-AddonIcon 'last-light'        'LAST LIGHT'       'SIX NIGHTS TO DAWN' 0.5 40 0
New-AddonIcon 'six-gates-of-doom' 'SIX GATES OF DOOM' 'RAYCASTER FPS' 0.42 55 0
