# Runs `docker compose` for this project with credentials loaded from docker/secrets,
# so nothing sensitive is typed or stored in a .env file.
#   .\tools\compose.ps1 up -d
#   .\tools\compose.ps1 ps
$root = Split-Path $PSScriptRoot -Parent
$sec = Join-Path $root 'docker\secrets'
function Read-Secret($n) { $p = Join-Path $sec $n; if (Test-Path -PathType Leaf $p) { (Get-Content $p -Raw).Trim() } }
# Hosts, ports and service addresses.
. (Join-Path $PSScriptRoot 'endpoints.ps1')
Import-Endpoints
$env:NEO4J_USER      = Read-Secret 'neo4j_user.txt'
$env:NEO4J_PASSWORD  = Read-Secret 'neo4j_password.txt'
$env:POSTGRES_USER   = Read-Secret 'postgres_user.txt'
$env:POSTGRES_PASSWORD = Read-Secret 'postgres_password.txt'
$env:POSTGRES_DB     = Read-Secret 'postgres_db.txt'
# Optional macro-data keys for the government-data service (absent: FRED is skipped, BLS runs keyless).
$env:FRED_API_KEY    = Read-Secret 'fred_api_key.txt'
$env:BLS_API_KEY     = Read-Secret 'bls_api_key.txt'
# Optional: Census now refuses keyless requests (free key: https://api.census.gov/data/key_signup.html).
$env:CENSUS_API_KEY  = Read-Secret 'census_api_key.txt'
# Optional: the internal service key the social service asks for on its AssetFeed route (absent: the route is closed).
$env:REDDIT_SERVICE_API_KEY = Read-Secret 'reddit_service_api_key.txt'
$starts = @($args | Where-Object { $_ -in 'up', 'create', 'run', 'start', 'restart' }).Count -gt 0
# Your own models, read when containers are created. A model setting the caller already has wins. With none at all Compose
# refuses to start; other commands (ps, logs, down) never use a model, so they get a stand-in and always work.
. (Join-Path $PSScriptRoot 'model-profile.ps1')
$modelEnv = $null
if ($starts -and (Test-Path (Join-Path $sec 'model-profiles.json'))) {
  $modelEnv = Enter-ModelProfile
} elseif (-not $starts) {
  $modelEnv = @{}
  foreach ($n in 'DEFAULT_LLM_MODEL', 'GRAPHITI_LLM_MODEL', 'EMBEDDING_MODEL') {
    $modelEnv[$n] = [Environment]::GetEnvironmentVariable($n)
    if (-not $modelEnv[$n]) { [Environment]::SetEnvironmentVariable($n, 'not-set') }
  }
}
# A fresh clone has no watchlist yet: make one before starting containers (not for ps, logs, down...), so the Stocks page
# has something to show.
if ($starts) {
  try { . (Join-Path $PSScriptRoot 'watchlist.ps1'); $null = Initialize-Watchlist } catch { Write-Warning "Could not start a watchlist: $($_.Exception.Message)" }
}
Push-Location $root
try { docker compose @args } finally {
  Pop-Location
  if ($modelEnv) { Restore-ModelEnv $modelEnv }
}
