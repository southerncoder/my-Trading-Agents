<#
.SYNOPSIS
  Dot-source to get Use-ModelProfile: sets the per-role LLM env vars from your own
  docker/secrets/model-profiles.json (gitignored) or, without one, the starter tools/model-profiles.json.

.EXAMPLE
  . .\tools\model-profile.ps1
  Use-ModelProfile -Name cloud
  Use-ModelProfile -Name hybrid -Decision 'some-other-model:cloud'   # one-off override
#>
function Use-ModelProfile {
  param(
    [string]$Name,
    [string]$Fast,
    [string]$Decision,
    [string]$SecretsDir = (Join-Path $PSScriptRoot '..\docker\secrets')
  )
  $file = Join-Path $SecretsDir 'model-profiles.json'
  if (-not (Test-Path $file)) { $file = Join-Path $PSScriptRoot 'model-profiles.json' }
  $cfg = Get-Content $file -Raw | ConvertFrom-Json
  if (-not $Name) { $Name = $cfg.default }
  $p = $cfg.profiles.$Name
  if (-not $p) { throw "Unknown model profile '$Name'. Known: $(($cfg.profiles.PSObject.Properties.Name) -join ', ')" }
  if (-not $Fast) { $Fast = $p.fast }
  if (-not $Decision) { $Decision = $p.decision }
  $env:DEFAULT_LLM_MODEL = $Fast; $env:QUICK_THINK_LLM = $Fast; $env:DEEP_THINK_LLM = $Decision
  $env:RESEARCH_MANAGER_LLM_MODEL = $Decision; $env:TRADER_LLM_MODEL = $Decision; $env:PORTFOLIO_MANAGER_LLM_MODEL = $Decision
  [pscustomobject]@{ Profile = $Name; Fast = $Fast; Decision = $Decision }
}
