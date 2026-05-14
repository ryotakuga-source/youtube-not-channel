# YouTube Channel Blocker のツールバーアイコンを生成する。
# 赤い円塗りつぶし + 白い斜線 (右上→左下、45度) の禁止マーク。
# icons/icon16.png, icons/icon48.png, icons/icon128.png を上書きする。
#
# 実行例: pwsh -File scripts/generate-icons.ps1

Add-Type -AssemblyName System.Drawing

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$iconsDir = Join-Path (Split-Path -Parent $here) 'icons'

$red = [System.Drawing.Color]::FromArgb(204, 0, 0)
$white = [System.Drawing.Color]::White
$transparent = [System.Drawing.Color]::Transparent

$specs = @(
  @{ Size = 16;  StrokeWidth = 2.0;  Margin = 1.0 },
  @{ Size = 48;  StrokeWidth = 4.0;  Margin = 2.0 },
  @{ Size = 128; StrokeWidth = 10.0; Margin = 4.0 }
)

foreach ($s in $specs) {
  $size = [int]$s.Size
  $strokeWidth = [single]$s.StrokeWidth
  $margin = [single]$s.Margin

  $bmp = New-Object System.Drawing.Bitmap $size, $size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear($transparent)

  # 赤い塗りつぶし円
  $brush = New-Object System.Drawing.SolidBrush $red
  $diameter = $size - 2 * $margin
  $g.FillEllipse($brush, $margin, $margin, $diameter, $diameter)
  $brush.Dispose()

  # 白い斜線 (右上から左下に 45 度)
  # 線端を丸めて細部の見栄えを改善
  $cx = $size / 2.0
  $cy = $size / 2.0
  $r = $diameter / 2.0
  $offset = $r * 0.707   # cos 45°
  $x1 = $cx + $offset
  $y1 = $cy - $offset
  $x2 = $cx - $offset
  $y2 = $cy + $offset

  $pen = New-Object System.Drawing.Pen $white, $strokeWidth
  $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $g.DrawLine($pen, $x1, $y1, $x2, $y2)
  $pen.Dispose()

  $out = Join-Path $iconsDir ("icon" + $size + ".png")
  $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
  Write-Host "Generated $out"

  $g.Dispose()
  $bmp.Dispose()
}
