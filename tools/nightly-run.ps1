# Unattended nightly run: starts what is needed, runs nightly-brief.ps1, checks the result, writes a status file.
# Meant for Windows Task Scheduler (no AI session needed). Output: logs\nightly\run.log and logs\nightly\<date>\status.txt
param(
  # Normally taken from Compose (the published ports); pass these to point elsewhere.
  [string]$YahooUrl,
  [string]$PortfolioUrl,
  [int]$PriceRetryMinutes = 15,
  [switch]$Force   # run again even if tonight already finished
)
$ErrorActionPreference = 'Continue'
$root = Split-Path $PSScriptRoot -Parent
$date = Get-Date -Format yyyy-MM-dd
. (Join-Path $PSScriptRoot 'market-calendar.ps1')
. (Join-Path $PSScriptRoot 'service-url.ps1')
# The scheduled task fires every weekday; on a market holiday there is no new close to analyse.
if (-not $Force -and (Test-MarketHoliday (Get-Date))) { Write-Host "US market closed today ($date): nothing to analyse. Use -Force to run anyway."; exit 0 }
$nightly = Join-Path $root 'logs\nightly'
$outDir = Join-Path $nightly $date
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
# Two launchers (Task Scheduler and the Claude scheduled task) may both fire; only the first one does the work.
$statusFile = Join-Path $outDir 'status.txt'
if (-not $Force -and (Test-Path $statusFile)) {
  $first = [string](Get-Content $statusFile -TotalCount 1)
  if ($first -notmatch 'PROBLEMS|FAILED') { Write-Host "Tonight's run already finished ($statusFile). Use -Force to run again."; exit 0 }
}
# ...and while the first one is still working, the second must not start a parallel run (it doubles the model
# calls and both write the ledger and the page). A lock whose process is gone, or older than the task's 5-hour
# limit, is stale.
$runLock = Join-Path $outDir 'run.lock'
if (Test-Path $runLock) {
  $holder = [string](Get-Content $runLock -TotalCount 1)
  $alive = $holder -match '^\d+$' -and (Get-Process -Id ([int]$holder) -ErrorAction SilentlyContinue)
  if ($alive -and (Get-Item $runLock).LastWriteTime -gt (Get-Date).AddHours(-5)) { Write-Host "Tonight's run is already in progress (process $holder)."; exit 0 }
}
Set-Content -Path $runLock -Value $PID -Encoding ascii
Start-Transcript -Path (Join-Path $nightly 'run.log') -Force | Out-Null
Set-Location $root
$problems = New-Object System.Collections.Generic.List[string]

