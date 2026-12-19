<#
.SYNOPSIS
  Dot-source to get Use-ModelProfile: sets the LLM env vars every service reads from your own
  docker/secrets/model-profiles.json (gitignored) or, without one, the starter tools/model-profiles.json.

  A profile has a 'fast' and a 'decision' model and, optionally, 'agents': a model for any single agent.

.EXAMPLE
  . .\tools\model-profile.ps1
  Use-ModelProfile -Name cloud
  Use-ModelProfile -Name cloud -Decision 'some-other-model' -Agents @{ news_analyst = 'another-model' }   # one-off override
#>
# Each agent, and which of the two shared models it uses when it has none of its own.
$script:ModelAgents = [ordered]@{
  market_analyst = 'fast'; social_analyst = 'fast'; news_analyst = 'fast'; fundamentals_analyst = 'fast'
  bull_researcher = 'fast'; bear_researcher = 'fast'; research_manager = 'decision'; trader = 'decision'
  risky_analyst = 'fast'; safe_analyst = 'fast'; neutral_analyst = 'fast'; portfolio_manager = 'decision'
  professor = 'decision'; professor_illustrator = 'fast'
}

function Get-ModelEnvNames { 'DEFAULT_LLM_MODEL', 'QUICK_THINK_LLM', 'DEEP_THINK_LLM'; $script:ModelAgents.Keys | ForEach-Object { "$($_.ToUpper())_LLM_MODEL" } }

function Use-ModelProfile {
  param(
    [string]$Name,
    [string]$Fast,
    [string]$Decision,
    [hashtable]$Agents = @{},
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
  $own = @{}
  if ($p.agents) { foreach ($x in $p.agents.PSObject.Properties) { $own[$x.Name] = $x.Value } }
  foreach ($k in $Agents.Keys) { $own[$k] = $Agents[$k] }
  $unknown = @($own.Keys | Where-Object { -not $script:ModelAgents.Contains($_) })
  if ($unknown) { throw "Unknown agent '$($unknown -join "', '")' in model profile '$Name'. Known: $($script:ModelAgents.Keys -join ', ')" }

  $env:DEFAULT_LLM_MODEL = $Fast; $env:QUICK_THINK_LLM = $Fast; $env:DEEP_THINK_LLM = $Decision
  $models = [ordered]@{}
  foreach ($a in $script:ModelAgents.Keys) {
    $models[$a] = if ($own[$a]) { $own[$a] } elseif ($script:ModelAgents[$a] -eq 'decision') { $Decision } else { $Fast }
    [Environment]::SetEnvironmentVariable("$($a.ToUpper())_LLM_MODEL", $models[$a])
  }
  [pscustomobject]@{ Profile = $Name; Fast = $Fast; Decision = $Decision; Agents = $models }
}
