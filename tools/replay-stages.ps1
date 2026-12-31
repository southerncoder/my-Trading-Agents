<#
.SYNOPSIS
  Stage-frozen A/B test: runs the pipeline again from one stage on, on saved states, once per arm and repeat.

.DESCRIPTION
  Every earlier stage's output is kept exactly as it was, so repeats of one arm differ only through the stages that ran
  again (their own noise, the A/A floor), and two arms differ only through the prompt setting they change.
  States come from tools/archive-states.py (archived nights) or from eval runs (eval-decisions.ps1 saves
  <ticker>-<n>.state.json beside each log). They must sit under logs/ or data/, which the container mounts.
  Each arm runs with its own ANALYSIS_ADJUSTMENTS on each exec, so the container is never recreated.
  Results: logs/replay-stages/<stamp>-<name>/<arm>.jsonl; score them with python tools/score-replay.py <that folder>.
  Social data stays off: the frozen states already hold the social report.

.PARAMETER Arms
  name=adjustments pairs separated by semicolons, e.g. 'control=all;cooloff=all,cooloff'. One arm alone is an A/A run.

.PARAMETER Resume
  A logs/replay-stages/<folder> to continue: finished runs are kept, failed ones are tried again.

.EXAMPLE
  python tools/archive-states.py --out logs/replay-stages/states/dec --since 2026-12-01 --adjustments all --limit 120
  .\tools\replay-stages.ps1 -States logs/replay-stages/states/dec -From trader -Repeats 3 -Arms 'control=all' -Name aa-trader
#>
param(
  [Parameter(Mandatory)][string]$States,
  [Parameter(Mandatory)][ValidateSet('bull', 'bear', 'research_manager', 'trader', 'risky', 'safe', 'neutral', 'portfolio_manager')][string]$From,
  [Parameter(Mandatory)][string]$Arms,
  [int]$Repeats = 3,
  [int]$Parallel = 4,
  [string]$Name = $From,
  [string]$Resume
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path

function ConvertTo-ContainerPath([string]$hostPath) {
  $full = (Resolve-Path $hostPath).Path
  foreach ($dir in 'logs', 'data') {
    $base = Join-Path $root $dir
    if ($full.StartsWith($base, [StringComparison]::OrdinalIgnoreCase)) {
      return "/app/$dir" + $full.Substring($base.Length).Replace('\', '/')
    }
  }
  throw "$hostPath is not under logs/ or data/, so the container cannot read it."
}

$armList = @($Arms.Split(';') | Where-Object { $_.Trim() } | ForEach-Object {
    # not $name: PowerShell names ignore case, so it would overwrite -Name
    $armName, $adj = $_.Split('=', 2)
    if (-not $armName -or $null -eq $adj -or $armName -notmatch '^[a-z0-9_-]+$') { throw "Arm '$_' is not name=adjustments (name: lower-case letters, digits, - or _)" }
    [pscustomobject]@{ Name = $armName.Trim(); Adjustments = $adj.Trim() }
  })
if (@($armList.Name | Select-Object -Unique).Count -ne $armList.Count) { throw 'Two arms share a name.' }

$outDir = if ($Resume) { (Resolve-Path $Resume).Path } else { Join-Path $root "logs/replay-stages/$(Get-Date -Format yyyyMMdd-HHmmss)-$Name" }
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$statesIn = ConvertTo-ContainerPath $States
$outIn = ConvertTo-ContainerPath $outDir
@{ states = $States; from = $From; repeats = $Repeats; arms = $armList; started = (Get-Date -Format o) } |
  ConvertTo-Json -Depth 4 | Out-File -Encoding utf8 (Join-Path $outDir 'plan.json')

foreach ($arm in $armList) {
  Write-Host "== arm $($arm.Name) (ANALYSIS_ADJUSTMENTS=$($arm.Adjustments)) from $From, $Repeats repeats"
  $log = Join-Path $outDir "$($arm.Name).log"
  # docker writes notes to stderr; under 'Stop' the first one would end the run
  $ErrorActionPreference = 'Continue'
  & (Join-Path $PSScriptRoot 'compose.ps1') exec -T -e "ANALYSIS_ADJUSTMENTS=$($arm.Adjustments)" -e 'SOCIAL_DATA=off' -e 'LOG_LEVEL=error' trading-agents sh -c "cd /app && node cli.js replay-stage --from $From --repeats $Repeats --parallel $Parallel --arm $($arm.Name) --out $outIn/$($arm.Name).jsonl $statesIn" *>&1 |
    Out-File -Encoding utf8 $log
  $exit = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'
  if ($exit -ne 0) { Write-Host "  arm $($arm.Name) stopped with exit code $exit; see $log (run again with -Resume $outDir)" }
  $failed = @(Select-String -Path $log -Pattern ': FAILED ').Count
  Write-Host ("  {0} runs done, {1} failed" -f @(Select-String -Path $log -Pattern ': done in ').Count, $failed)
}
Write-Host "Results: $outDir`nScore: python tools/score-replay.py $outDir"