function Notify([string]$title, [string]$text) {
  try {
    [void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
    $tpl = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
    $nodes = $tpl.GetElementsByTagName('text')
    [void]$nodes.Item(0).AppendChild($tpl.CreateTextNode($title))
    [void]$nodes.Item(1).AppendChild($tpl.CreateTextNode($text))
    $toast = [Windows.UI.Notifications.ToastNotification]::new($tpl)
    [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('Nightly stock brief').Show($toast)
  } catch { Write-Warning "Toast failed: $($_.Exception.Message)" }
}
function Test-Url([string]$u) { try { Invoke-WebRequest -Uri $u -UseBasicParsing -TimeoutSec 5 | Out-Null; $true } catch { $false } }

# 1. Docker Desktop and Ollama must be up.
& docker info *> $null
if ($LASTEXITCODE -ne 0) {
  $dd = 'C:\Program Files\Docker\Docker\Docker Desktop.exe'
  if (Test-Path $dd) { Start-Process $dd }
  $deadline = (Get-Date).AddMinutes(5)
  do { Start-Sleep -Seconds 15; & docker info *> $null } while ($LASTEXITCODE -ne 0 -and (Get-Date) -lt $deadline)
  if ($LASTEXITCODE -ne 0) { $problems.Add('Docker Desktop did not start within 5 minutes') }
}
$ollamaTags = $null
try { $ollamaTags = "$(Get-Endpoint 'OLLAMA_HOST_URL')/api/tags" } catch { $problems.Add($_.Exception.Message) }
if ($ollamaTags -and -not (Test-Url $ollamaTags)) {
  Start-Process ollama -ArgumentList 'serve' -WindowStyle Hidden
  $deadline = (Get-Date).AddMinutes(2)
  while (-not (Test-Url $ollamaTags) -and (Get-Date) -lt $deadline) { Start-Sleep -Seconds 5 }
  if (-not (Test-Url $ollamaTags)) { $problems.Add('Ollama is not answering at OLLAMA_HOST_URL') }
}
if ($problems.Count -gt 0) {
  $msg = "FAILED before the run: " + ($problems -join '; ')
  Set-Content -Path (Join-Path $outDir 'status.txt') -Value $msg -Encoding utf8
  Notify 'Nightly stock brief failed' $msg
  Remove-Item $runLock -ErrorAction SilentlyContinue
  Stop-Transcript | Out-Null
  exit 1
}
# The quote service runs in Docker; bring it up if it is not answering.
# Through compose.ps1: plain `docker compose` lacks the secrets and refuses to interpolate the file.
$resolvedYahoo = $null
$deadline = (Get-Date).AddMinutes(3)
while (-not $resolvedYahoo -and (Get-Date) -lt $deadline) {
  try { $resolvedYahoo = Get-ServiceUrl -Service yahoo-finance -Url $YahooUrl }
  catch {
    & (Join-Path $PSScriptRoot 'compose.ps1') up -d yahoo-finance *> $null
    Start-Sleep -Seconds 10
  }
}
if (-not $resolvedYahoo) {
  $msg = 'FAILED before the run: the yahoo-finance service did not come up'
  Set-Content -Path (Join-Path $outDir 'status.txt') -Value $msg -Encoding utf8
  Notify 'Nightly stock brief failed' $msg
  Remove-Item $runLock -ErrorAction SilentlyContinue
  Stop-Transcript | Out-Null
  exit 1
}
$YahooUrl = $resolvedYahoo
if (-not (Test-Url "$YahooUrl/health")) {
  & (Join-Path $PSScriptRoot 'compose.ps1') up -d yahoo-finance *> $null
  Start-Sleep -Seconds 20
}

# 1c. Image service for the Professor's slide pictures (optional). Starts Forge only when a launch command is set in
# the gitignored docker/secrets/art-profiles.json; a public clone has none, so the slides fall back to the code-drawn owl.
# Non-fatal and run before the brief so Forge is ready by the time the art step runs at the end of nightly-brief.ps1.
try { & (Join-Path $PSScriptRoot 'start-forge.ps1') } catch { Write-Warning "Forge start step threw: $($_.Exception.Message)" }

. (Join-Path $PSScriptRoot 'watchlist.ps1')
$wlChanges = @(); $wlStart = @()
try { $null = Initialize-Watchlist } catch { $wlStart = @("Watchlist could not be started: $($_.Exception.Message)") }
try { $wlChanges = @(Apply-WatchlistRequests) } catch { $wlChanges = @("Watchlist changes could not be applied: $($_.Exception.Message)") }
if (Test-StarterWatchlist) { $wlStart += 'Watchlist is still the starter list: choose your own stocks in data\watchlist\watchlist.json' }
$wlChanges = @($wlStart) + @($wlChanges)
$wlRun = Get-Watchlist -Date $date
if (-not $wlRun) { $wlRun = [pscustomobject]@{ Core = @(1..12); Brands = @(1..12); Once = @() } }

# 1b. Paper portfolios: make sure the service is up, then ask it for tonight's screen and news picks.
$pfLines = @()
function Post-Portfolio([string]$path, $body, [int]$timeout = 600) {
  $bytes = [Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Compress))
  (Invoke-RestMethod "$portfolioUrl$path" -Method Post -ContentType 'application/json; charset=utf-8' -Body $bytes -TimeoutSec $timeout).data
}
# Its /health answers only once Postgres does. After a cold Docker start, Postgres must be started with it (so no
# --no-deps) and can take a few minutes; a fixed wait asked for the picks while the service still had no database.
try { $portfolioUrl = Get-ServiceUrl -Service portfolio-service -Path '/api/portfolio' -Url $PortfolioUrl }
catch {
  & (Join-Path $PSScriptRoot 'compose.ps1') up -d portfolio-service *> $null
  $deadline = (Get-Date).AddMinutes(5)
  while (-not $portfolioUrl -and (Get-Date) -lt $deadline) {
    try { $portfolioUrl = Get-ServiceUrl -Service portfolio-service -Path '/api/portfolio' -Url $PortfolioUrl } catch { Start-Sleep -Seconds 10 }
  }
  if (-not $portfolioUrl) { throw 'The portfolio service did not come up; see .\tools\compose.ps1 logs portfolio-service.' }
}
if (-not (Test-Url "$portfolioUrl/health")) {
  & (Join-Path $PSScriptRoot 'compose.ps1') up -d portfolio-service *> $null
  $deadline = (Get-Date).AddMinutes(5)
  while (-not (Test-Url "$portfolioUrl/health") -and (Get-Date) -lt $deadline) { Start-Sleep -Seconds 10 }
}
# The news picks come from the news service, which nothing above starts: after a cold start it was still coming up when
# the picks were asked for, and the night went without them (2026-12-29). Non-fatal: the screen picks do not need it.
try { if (-not (Wait-Service -Service news-aggregator)) { $pfLines += 'Pick sources: the news service did not answer within 3 minutes' } }
catch { $pfLines += "Pick sources: the news service could not be checked: $($_.Exception.Message)" }
$extra = @()
try {
  try { $src = Post-Portfolio '/sources/tonight' @{ date = $date } }
  catch { Write-Host "Pick sources: first try failed ($($_.Exception.Message)); retrying in 60 s."; Start-Sleep -Seconds 60; $src = Post-Portfolio '/sources/tonight' @{ date = $date } }
  $extra = @(@($src.screen | ForEach-Object { "$($_.ticker):screen" }) + @($src.news | ForEach-Object { "$($_.ticker):news" }))
  if ($extra.Count) { $pfLines += "Extra picks tonight: $($extra -join ', ')" }
  foreach ($n in @($src.notes)) { if ($n -and $n -notmatch 'already chosen') { $pfLines += "Pick sources: $n" } }
} catch { $pfLines += "Pick sources failed (watchlist only tonight): $($_.Exception.Message)" }

# 2. The run itself (about 70 to 90 minutes).
$sw = [Diagnostics.Stopwatch]::StartNew()
try { & (Join-Path $PSScriptRoot 'nightly-brief.ps1') -YahooUrl $YahooUrl -ExtraTickers $extra } catch { $problems.Add("nightly-brief.ps1 threw: $($_.Exception.Message)") }

# 3. Check the data; if prices are missing, wait and rebuild from the same model output without re-running the models.
function Read-Rows { $f = Join-Path $outDir 'brief-data.json'; if (Test-Path $f) { @(Get-Content $f -Raw | ConvertFrom-Json) } else { @() } }
$rows = Read-Rows
$noPrice = @($rows | Where-Object { -not $_.price })
if ($rows.Count -gt 0 -and $noPrice.Count -gt 0) {
  Write-Host "Missing prices for $($noPrice.Count) rows; waiting $PriceRetryMinutes minutes, then rebuilding."
  Start-Sleep -Seconds ($PriceRetryMinutes * 60)
  $evalRoot = Join-Path $root 'logs\eval'
  $newest = Get-ChildItem $evalRoot -Directory | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if ($newest) { try { & (Join-Path $PSScriptRoot 'nightly-brief.ps1') -YahooUrl $YahooUrl -ReuseEvalDir $newest.FullName -ExtraTickers $extra } catch { $problems.Add("rebuild threw: $($_.Exception.Message)") } }
  $rows = Read-Rows
  $noPrice = @($rows | Where-Object { -not $_.price })
}
$expected = @($wlRun.Core).Count + @($wlRun.Brands).Count + @($extra).Count
if ($rows.Count -ne $expected) { $problems.Add("expected $expected rows, found $($rows.Count)") }
if ($noPrice.Count -gt 0) { $problems.Add("no price for: " + (($noPrice | ForEach-Object { $_.ticker }) -join ', ')) }
$js = Join-Path $outDir 'brief-data.js'
if (-not (Test-Path $js) -or (Get-Item $js).LastWriteTime.Date -ne (Get-Date).Date) { $problems.Add('brief-data.js was not written today') }
$nj = Join-Path $nightly 'nights.js'
if (-not (Test-Path $nj) -or -not (Select-String -Path $nj -Pattern $date -Quiet)) { $problems.Add("nights.js does not list $date") }

# 3b. Scorecard of past calls (non-fatal: a failure here only leaves the previous scorecard.json in place).
try {
  Push-Location (Join-Path $root 'services\web-api')
  $env:YAHOO_URL = $YahooUrl
  & npm run score *> (Join-Path $nightly 'score.log')
  if ($LASTEXITCODE -ne 0) { Write-Warning "Scorecard step failed; see logs\nightly\score.log" }
} catch { Write-Warning "Scorecard step threw: $($_.Exception.Message)" } finally { Pop-Location }
# 3b2. Snapshot what the stock pages know tonight, so this night can be reopened as it was (non-fatal).
try {
  Push-Location (Join-Path $root 'services\web-api')
  $env:WEB_API_URL = Get-ServiceUrl -Service web-api
  $env:PORTFOLIO_API_URL = $portfolioUrl
  & npm run snapshot -- $date *> (Join-Path $nightly 'snapshot.log')   # this run's date: without it a night with no ledger rows would overwrite the previous night's snapshots
  if ($LASTEXITCODE -ne 0) { Write-Warning "Snapshot step incomplete; see logs\nightly\snapshot.log" }
} catch { Write-Warning "Snapshot step threw: $($_.Exception.Message)" } finally { Pop-Location }
# 3c. Paper portfolios: fills, exit and risk rules, shadow portfolio, snapshots (non-fatal).
try {
  $pn = Post-Portfolio '/jobs/nightly' @{ date = $date } 900
  $s = $pn.summary
  if ($pn.status -eq 'ok') {
    $pfLines += "Portfolios: $($s.fills) orders filled, $($s.alerts) new alerts, shadow opened $($s.shadowOpened) and closed $($s.shadowClosed)"
  } else { $pfLines += "Portfolio step failed: $(@($s.notes) -join '; ')" }
} catch { $pfLines += "Portfolio step failed: $($_.Exception.Message)" }
# 3d. Price history and the measured chance of each call (non-fatal).
try {
  $ch = Post-Portfolio '/jobs/chances' @{ date = $date } 900
  $pfLines += "Measured chances: $($ch.saved) saved, price history updated for $($ch.prices.stocks) stocks"
  if (@($ch.noHistory).Count) { $pfLines += "Too little price history for a chance: $(@($ch.noHistory) -join ', ')" }
  foreach ($n in @($ch.prices.notes)) { if ($n) { $pfLines += "Price history: $n" } }
} catch { $pfLines += "Measured chances failed: $($_.Exception.Message)" }
try { & (Join-Path $PSScriptRoot 'portfolio-worker.ps1') -PortfolioUrl $portfolioUrl -YahooUrl $YahooUrl -MaxJobs 5 -FromNightly | Out-Host } catch { $pfLines += "Re-analysis step failed: $($_.Exception.Message)" }
# 3e. A/B test under measurement: tonight's tickers again, once without and once with the cooloff adjustment (non-fatal,
#     about 1 minute a ticker per arm). Both arms leave social data out, so tonight's own calls (live social) are not the
#     control. Set on each run, so the container keeps tonight's settings; logs go to logs\eval\<stamp>-<arm>-<date>,
#     never to the ledger. Score with: python tools\score-arms.py. Remove this step once cooloff is decided.
if ($rows.Count -gt 0) {
  $armTickers = @($rows | ForEach-Object { [string]$_.ticker } | Where-Object { $_ } | Select-Object -Unique)
  foreach ($arm in @(@{ Name = 'control'; Adj = 'all' }, @{ Name = 'cooloff'; Adj = 'all,cooloff' })) {
    try {
      & (Join-Path $PSScriptRoot 'eval-decisions.ps1') -Tickers $armTickers -Repeats 1 -Date $date -Adjustments $arm.Adj -NoReview -Label "$($arm.Name)-$date" *> (Join-Path $outDir "$($arm.Name)-arm.log")
      $pfLines += "A/B arm $($arm.Name): $($armTickers.Count) tickers (logs\eval\*-$($arm.Name)-$date)"
    } catch { $pfLines += "A/B arm $($arm.Name) failed: $($_.Exception.Message)" }
  }
}
if ((Get-Date $date).DayOfWeek -eq 'Friday') {
  try { $rv = Post-Portfolio '/jobs/weekly-review' @{ weekEnding = $date } 900; $pfLines += "Weekly review written$(if (-not $rv.model) { ' (numbers only: the model could not be reached)' })" }
  catch { $pfLines += "Weekly review failed: $($_.Exception.Message)" }
}
# 4. Summary written from the data (no model needed).
$lines = @()
if ($rows.Count -gt 0) {
  $by = $rows | Group-Object label | ForEach-Object { "$($_.Name): $($_.Count)" }
  $climb = @($rows | Where-Object { $_.trigger_type -eq 'breakout' }).Count
  $dip = @($rows | Where-Object { $_.trigger_type -eq 'pullback' }).Count
  $inside = @($rows | Where-Object { $null -ne $_.trigger_days -and $_.trigger_days -lt 0.5 }).Count
  $mv = $rows | Where-Object { $null -ne $_.day_pct } | Sort-Object { [math]::Abs([double]$_.day_pct) } -Descending | Select-Object -First 1
  $lines += "Calls: " + ($by -join '; ') + " | wait for climb (breakout): $climb, wait for dip (pullback): $dip"
  $lines += "Triggers inside half a typical day of movement: $inside of $($rows.Count)"
  if ($mv) { $lines += "Biggest mover: $($mv.ticker) $($mv.day_pct)%" }
}
foreach ($c in $wlChanges) { $lines += $c }
foreach ($c in $pfLines) { $lines += $c }
$lines += "Page: $(Join-Path $nightly 'latest.html')"
$lines += "Took $([int]$sw.Elapsed.TotalMinutes) minutes"
if ($problems.Count -gt 0) { $lines = @("PROBLEMS: " + ($problems -join ' | ')) + $lines }
Set-Content -Path (Join-Path $outDir 'status.txt') -Value $lines -Encoding utf8
if ($problems.Count -eq 0 -and @($wlRun.Once).Count -gt 0) { Remove-OnceStocks -Tickers $wlRun.Once; $lines += "Removed one-time stocks: $(@($wlRun.Once) -join ', ')"; Set-Content -Path (Join-Path $outDir 'status.txt') -Value $lines -Encoding utf8 }
$lines | ForEach-Object { Write-Host $_ }
if ($problems.Count -gt 0) { Notify 'Nightly stock brief had problems' ($problems -join '; ') } else { Notify 'Nightly stock brief ready' $lines[0] }
Remove-Item $runLock -ErrorAction SilentlyContinue
Stop-Transcript | Out-Null
exit ([int]($problems.Count -gt 0))
