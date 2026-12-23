<#
.SYNOPSIS
  The portfolio service's adapter to the agent pipeline: analyze one ticker, return the decision with its reasoning.

.DESCRIPTION
  Runs the full pipeline once in the trading-agents container (with whatever model profile it was last started
  with), reads the Portfolio Manager's decision with the same parser the nightly run uses, adds price, averages and
  analyst target from the local yahoo-finance service, and writes one JSON object in the decision-ledger shape.
  The log is kept in logs\eval\ondemand-<stamp>\<TICKER>-1.log.

.EXAMPLE
  .\tools\analyze-ticker.ps1 -Ticker NVDA -OutFile $env:TEMP\nvda.json
#>
param(
  [switch]$LiveSocial,   # spends the monthly SentiSense allowance: for requests from the app, never for tests
  [Parameter(Mandatory)][string]$Ticker,
  [string]$Date = (Get-Date -Format yyyy-MM-dd),
  # Normally taken from Compose (the published port); pass -YahooUrl to point elsewhere.
  [string]$YahooUrl,
  [string]$OutFile,
  [string]$ModelProfile   # if set: apply this profile from docker/secrets/model-profiles.json and recreate the container
)
# Continue, not Stop: Windows PowerShell turns every stderr line of a native command (dotenv's banner, warnings)
# into an error record, and Stop would abort on the first one. Real failures are thrown explicitly below.
$ErrorActionPreference = 'Continue'
. (Join-Path $PSScriptRoot 'decision-parse.ps1')
. (Join-Path $PSScriptRoot 'service-url.ps1')
[Console]::OutputEncoding = [Text.Encoding]::UTF8   # the container writes UTF-8; the console default (code page 437) garbles punctuation

# Apply a model profile and recreate the container so this run definitely uses the requested models.
if ($ModelProfile) {
  . (Join-Path $PSScriptRoot 'model-profile.ps1')
  $prof = Use-ModelProfile -Name $ModelProfile
  Write-Host ('Profile {0}: fast={1} decision={2}' -f $prof.Profile, $prof.Fast, $prof.Decision)
  # Rebuild the image so code changes (e.g. the Professor agent) are in the container.
  & (Join-Path $PSScriptRoot 'compose.ps1') up -d --build trading-agents | Out-Null
  Start-Sleep 20
}

$Ticker = $Ticker.Trim().ToUpper()
if ($Ticker -notmatch '^[A-Z][A-Z0-9.\-]{0,9}$') { throw "Not a stock symbol: $Ticker" }
$root = Split-Path $PSScriptRoot -Parent
$dir = Join-Path $root ("logs\eval\ondemand-" + (Get-Date -Format yyyyMMdd-HHmmss) + "-$Ticker")
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$log = Join-Path $dir "$Ticker-1.log"

$sw = [Diagnostics.Stopwatch]::StartNew()
& (Join-Path $PSScriptRoot 'compose.ps1') exec -T -e "SOCIAL_DATA=$(if ($LiveSocial) { 'live' } else { 'off' })" trading-agents sh -c "cd /app && node cli.js analyze $Ticker $Date" *>&1 | Out-File -Encoding utf8 $log
$sw.Stop()
$text = Get-Content $log -Raw
if (-not $text -or $text -notmatch 'Final trading decision|"decision"') { throw "The analysis produced no decision (see $log)" }
$pmd = Read-PmDecision $text
$review = Read-ProfessorReview $text
$json = $pmd.Json

$price = $null; $ma50 = $null; $ma200 = $null; $target = $null
$YahooUrl = Get-ServiceUrl -Service yahoo-finance -Url $YahooUrl
try {
  $q = (Invoke-RestMethod "$YahooUrl/api/quote/$Ticker" -TimeoutSec 40).data
  $price = [math]::Round([double]$q.regularMarketPrice, 2)
  if ($q.fiftyDayAverage) { $ma50 = [math]::Round([double]$q.fiftyDayAverage, 2) }
  if ($q.twoHundredDayAverage) { $ma200 = [math]::Round([double]$q.twoHundredDayAverage, 2) }
  $s = (Invoke-RestMethod "$YahooUrl/api/quote-summary/${Ticker}?modules=financialData" -TimeoutSec 40).data
  $tp = Raw $s.financialData.targetMeanPrice
  if ($tp) { $target = [math]::Round([double]$tp, 2) }
} catch { Write-Warning "Market data failed for ${Ticker}: $($_.Exception.Message)" }

