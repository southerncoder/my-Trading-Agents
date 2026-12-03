# Refreshes tools/universe.json, the one list of stocks the system screens and the random control draws from:
# the S&P 500 (large caps) plus the S&P MidCap 400 (mid caps), about 900 stocks. Run it when you want a newer list:
#   .\tools\refresh-universe.ps1
# Sources:
#   S&P 500: the open dataset https://github.com/datasets/s-and-p-500-companies (public domain data licence),
#            which follows Wikipedia's "List of S&P 500 companies".
#   S&P 400: Wikipedia's "List of S&P 400 companies" (through the MediaWiki API; text is CC BY-SA).
# Symbols are written the way Yahoo spells them (BRK.B becomes BRK-B). A stock in both lists keeps its S&P 500 entry.
# Either list coming back short keeps the current universe.json untouched.
$ErrorActionPreference = 'Stop'
$out = Join-Path $PSScriptRoot 'universe.json'
$ua = 'my-trading-agents-universe/1.0 (personal paper-trading project)'

function Get-Sp500 {
  $url = 'https://raw.githubusercontent.com/datasets/s-and-p-500-companies/main/data/constituents.csv'
  $rows = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 60 -UserAgent $ua $url).Content | ConvertFrom-Csv
  if ($rows.Count -lt 400) { throw "Only $($rows.Count) S&P 500 rows came back; keeping the current universe.json." }
  $rows | ForEach-Object {
    [ordered]@{ ticker = ($_.Symbol.Trim().ToUpper() -replace '\.', '-'); name = $_.Security; sector = $_.'GICS Sector'; index = 'S&P 500' }
  }
}

function Get-Sp400 {
  $url = 'https://en.wikipedia.org/w/api.php?action=parse&page=List_of_S%26P_400_companies&prop=text&format=json&formatversion=2'
  $html = ((Invoke-WebRequest -UseBasicParsing -TimeoutSec 60 -UserAgent $ua $url).Content | ConvertFrom-Json).parse.text
  $strip = { param($s) [System.Net.WebUtility]::HtmlDecode(([regex]::Replace($s, '<[^>]+>', ''))).Trim() }
  # Only the constituents table (its header has Symbol and GICS); the page's "changes" table lists stocks that left.
  $table = [regex]::Matches($html, '<table.*?</table>', 'Singleline') | Where-Object { $_.Value -match '>\s*Symbol\s*<' -and $_.Value -match 'GICS' } | Select-Object -First 1
  if (-not $table) { throw 'The S&P 400 constituents table was not found; keeping the current universe.json.' }
  $out = foreach ($row in [regex]::Matches($table.Value, '<tr>(.*?)</tr>', 'Singleline')) {
    $cells = [regex]::Matches($row.Groups[1].Value, '<td[^>]*>(.*?)</td>', 'Singleline') | ForEach-Object { & $strip $_.Groups[1].Value }
    if ($cells.Count -lt 3) { continue }
    $sym = $cells[0].ToUpper()
    if ($sym -notmatch '^[A-Z][A-Z0-9.\-]{0,9}$') { continue }
    [ordered]@{ ticker = ($sym -replace '\.', '-'); name = $cells[1]; sector = $cells[2]; index = 'S&P 400' }
  }
  if (@($out).Count -lt 350) { throw "Only $(@($out).Count) S&P 400 rows came back; keeping the current universe.json." }
  $out
}

$sp500 = @(Get-Sp500)
$have = @{}
foreach ($s in $sp500) { $have[$s.ticker] = $true }
$sp400 = @(Get-Sp400 | Where-Object { -not $have.ContainsKey($_.ticker) })
$stocks = @($sp500) + @($sp400) | Sort-Object { $_.ticker }
$doc = [ordered]@{
  source  = 'S&P 500: github.com/datasets/s-and-p-500-companies (constituents.csv); S&P 400: Wikipedia, List of S&P 400 companies'
  fetched = (Get-Date -Format 'yyyy-MM-dd')
  count   = @($stocks).Count
  stocks  = @($stocks)
}
# UTF-8 without a byte-order mark, so the JSON parses everywhere.
[System.IO.File]::WriteAllText($out, ($doc | ConvertTo-Json -Depth 4), (New-Object System.Text.UTF8Encoding $false))
Write-Host "Wrote $($doc.count) stocks ($($sp500.Count) S&P 500 + $($sp400.Count) S&P 400) to $out"
