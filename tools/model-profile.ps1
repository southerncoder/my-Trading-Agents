<#
.SYNOPSIS
  Dot-source to get Use-ModelProfile: sets the LLM env vars every service reads from your own
  docker/secrets/model-profiles.json (gitignored; copy tools/model-profiles.example.json). No model is built in: it stops
  when the file or a model is missing.

  A profile has a 'fast' and a 'decision' model, 'memory' and 'embedding' (the memory graph's models) and, optionally,
  'agents' (a model for any single agent).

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

function Get-ModelEnvNames { 'DEFAULT_LLM_MODEL', 'QUICK_THINK_LLM', 'DEEP_THINK_LLM', 'GRAPHITI_LLM_MODEL', 'EMBEDDING_MODEL'; $script:ModelAgents.Keys | ForEach-Object { "$($_.ToUpper())_LLM_MODEL" } }

function Use-ModelProfile {
  param(
    [string]$Name,
    [string]$Fast,
    [string]$Decision,
    [hashtable]$Agents = @{},
    [string]$SecretsDir = (Join-Path $PSScriptRoot '..\docker\secrets')
  )
  $file = Join-Path $SecretsDir 'model-profiles.json'
  if (-not (Test-Path $file)) {
    throw 'No docker/secrets/model-profiles.json. Copy tools/model-profiles.example.json there and fill in your models.'
  }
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
  # A <model> left over from the example is not a model.
  $blank = { param($v) -not $v -or $v -match '^\s*<.*>\s*$' }
  $missing = @()
  if (& $blank $Fast) { $missing += 'fast' }
  if (& $blank $Decision) { $missing += 'decision' }
  if (& $blank $p.memory) { $missing += 'memory' }
  if (& $blank $p.embedding) { $missing += 'embedding' }
  foreach ($a in $own.Keys) { if (& $blank $own[$a]) { $missing += "agents.$a" } }
  if ($missing) { throw "Model profile '$Name' has no model for: $($missing -join ', '). Fill them in, or delete the agents you do not need" }

  $env:DEFAULT_LLM_MODEL = $Fast; $env:QUICK_THINK_LLM = $Fast; $env:DEEP_THINK_LLM = $Decision
  $env:GRAPHITI_LLM_MODEL = $p.memory; $env:EMBEDDING_MODEL = $p.embedding
  $models = [ordered]@{}
  foreach ($a in $script:ModelAgents.Keys) {
    $models[$a] = if ($own[$a]) { $own[$a] } elseif ($script:ModelAgents[$a] -eq 'decision') { $Decision } else { $Fast }
    [Environment]::SetEnvironmentVariable("$($a.ToUpper())_LLM_MODEL", $models[$a])
  }
  [pscustomobject]@{ Profile = $Name; Fast = $Fast; Decision = $Decision; Agents = $models; Memory = $env:GRAPHITI_LLM_MODEL; Embedding = $env:EMBEDDING_MODEL }
}

# For compose.ps1: the default profile, except where the caller already set a model. A shared model the caller set also
# goes to the agents that use it. Returns the caller's own values, to put back with Restore-ModelEnv.
function Enter-ModelProfile([string]$SecretsDir = (Join-Path $PSScriptRoot '..\docker\secrets')) {
  $mine = @{}
  foreach ($n in Get-ModelEnvNames) { $mine[$n] = [Environment]::GetEnvironmentVariable($n) }
  $fast = if ($mine.QUICK_THINK_LLM) { $mine.QUICK_THINK_LLM } else { $mine.DEFAULT_LLM_MODEL }
  $decision = if ($mine.DEEP_THINK_LLM) { $mine.DEEP_THINK_LLM } else { $mine.DEFAULT_LLM_MODEL }
  $null = Use-ModelProfile -Fast $fast -Decision $decision -SecretsDir $SecretsDir
  foreach ($n in $mine.Keys) { if ($mine[$n]) { [Environment]::SetEnvironmentVariable($n, $mine[$n]) } }
  $mine
}

function Restore-ModelEnv([hashtable]$Values) { foreach ($n in $Values.Keys) { [Environment]::SetEnvironmentVariable($n, $Values[$n]) } }