# A trigger or walk-away far from the price is treated as a parsing mistake and dropped (same rule as the nightly run).
$trigger = if ($pmd.Action -eq 'wait_for_trigger') { Num $json.trigger_price } else { $null }
if ($trigger -and $price -and ($trigger -lt 0.5 * $price -or $trigger -gt 1.5 * $price)) { $trigger = $null }
$walk = Num $json.walk_away_price
if ($walk -and $price -and ($walk -lt 0.4 * $price -or $walk -gt 1.6 * $price)) { $walk = $null }
$ttype = $null
if ($trigger -and $price) { $ttype = if ($json.trigger_type -eq 'event') { 'event' } elseif ($trigger -ge $price) { 'breakout' } else { 'pullback' } }

$out = [ordered]@{
  date = $Date; ticker = $Ticker; group = 'on_demand'
  profile = 'container'; fast_model = $env:MARKET_ANALYST_LLM_MODEL; decision_model = $env:PORTFOLIO_MANAGER_LLM_MODEL
  decision = $pmd.Decision; confidence = $pmd.Confidence; action_now = $pmd.Action; label = $pmd.Label
  price = $price; ma50 = $ma50; ma200 = $ma200; target = $target
  pm = $json
  educational_review = $review
  educational_infographics = Read-ProfessorInfographics $text
  trigger_price = $trigger; trigger_type = $ttype; trigger_reason = (Cut $json.trigger_reason 140); walk_away = $walk
  seconds = [int]$sw.Elapsed.TotalSeconds
  log = $log
}
# Which models the container actually ran with (env of this shell may not be set).
try {
  $ran = @{}; foreach ($l in (& docker exec trading-agents-main printenv 2>$null)) { $k, $v = $l -split '=', 2; $ran[$k] = $v }
  $out.fast_model = if ($ran['QUICK_THINK_LLM']) { $ran['QUICK_THINK_LLM'] } else { $ran['DEFAULT_LLM_MODEL'] }
  $out.decision_model = if ($ran['DEEP_THINK_LLM']) { $ran['DEEP_THINK_LLM'] } else { $ran['DEFAULT_LLM_MODEL'] }
  $out.agent_models = [ordered]@{}
  foreach ($k in ($ran.Keys | Where-Object { $_ -like '*_LLM_MODEL' -and $_ -ne 'DEFAULT_LLM_MODEL' -and $ran[$_] } | Sort-Object)) { $out.agent_models[($k -replace '_LLM_MODEL$', '').ToLower()] = $ran[$k] }
} catch { }
# Keep everything, every run (append-only archive; see tools/archive-run.py). Best effort: never block the answer.
try {
  $rowFile = Join-Path $dir 'archive-rows.json'
  ConvertTo-Json -InputObject @($out) -Depth 12 | Set-Content -Path $rowFile -Encoding utf8
  & python (Join-Path $PSScriptRoot 'archive-run.py') run --eval-dir $dir --date $Date --kind ondemand --rows $rowFile | Out-Null
} catch { Write-Warning "Run archive failed: $($_.Exception.Message)" }
# Slide illustrations (best effort). Write-Host keeps them out of this script's JSON output.
try { & python (Join-Path $PSScriptRoot 'render-professor-art.py') --date $Date --tickers $Ticker --rows (Join-Path $dir 'archive-rows.json') | ForEach-Object { Write-Host $_ } }
catch { Write-Warning "Slide art failed: $($_.Exception.Message)" }
$jsonOut = $out | ConvertTo-Json -Depth 12 -Compress
if ($OutFile) { [IO.File]::WriteAllText($OutFile, $jsonOut, (New-Object Text.UTF8Encoding($false))) }
$jsonOut
