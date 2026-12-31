<#
.SYNOPSIS
  Scores the decision ledger: forward return of each past call, grouped by call label and confidence band.

.DESCRIPTION
  Reads data/ledger/decisions.jsonl, fetches the latest price from the local yahoo-finance service and
  reports, per call type, how the price moved since the call. Needs a few weeks of nightly runs before the
  numbers mean anything. Paper analysis only.

.EXAMPLE
  .\tools\score-ledger.ps1 -MinDays 5
#>
param(
  [int]$MinDays = 5,
  # Normally taken from Compose (the published port); pass -YahooUrl to point elsewhere.
  [string]$YahooUrl
)
$root = Split-Path $PSScriptRoot -Parent
. (Join-Path $PSScriptRoot 'service-url.ps1')
$YahooUrl = Get-ServiceUrl -Service yahoo-finance -Url $YahooUrl
$file = Join-Path $root 'data/ledger/decisions.jsonl'
if (-not (Test-Path $file)) { Write-Host 'No ledger yet.'; exit 0 }
$entries = Get-Content $file | Where-Object { $_.Trim() } | ForEach-Object { $_ | ConvertFrom-Json }
$prices = @{}
$scored = foreach ($e in $entries) {
  $age = ((Get-Date) - [datetime]$e.date).Days
  if ($age -lt $MinDays -or -not $e.price) { continue }
  if (-not $prices.ContainsKey($e.ticker)) {
    try { $prices[$e.ticker] = [double](Invoke-RestMethod "$YahooUrl/api/quote/$($e.ticker)" -TimeoutSec 40).data.regularMarketPrice } catch { $prices[$e.ticker] = $null }
  }
  if (-not $prices[$e.ticker]) { continue }
  [pscustomobject]@{
    Date = $e.date; Ticker = $e.ticker; Label = $e.label; Conf = [double]$e.confidence
    Street = $e.street
    Band = if ([double]$e.confidence -ge 0.7) { '0.70+' } elseif ([double]$e.confidence -ge 0.6) { '0.60-0.69' } else { '<0.60' }
    Days = $age; RetPct = [math]::Round(($prices[$e.ticker] / [double]$e.price - 1) * 100, 2)
  }
}
if (-not $scored) { Write-Host "No calls old enough to score returns yet (need at least $MinDays days)." }
if ($scored) {
Write-Host "`n=== By call ==="
$scored | Group-Object Label | ForEach-Object { [pscustomobject]@{ Call = $_.Name; N = $_.Count; AvgRetPct = [math]::Round(($_.Group | Measure-Object RetPct -Average).Average, 2); UpShare = '{0:P0}' -f (@($_.Group | Where-Object RetPct -gt 0).Count / $_.Count) } } | Format-Table -AutoSize
Write-Host "=== By confidence band ==="
$scored | Group-Object Band | ForEach-Object { [pscustomobject]@{ Band = $_.Name; N = $_.Count; AvgRetPct = [math]::Round(($_.Group | Measure-Object RetPct -Average).Average, 2); UpShare = '{0:P0}' -f (@($_.Group | Where-Object RetPct -gt 0).Count / $_.Count) } } | Format-Table -AutoSize
# --- Confidence calibration: do the stated confidences mean anything? Actionable calls only (Buy now / Short).
# A hit = the price moved the way the call needed. Raw returns since the call, not vs SPY. ---
$acting = @($scored | Where-Object { $_.Label -in @('Buy now', 'Short (bet price falls)') })
if ($acting.Count) {
  Write-Host "=== Confidence calibration (actionable calls) ==="
  $bands = @(
    @{ Name = '<0.50'; Test = { param($c) $c -lt 0.50 } },
    @{ Name = '0.50-0.55'; Test = { param($c) $c -ge 0.50 -and $c -lt 0.55 } },
    @{ Name = '0.55-0.60'; Test = { param($c) $c -ge 0.55 -and $c -lt 0.60 } },
    @{ Name = '0.60-0.70'; Test = { param($c) $c -ge 0.60 -and $c -lt 0.70 } },
    @{ Name = '>=0.70'; Test = { param($c) $c -ge 0.70 } }
  )
  $calibration = @()
  foreach ($band in $bands) {
    $g = @($acting | Where-Object { & $band.Test $_.Conf })
    if (-not $g.Count) { continue }
    $hits = @($g | Where-Object { if ($_.Label -like 'Short*') { $_.RetPct -lt 0 } else { $_.RetPct -gt 0 } }).Count
    $calibration += [pscustomobject]@{ Band = $band.Name; N = $g.Count; HitRate = '{0:P0}' -f ($hits / $g.Count); AvgRetPct = [math]::Round(($g | Measure-Object RetPct -Average).Average, 2) }
  }
  $calibration | Format-Table -AutoSize
  $overallHits = @($acting | Where-Object { if ($_.Label -like 'Short*') { $_.RetPct -lt 0 } else { $_.RetPct -gt 0 } }).Count
  Write-Host ("All actionable calls: N={0}, mean confidence {1:N2}, overall hit rate {2:P0}" -f $acting.Count, ($acting | Measure-Object Conf -Average).Average, ($overallHits / $acting.Count))
  Write-Host "Hold rows are excluded (no directional claim). Hit rate is vs 0%, not vs SPY."
}
# --- New positions vs the street: only calls made after the street flag was added carry it. ---
$streetRows = @($scored | Where-Object { $_.Street })
if ($streetRows.Count) {
  Write-Host "=== New positions vs the street (context, not a filter) ==="
  $streetRows | Group-Object Street | ForEach-Object { [pscustomobject]@{ Street = $_.Name; N = $_.Count; AvgRetPct = [math]::Round(($_.Group | Measure-Object RetPct -Average).Average, 2); UpShare = '{0:P0}' -f (@($_.Group | Where-Object RetPct -gt 0).Count / $_.Count) } } | Format-Table -AutoSize
  Write-Host "'none' means no street lean (a hold-rated or unrated stock). Rows from before the flag existed are not counted."
}
}

