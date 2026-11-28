$ErrorActionPreference = 'Stop'

# Regenera www/data/manifest.json a partir de los KML reales.
# Funciona en Windows, Linux y macOS (también en GitHub Actions).

# El repo puede tener la carpeta www/ o ser directamente el contenido de www/.
# También da igual que este script esté en la raíz o en scripts/.
function Find-DataRoot {
  $candidates = @($PSScriptRoot, (Split-Path -Parent $PSScriptRoot))
  foreach ($candidate in $candidates) {
    if (-not $candidate) { continue }
    $direct = Join-Path (Join-Path $candidate 'data') 'lines'
    $insideWww = Join-Path (Join-Path (Join-Path $candidate 'www') 'data') 'lines'
    if (Test-Path $direct) { return $candidate }
    if (Test-Path $insideWww) { return (Join-Path $candidate 'www') }
  }
  throw 'No se encuentra la carpeta data/lines'
}
$www = Find-DataRoot
$dataDir = Join-Path $www 'data'
$linesRoot = Join-Path $dataDir 'lines'
$manifestPath = Join-Path $dataDir 'manifest.json'
$noticesPath = Join-Path $dataDir 'notices.json'

$old = if (Test-Path $manifestPath) { Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json } else { $null }
$oldRoutes = @{}
if ($old) {
  foreach ($line in $old.lines) {
    foreach ($route in $line.routes) { $oldRoutes[$route.file] = $route }
  }
}

$lines = @()
foreach ($dir in Get-ChildItem -LiteralPath $linesRoot -Directory | Sort-Object Name) {
  $routes = @()
  $index = 0
  foreach ($file in Get-ChildItem -LiteralPath $dir.FullName -Filter '*.kml' -File | Sort-Object Name) {
    $index++
    $text = Get-Content -LiteralPath $file.FullName -Raw
    $nameMatch = [regex]::Match($text, '<name>([^<]+)</name>')
    $rawName = if ($nameMatch.Success) { $nameMatch.Groups[1].Value.Trim() } else { [IO.Path]::GetFileNameWithoutExtension($file.Name) }
    $routeName = ($rawName -replace '^\d+\s*[A-Za-z]?\s*', '') -replace '\s+-\s+', ' → '
    $hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    $oldRoute = $oldRoutes[$file.Name]
    $version = if ($oldRoute -and $oldRoute.sha256 -eq $hash) { [int]$oldRoute.version } else { 1 }
    $suffix = if ($index -eq 1) { 'ida' } elseif ($index -eq 2) { 'vuelta' } else { "r$index" }
    $routes += [ordered]@{
      id = "$($dir.Name)-$suffix"
      name = $routeName
      file = $file.Name
      version = $version
      sha256 = $hash
    }
  }
  $lines += [ordered]@{
    id = $dir.Name
    name = "Línea $($dir.Name)"
    folder = "data/lines/$($dir.Name)"
    routes = @($routes)
  }
}

$noticesHash = if (Test-Path $noticesPath) { (Get-FileHash -LiteralPath $noticesPath -Algorithm SHA256).Hash.ToLowerInvariant().Substring(0, 12) } else { 'none' }

$manifest = [ordered]@{
  version = 1
  updated = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
  lines = @($lines)
  notices = [ordered]@{
    file = 'data/notices.json'
    version = $noticesHash
  }
}
$json = $manifest | ConvertTo-Json -Depth 10
[IO.File]::WriteAllText($manifestPath, $json, (New-Object System.Text.UTF8Encoding($false)))
Write-Output "Manifest actualizado: $($lines.Count) líneas, $manifestPath"
