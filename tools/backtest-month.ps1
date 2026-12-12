<#
.SYNOPSIS
  Replays the analysis for every trading day of one month and records each call. Paper analysis only.

.DESCRIPTION
  Runs `node cli.js analyze <ticker> <date>` inside the trading-agents container for each market day in the month,
  using whatever model profile the container was created with. Results go to logs/backtest/<stamp>/results.csv (one
  row per ticker per day, appended as it goes) with the full log of every run beside it.

  NOT POINT-IN-TIME. Prices, SEC filings and the macro backdrop are read as of each date, but the news digest, the
  social sentiment and the Yahoo fundamentals are always today's, and the model's own training data may include what
  happened after the date. A call made for an old date can therefore have seen the future. Treat the results as a
  rough look at behaviour, not as a clean backtest.

  Nothing here touches data/ledger (the real, append-only record). Memory (Graphiti) is written by the analysis run
  itself, so replayed nights can end up in it.

.EXAMPLE
  .\tools\backtest-month.ps1 -Month 2026-11 -Tickers NVDA,KO,XOM
#>
param(
  [Parameter(Mandatory)][ValidatePattern('^\d{4}-\d{2}$')][string]$Month,
  [string[]]$Tickers = @('NVDA', 'KO', 'XOM'),
  [string]$ResumeDir   # continue an earlier run's folder: rows already in its results.csv are skipped
)
$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
. (Join-Path $PSScriptRoot 'market-calendar.ps1')
$root = Split-Path $PSScriptRoot -Parent

$first = [datetime]::ParseExact("$Month-01", 'yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
$today = (Get-Date).Date
$days = 0..([datetime]::DaysInMonth($first.Year, $first.Month) - 1) | ForEach-Object { $first.AddDays($_) } |
  Where-Object { $_.DayOfWeek -notin 'Saturday', 'Sunday' -and -not (Test-MarketHoliday $_) -and $_ -lt $today }
if (-not $days) { Write-Host "No finished market days in $Month."; exit 0 }

$outDir = if ($ResumeDir) { $ResumeDir } else { Join-Path $root ("logs/backtest/{0}-{1}" -f $Month, (Get-Date -Format yyyyMMdd-HHmmss)) }
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$csv = Join-Path $outDir 'results.csv'
$done = @{}
if (Test-Path $csv) { Import-Csv $csv | ForEach-Object { $done["$($_.Date)|$($_.Ticker)"] = $true } }
Set-Content -Path (Join-Path $outDir 'README.txt') -Encoding utf8 -Value @(
  "Replay of $Month for $($Tickers -join ', ') with every data source on.",
  'NOT point-in-time: news, social sentiment and Yahoo fundamentals are always the current ones, and the model may know what came after.'
  'Prices, SEC filings and macro are as of each date. The real ledger (data/ledger) is untouched.')

$batch = (@($Tickers) | Select-Object -Unique) -join ','   # Marketstack's free plan is 100 requests a month: one request per ticker set
$total = $days.Count * $Tickers.Count; $n = 0
foreach ($day in $days) {
  $date = $day.ToString('yyyy-MM-dd')
  foreach ($t in $Tickers) {
    $n++
    if ($done["$date|$t"]) { continue }
    $log = Join-Path $outDir "$date-$t.log"
    $sw = [Diagnostics.Stopwatch]::StartNew()
    & (Join-Path $PSScriptRoot 'compose.ps1') exec -T -e "MARKETSTACK_BATCH=$batch" trading-agents sh -c "cd /app && node cli.js analyze $t $date" *>&1 |
      Out-File -Encoding utf8 $log
    $sw.Stop()
    $text = Get-Content $log -Raw
    $m = [regex]::Match($text, 'Final trading decision:\s*(BUY|HOLD|SELL)\s*\(Confidence:\s*([0-9.]+)\)')
    $am = [regex]::Matches($text, '"action_now"\s*:\s*"([a-z_]+)"')
    $tp = [regex]::Matches($text, '"trigger_price"\s*:\s*([0-9.]+)')
    $wp = [regex]::Matches($text, '"walk_away_price"\s*:\s*([0-9.]+)')
    $row = [pscustomobject]@{
      Date = $date; Ticker = $t
      Decision = if ($m.Success) { $m.Groups[1].Value } else { 'NONE' }
      Confidence = if ($m.Success) { $m.Groups[1 + 1].Value } else { '' }
      Action = if ($am.Count) { $am[$am.Count - 1].Groups[1].Value } else { '' }
      Trigger = if ($tp.Count) { $tp[$tp.Count - 1].Groups[1].Value } else { '' }
      WalkAway = if ($wp.Count) { $wp[$wp.Count - 1].Groups[1].Value } else { '' }
      Seconds = [int]$sw.Elapsed.TotalSeconds
    }
    $row | Export-Csv -NoTypeInformation -Append -Path $csv
    Write-Host ("[{0}/{1}] {2} {3}: {4} {5} {6} ({7}s)" -f $n, $total, $date, $t, $row.Decision, $row.Confidence, $row.Action, $row.Seconds)
  }
}
Write-Host "Done. Results: $csv"