# --- Where does "wait" come from, and is it changing? Share of calls per stage that say wait, by week. ---
$withStance = @($entries | Where-Object { $_.stance })
if ($withStance.Count) {
  Write-Host "=== Share of calls saying 'wait', by stage and week ==="
  $withStance | Group-Object { $d = [datetime]$_.date; $d.AddDays(-[int]$d.DayOfWeek).ToString('yyyy-MM-dd') } | Sort-Object Name | ForEach-Object {
    $g = $_.Group; $n = $g.Count
    [pscustomobject]@{ WeekOf = $_.Name; N = $n
      Market = '{0:P0}' -f (@($g | Where-Object { $_.stance.market -eq 'wait' }).Count / $n)
      ResearchMgr = '{0:P0}' -f (@($g | Where-Object { $_.stance.rm -eq 'wait' }).Count / $n)
      Trader = '{0:P0}' -f (@($g | Where-Object { $_.stance.trader -eq 'wait' }).Count / $n)
      PortfolioMgr = '{0:P0}' -f (@($g | Where-Object { $_.stance.pm -eq 'wait' }).Count / $n) }
  } | Format-Table -AutoSize
}

# --- Did waiting pay? For each pending buy with a trigger price: was the trigger reached, and how does
#     "buy at the call price" compare with "buy only if the trigger is reached" (unfilled = 0% return)? ---
$pending = @($entries | Where-Object { $_.action_now -eq 'wait_for_trigger' -and $_.trigger_price -and $_.price -and ((Get-Date) - [datetime]$_.date).Days -ge $MinDays })
if ($pending.Count) {
  $res = foreach ($e in $pending) {
    try {
      $start = ([datetime]$e.date).AddDays(1).ToString('yyyy-MM-dd'); $end = (Get-Date).AddDays(1).ToString('yyyy-MM-dd')
      $csv = Invoke-RestMethod "$YahooUrl/api/historical/$($e.ticker)?startDate=$start&endDate=$end" -TimeoutSec 40
      $bars = foreach ($l in ($csv -split "`n")) { if ($l -match '^\d{4}-\d\d-\d\d,') { $c = $l -split ','; [pscustomobject]@{ High = [double]$c[2]; Low = [double]$c[3]; Close = [double]$c[4] } } }
      if (-not $bars) { continue }
      $trig = [double]$e.trigger_price; $p0 = [double]$e.price; $last = @($bars)[-1].Close
      $hit = if ($trig -lt $p0) { @($bars | Where-Object { $_.Low -le $trig }).Count -gt 0 } else { @($bars | Where-Object { $_.High -ge $trig }).Count -gt 0 }
      [pscustomobject]@{ Ticker = $e.ticker; Date = $e.date; Kind = if ($trig -lt $p0) { 'pullback' } else { 'breakout' }
        GapPct = [math]::Round(($trig / $p0 - 1) * 100, 2); Filled = $hit
        NowRetPct = [math]::Round(($last / $p0 - 1) * 100, 2); WaitRetPct = if ($hit) { [math]::Round(($last / $trig - 1) * 100, 2) } else { 0 } }
    } catch { }
  }
  if ($res) {
    Write-Host "=== Pending buys: did waiting pay? ==="
    $res | Group-Object Kind | ForEach-Object { $g = $_.Group
      [pscustomobject]@{ Kind = $_.Name; N = $g.Count; FillRate = '{0:P0}' -f (@($g | Where-Object Filled).Count / $g.Count)
        AvgGapPct = [math]::Round(($g | Measure-Object GapPct -Average).Average, 2)
        BuyNowAvgPct = [math]::Round(($g | Measure-Object NowRetPct -Average).Average, 2)
        WaitAvgPct = [math]::Round(($g | Measure-Object WaitRetPct -Average).Average, 2) } } | Format-Table -AutoSize
    Write-Host "BuyNowAvgPct above WaitAvgPct means waiting cost money (missed moves); below means waiting helped."
  }
}