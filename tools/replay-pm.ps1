<#
.SYNOPSIS
  Tests whether a Portfolio Manager committee would help, by replaying archived nights. Changes nothing live.

.DESCRIPTION
  Asks the Portfolio Manager again about past cases, using the analyst reports, plan and risk views saved that night, and
  compares: one model at its default temperature, at temperature 0, the same model voting three times, three models voting, and a second model
  confirming new positions. Two controls need no model: Wall Street's average rating, and buying everything.
  Makes 12 model calls per case. Ballots and the report go to logs/replay/<stamp>/ (gitignored).

.PARAMETER Profiles
  Three profiles from docker/secrets/model-profiles.json. Each one's Portfolio Manager model is used; they must differ.
  The first is the model being tested, the second is the one that confirms.

.PARAMETER Resume
  A logs/replay/<stamp> folder to continue: saved answers are kept and failed calls are tried again.

.EXAMPLE
  .\tools\replay-pm.ps1 -Profiles mine,second,third -Cases 100
#>
param(
  [Parameter(Mandatory)][string[]]$Profiles,
  [int]$Cases = 100,
  [int]$Parallel = 4,
  [string]$Adjustments = 'all',   # replays only nights made with these prompt settings
  [string]$Resume,
  [string]$SecretsDir = (Join-Path $PSScriptRoot '..\docker\secrets')
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
. (Join-Path $PSScriptRoot 'model-profile.ps1')
. (Join-Path $PSScriptRoot 'service-url.ps1')
if ($Profiles.Count -ne 3) { throw 'Give three profiles, for example: -Profiles mine,second,third' }

# Provider settings come from the running container, so the replay talks to the models the way the nightly does.
$fromContainer = 'LLM_PROVIDER', 'OLLAMA_BASE_URL', 'LLM_BACKEND_URL', 'OLLAMA_NUM_CTX', 'OLLAMA_THINK', 'LLM_TIMEOUT_MS'
$own = 'REPLAY_OUT', 'REPLAY_RUNS', 'REPLAY_PRICES_URL', 'REPLAY_MODELS', 'REPLAY_CASES', 'REPLAY_PARALLEL', 'ANALYSIS_ADJUSTMENTS', 'LOG_LEVEL'
$saved = @{}
foreach ($n in @(Get-ModelEnvNames) + $fromContainer + $own) { $saved[$n] = [Environment]::GetEnvironmentVariable($n) }
try {
  $models = @($Profiles | ForEach-Object { (Use-ModelProfile -Name $_ -SecretsDir $SecretsDir).Agents.portfolio_manager })
  if (@($models | Select-Object -Unique).Count -ne 3) { throw 'These profiles share a Portfolio Manager model. Pick three that differ.' }
  foreach ($n in $fromContainer) {
    $v = docker exec trading-agents-main printenv $n
    if ($LASTEXITCODE -ne 0) { throw "Could not read $n from the trading-agents container. Start it with .\tools\compose.ps1 up -d trading-agents" }
    [Environment]::SetEnvironmentVariable($n, $v)
  }
  $env:REPLAY_OUT = if ($Resume) { (Resolve-Path $Resume).Path } else { Join-Path $root "logs/replay/$(Get-Date -Format yyyyMMdd-HHmmss)" }
  $env:REPLAY_RUNS = Join-Path $root 'data/ledger/runs'
  $env:REPLAY_PRICES_URL = Get-ServiceUrl -Service yahoo-finance -ContainerPort 3002
  $env:REPLAY_MODELS = ConvertTo-Json -Compress -InputObject $models
  $env:REPLAY_CASES = $Cases; $env:REPLAY_PARALLEL = $Parallel
  $env:ANALYSIS_ADJUSTMENTS = $Adjustments; $env:LOG_LEVEL = 'error'
  Push-Location (Join-Path $root 'services/trading-agents')
  try { npx vite-node scripts/replay-pm.ts; if ($LASTEXITCODE -ne 0) { throw "The replay stopped with exit code $LASTEXITCODE" } } finally { Pop-Location }
} finally { Restore-ModelEnv $saved }
