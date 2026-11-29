# Refreshes tools/universe.json, the list of stocks the random picker draws from (the S&P 500).
# Source: the open dataset https://github.com/datasets/s-and-p-500-companies (public domain data licence),
# which follows Wikipedia's "List of S&P 500 companies". Run it when you want a newer list:
#   .\tools\refresh-universe.ps1
# Symbols are written the way Yahoo spells them (BRK.B becomes BRK-B).
$ErrorActionPreference = 'Stop'
$url = 'https://raw.githubusercontent.com/datasets/s-and-p-500-companies/main/data/constituents.csv'
$out = Join-Path $PSScriptRoot 'universe.json'
$rows = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 60 $url).Content | ConvertFrom-Csv
if ($rows.Count -lt 400) { throw "Only $($rows.Count) rows came back; keeping the current universe.json." }
$stocks = $rows | ForEach-Object {
  [ordered]@{ ticker = ($_.Symbol.Trim().ToUpper() -replace '\.', '-'); name = $_.Security; sector = $_.'GICS Sector' }
} | Sort-Object { $_.ticker }
$doc = [ordered]@{
  source  = 'https://github.com/datasets/s-and-p-500-companies (constituents.csv)'
  fetched = (Get-Date -Format 'yyyy-MM-dd')
  count   = @($stocks).Count
  stocks  = @($stocks)
}
$doc | ConvertTo-Json -Depth 4 | Set-Content -Encoding utf8 $out
Write-Host "Wrote $($doc.count) stocks to $out"
