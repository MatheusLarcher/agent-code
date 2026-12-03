# Copia as imagens de logo de cada projeto em C:\projects para <projeto>\logos (pedido do Erick, 30/11).
# Só COPIA: os arquivos originais ficam onde estão (mover quebraria quem aponta para eles).
# Uso: powershell -File scripts/copiar-logos.ps1 [-Raiz C:\projects] [-Copiar]   (sem -Copiar: só simula)
param([string]$Raiz = 'C:\projects', [switch]$Copiar)

$ext = '.png', '.svg', '.ico', '.jpg', '.jpeg', '.webp'
$nome = '(?i)(logo|icon|favicon|brand|marca)'
$fora = '(?i)[\\/](node_modules|\.git|dist|build|out|\.next|\.vite|coverage|logos|release|win-unpacked|\.venv|venv|__pycache__)([\\/]|$)'

foreach ($proj in Get-ChildItem $Raiz -Directory) {
  $achados = Get-ChildItem $proj.FullName -Recurse -File -ErrorAction SilentlyContinue |
    Where-Object { $ext -contains $_.Extension.ToLower() -and $_.Name -match $nome -and $_.FullName.Substring($proj.FullName.Length) -notmatch $fora -and $_.Length -le 5MB }
  if (-not $achados) { continue }
  $destino = Join-Path $proj.FullName 'logos'
  $mb = ($achados | Measure-Object Length -Sum).Sum / 1MB
  "{0,-32} {1,4} imagem(ns)  {2,6:N1} MB" -f $proj.Name, @($achados).Count, $mb
  if (-not $Copiar) { continue }
  New-Item -ItemType Directory -Force $destino | Out-Null
  foreach ($a in $achados) {
    # Nome com o caminho de origem (sem colisão entre pastas): "public__img__logo.svg".
    $rel = $a.FullName.Substring($proj.FullName.Length + 1) -replace '[\\/]', '__'
    Copy-Item -LiteralPath $a.FullName -Destination (Join-Path $destino $rel) -Force
  }
}
