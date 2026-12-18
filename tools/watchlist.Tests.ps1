# Pester 3.4 tests for the watchlist helpers. Run: Invoke-Pester tools\watchlist.Tests.ps1
. "$PSScriptRoot\watchlist.ps1"

$utf8 = New-Object Text.UTF8Encoding $false

function New-TestEnv($stocks, $requests) {
  $dir = Join-Path $TestDrive ([guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path $dir | Out-Null
  $e = [pscustomobject]@{ Wl = (Join-Path $dir 'watchlist.json'); Q = (Join-Path $dir 'watchlist.jsonl'); Done = (Join-Path $dir 'watchlist.done.jsonl') }
  if ($null -ne $stocks) {
    [IO.File]::WriteAllText($e.Wl, ((@{ _comment = 'keep me'; stocks = $stocks }) | ConvertTo-Json -Depth 5), $utf8)
  }
  if ($requests) {
    $lines = foreach ($r in $requests) { if ($r -is [string]) { $r } else { $r | ConvertTo-Json -Compress } }
    [IO.File]::WriteAllText($e.Q, (($lines -join "`n") + "`n"), $utf8)
  }
  $e
}

function Apply($e) { Apply-WatchlistRequests -WatchlistPath $e.Wl -QueuePath $e.Q -DonePath $e.Done }
function ReadWl($e) { [IO.File]::ReadAllText($e.Wl) | ConvertFrom-Json }
function DoneEntries($e) { if (Test-Path $e.Done) { @(Get-Content $e.Done | Where-Object { $_.Trim() } | ForEach-Object { $_ | ConvertFrom-Json }) } else { @() } }

# A folder outside any git repo, so the tests never pick up this checkout's own old list.
$script:WatchlistRepoRoot = [IO.Path]::GetTempPath()

function New-OldInstall([switch]$FreshClone) {
  $repo = Join-Path $TestDrive ([guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Path (Join-Path $repo 'tools') | Out-Null
  $git = { param($a) if ($null -eq (Invoke-GitText $repo "-c user.name=t -c user.email=t@example.com -c core.autocrlf=false $a")) { throw "git $a failed" } }
  & $git 'init -q'
  $cafe = 'Caf' + [char]0xE9
  [IO.File]::WriteAllText((Join-Path $repo 'tools\watchlist.json'), ('{"stocks":[{"ticker":"OLD","list":"core","cadence":"weekly","lesson":"' + $cafe + '"}]}'), $utf8)
  & $git 'add .'; & $git 'commit -q --no-verify -m old'
  & $git 'rm -q tools/watchlist.json'; & $git 'commit -q --no-verify -m moved'
  if (-not $FreshClone) { return $repo }
  $clone = "$repo-clone"
  & $git "clone -q `"$repo`" `"$clone`""
  return $clone
}

$nvda = @{ ticker = 'NVDA'; list = 'core'; cadence = 'nightly' }

Describe 'Initialize-Watchlist' {
  It 'keeps the live list under the gitignored data folder' {
    $script:WatchlistPath | Should Match 'data.watchlist.watchlist\.json$'
  }

  It 'starts a missing list, and its folder, from the example' {
    $path = Join-Path $TestDrive 'fresh\watchlist\watchlist.json'
    Initialize-Watchlist -Path $path 3>$null | Should Be $true
    [IO.File]::ReadAllText($path) | Should Be ([IO.File]::ReadAllText($script:WatchlistExamplePath))
  }

  It 'never touches a list that exists, even a broken one' {
    $path = Join-Path $TestDrive 'mine.json'
    [IO.File]::WriteAllText($path, '{broken', $utf8)
    Initialize-Watchlist -Path $path | Should Be $false
    [IO.File]::ReadAllText($path) | Should Be '{broken'
  }

  It 'brings back the list an update deleted, from the version this checkout last had' {
    $path = Join-Path $TestDrive 'updated\watchlist.json'
    Initialize-Watchlist -Path $path -RepoRoot (New-OldInstall) 3>$null | Should Be $true
    $s = @((Read-Utf8 $path | ConvertFrom-Json).stocks)
    $s[0].ticker | Should Be 'OLD'
    $s[0].lesson | Should Be ('Caf' + [char]0xE9)
    [IO.File]::ReadAllBytes($path)[0] | Should Be ([byte][char]'{')
  }

  It 'takes the old file itself when it is still there' {
    $repo = New-OldInstall
    New-Item -ItemType Directory -Force -Path (Join-Path $repo 'tools') | Out-Null
    [IO.File]::WriteAllText((Join-Path $repo 'tools\watchlist.json'), '{"stocks":[{"ticker":"MINE","list":"core"}]}', $utf8)
    $path = Join-Path $TestDrive 'kept\watchlist.json'
    Initialize-Watchlist -Path $path -RepoRoot $repo 3>$null | Should Be $true
    @((Read-Utf8 $path | ConvertFrom-Json).stocks)[0].ticker | Should Be 'MINE'
  }

  It 'starts a fresh clone from the example, although its history holds an old list' {
    $path = Join-Path $TestDrive 'clone\watchlist.json'
    Initialize-Watchlist -Path $path -RepoRoot (New-OldInstall -FreshClone) 3>$null | Should Be $true
    Test-StarterWatchlist -Path $path | Should Be $true
  }

  It 'creates nothing when the example is missing too' {
    $path = Join-Path $TestDrive 'none\watchlist.json'
    Initialize-Watchlist -Path $path -ExamplePath (Join-Path $TestDrive 'no-example.json') | Should Be $false
    Test-Path $path | Should Be $false
  }

  It 'ships an example every entry of which is valid, and Get-Watchlist makes the list on first use (all of it, even off Monday)' {
    $saved = $script:WatchlistPath
    $script:WatchlistPath = Join-Path $TestDrive 'first\watchlist.json'
    try { $tuesday = Get-Watchlist -Date '2026-11-24' 3>$null } finally { $script:WatchlistPath = $saved }
    @($tuesday.Core).Count + @($tuesday.Brands).Count | Should Be @((Read-Utf8 $script:WatchlistExamplePath | ConvertFrom-Json).stocks).Count
    @($tuesday.Core).Count | Should BeGreaterThan 0
    @($tuesday.Brands).Count | Should BeGreaterThan 0
  }
}

Describe 'Test-StarterWatchlist' {
  It 'is true for the example, whatever its line endings, and false once a stock changes or the file is missing' {
    $path = Join-Path $TestDrive 'starter.json'
    Test-StarterWatchlist -Path $path | Should Be $false
    $text = (Read-Utf8 $script:WatchlistExamplePath) -replace "`r", ''
    [IO.File]::WriteAllText($path, $text, $utf8)
    Test-StarterWatchlist -Path $path | Should Be $true
    [IO.File]::WriteAllText($path, ($text -replace "`n", "`r`n"), $utf8)
    Test-StarterWatchlist -Path $path | Should Be $true
    [IO.File]::WriteAllText($path, ($text -replace 'MSFT', 'NVDA'), $utf8)
    Test-StarterWatchlist -Path $path | Should Be $false
  }
}

Describe 'Backup-Watchlist' {
  It 'keeps one copy per version and never replaces an earlier one' {
    $dest = Join-Path $TestDrive 'backup'
    $e = New-TestEnv @($nvda) $null
    $first = Backup-Watchlist -Destination $dest -Path $e.Wl
    $before = [IO.File]::ReadAllText($first)
    Backup-Watchlist -Destination $dest -Path $e.Wl | Should BeNullOrEmpty
    [IO.File]::WriteAllText($e.Wl, ($before -replace 'NVDA', 'KO'), $utf8)
    Start-Sleep -Milliseconds 5
    Backup-Watchlist -Destination $dest -Path $e.Wl | Should Not BeNullOrEmpty
    @(Get-ChildItem $dest).Count | Should Be 2
    [IO.File]::ReadAllText($first) | Should Be $before
  }

  It 'does not copy a broken, empty or missing list' {
    $dest = Join-Path $TestDrive 'backup-bad'
    $path = Join-Path $TestDrive 'bad.json'
    Backup-Watchlist -Destination $dest -Path $path | Should BeNullOrEmpty
    foreach ($bad in '', '{broken', '{"stocks":[]}', '{}') {
      [IO.File]::WriteAllText($path, $bad, $utf8)
      Backup-Watchlist -Destination $dest -Path $path 3>$null | Should BeNullOrEmpty
    }
    Test-Path $dest | Should Be $false
  }
}

Describe 'Apply-WatchlistRequests' {
  It 'does nothing and creates nothing when there is no queue' {
    $e = New-TestEnv @($nvda) $null
    $out = Apply $e
    @($out).Count | Should Be 0
    Test-Path $e.Done | Should Be $false
  }

  It 'adds a stock: trims and uppercases the ticker, keeps lesson and _comment, empties the queue' {
    $e = New-TestEnv @($nvda) @(@{ id = '1'; action = 'add'; ticker = ' amd '; list = 'core'; cadence = 'weekly'; lesson = 'chips' })
    $out = Apply $e
    $wl = ReadWl $e
    $amd = @($wl.stocks | Where-Object { $_.ticker -eq 'AMD' })
    $amd.Count | Should Be 1
    $amd[0].list | Should Be 'core'
    $amd[0].cadence | Should Be 'weekly'
    $amd[0].lesson | Should Be 'chips'
    $wl._comment | Should Be 'keep me'
    (($out -join ' ') -match 'AMD') | Should Be $true
    Test-Path $e.Q | Should Be $false
    Test-Path ($e.Q + '.processing') | Should Be $false
    (DoneEntries $e)[0].result | Should Be 'applied'
  }

  It 'set_cadence changes an existing stock' {
    $e = New-TestEnv @($nvda) @(@{ id = '1'; action = 'set_cadence'; ticker = 'nvda'; cadence = 'paused' })
    Apply $e | Out-Null
    (ReadWl $e).stocks[0].cadence | Should Be 'paused'
  }

  It 'rejects add of a ticker already on the list, including a second add in the same batch' {
    $e = New-TestEnv @($nvda) @(
      @{ id = '1'; action = 'add'; ticker = 'NVDA'; list = 'core'; cadence = 'nightly' },
      @{ id = '2'; action = 'add'; ticker = 'KO'; list = 'brands'; cadence = 'nightly' },
      @{ id = '3'; action = 'add'; ticker = 'KO'; list = 'brands'; cadence = 'weekly' })
    Apply $e | Out-Null
    @((ReadWl $e).stocks).Count | Should Be 2
    $d = DoneEntries $e
    $d[0].result | Should Be 'rejected'
    $d[1].result | Should Be 'applied'
    $d[2].result | Should Be 'rejected'
  }

  It 'on the starter list, keeps changes meant for another list waiting, then applies them once that list is back' {
    $e = New-TestEnv $null @(@{ id = 'a'; action = 'set_cadence'; ticker = 'NVDA'; cadence = 'weekly' })
    Copy-Item $script:WatchlistExamplePath $e.Wl
    (Apply $e) -join ' ' | Should Match 'waiting.*NVDA.*starter'
    Test-Path $e.Done | Should Be $false
    [IO.File]::WriteAllText($e.Wl, (@{ stocks = @($nvda) } | ConvertTo-Json -Depth 5), $utf8)
    $null = Apply $e
    @((ReadWl $e).stocks)[0].cadence | Should Be 'weekly'
  }

  It 'still builds a list up from the starter: a new stock, its schedule, and one already there' {
    $e = New-TestEnv $null @(
      @{ id = 'a'; action = 'add'; ticker = 'NVDA'; list = 'core'; cadence = 'nightly' },
      @{ id = 'b'; action = 'set_cadence'; ticker = 'NVDA'; cadence = 'weekly' },
      @{ id = 'c'; action = 'set_cadence'; ticker = 'MSFT'; cadence = 'paused' })
    Copy-Item $script:WatchlistExamplePath $e.Wl
    $null = Apply $e
    @(DoneEntries $e | Where-Object { $_.result -eq 'applied' }).Count | Should Be 3
  }

  It 'rejects set_cadence for an unknown ticker' {
    $e = New-TestEnv @($nvda) @(@{ id = '1'; action = 'set_cadence'; ticker = 'ZZZ'; cadence = 'paused' })
    Apply $e | Out-Null
    (DoneEntries $e)[0].result | Should Be 'rejected'
  }

  It 'rejects hostile or malformed tickers, lists, cadences and actions without touching the file' {
    $bad = @(
      @{ id = 'a'; action = 'add'; ticker = 'NVDA"}],"x":1'; list = 'core'; cadence = 'nightly' },
      @{ id = 'b'; action = 'add'; ticker = '..\..\evil'; list = 'core'; cadence = 'nightly' },
      @{ id = 'c'; action = 'add'; ticker = 'ABCDEFGHIJK'; list = 'core'; cadence = 'nightly' },
      @{ id = 'd'; action = 'add'; ticker = 'OK'; list = 'staples'; cadence = 'nightly' },
      @{ id = 'e'; action = 'add'; ticker = 'OK'; list = 'core'; cadence = 'hourly' },
      @{ id = 'f'; action = 'add'; ticker = 'OK'; list = 'core' },
      @{ id = 'g'; action = 'delete'; ticker = 'NVDA' })
    $e = New-TestEnv @($nvda) $bad
    $before = [IO.File]::ReadAllText($e.Wl)
    Apply $e | Out-Null
    [IO.File]::ReadAllText($e.Wl) | Should Be $before
    @(DoneEntries $e | Where-Object { $_.result -eq 'rejected' }).Count | Should Be 7
  }

  It 'rejects an unparsable line but still applies the others' {
    $e = New-TestEnv @($nvda) @('{not json', @{ id = '2'; action = 'add'; ticker = 'KO'; list = 'brands'; cadence = 'nightly' })
    Apply $e | Out-Null
    $d = DoneEntries $e
    $d[0].result | Should Be 'rejected'
    $d[1].result | Should Be 'applied'
  }

  It 'strips control characters from the lesson and caps it at 200 characters' {
    $long = ('x' * 300)
    $e = New-TestEnv @($nvda) @(@{ id = '1'; action = 'add'; ticker = 'KO'; list = 'brands'; cadence = 'nightly'; lesson = ("a`tb`r`n") + $long })
    Apply $e | Out-Null
    $ko = @((ReadWl $e).stocks | Where-Object { $_.ticker -eq 'KO' })[0]
    $ko.lesson.Length | Should BeLessThan 201
    ($ko.lesson -match '[\x00-\x1f]') | Should Be $false
  }

  It 'keeps stocks a JSON array with one stock, writes no BOM, and Get-Watchlist can still read it' {
    $e = New-TestEnv @($nvda) @(@{ id = '1'; action = 'set_cadence'; ticker = 'NVDA'; cadence = 'nightly' })
    Apply $e | Out-Null
    $raw = [IO.File]::ReadAllText($e.Wl)
    ($raw -match '"stocks"\s*:\s*\[') | Should Be $true
    $bytes = [IO.File]::ReadAllBytes($e.Wl)
    ($bytes[0] -eq 0xEF) | Should Be $false
    $script:WatchlistPath = $e.Wl
    (Get-Watchlist -Date '2026-11-23').Core -contains 'NVDA' | Should Be $true
  }

  It 'keeps the batch file and changes nothing when watchlist.json is missing or unparsable' {
    $e = New-TestEnv $null @(@{ id = '1'; action = 'add'; ticker = 'KO'; list = 'brands'; cadence = 'nightly' })
    $out = Apply $e
    @(Get-ChildItem (Split-Path $e.Q) -Filter 'watchlist.jsonl.*').Count | Should Be 1
    Test-Path $e.Wl | Should Be $false
    (($out -join ' ') -match 'could not') | Should Be $true
    [IO.File]::WriteAllText($e.Wl, '{broken', $utf8)
    Apply $e | Out-Null
    @(Get-ChildItem (Split-Path $e.Q) -Filter 'watchlist.jsonl.*').Count | Should Be 1
    [IO.File]::ReadAllText($e.Wl) | Should Be '{broken'
  }

  It 'processes a leftover .processing file from a crashed run before the new queue' {
    $e = New-TestEnv @($nvda) @(@{ id = '2'; action = 'add'; ticker = 'PEP'; list = 'brands'; cadence = 'nightly' })
    [IO.File]::WriteAllText(($e.Q + '.processing'), ((@{ id = '1'; action = 'add'; ticker = 'KO'; list = 'brands'; cadence = 'nightly' } | ConvertTo-Json -Compress) + "`n"), $utf8)
    Apply $e | Out-Null
    $tickers = @((ReadWl $e).stocks | ForEach-Object { $_.ticker })
    ($tickers -contains 'KO') | Should Be $true
    ($tickers -contains 'PEP') | Should Be $true
    (DoneEntries $e)[0].request.ticker | Should Be 'KO'
    Test-Path ($e.Q + '.processing') | Should Be $false
  }
}

Describe 'Apply-WatchlistRequests review fixes' {
  It 'keeps non-ASCII text intact across rewrites (UTF-8 in, UTF-8 out)' {
    $e = New-TestEnv @($nvda) $null
    [IO.File]::WriteAllText($e.Wl, ('{"_comment":"caf' + [char]0xE9 + '","stocks":[{"ticker":"NVDA","list":"core","cadence":"nightly","lesson":"na' + [char]0xEF + 've"}]}'), $utf8)
    [IO.File]::WriteAllText($e.Q, ('{"action":"add","ticker":"KO","list":"core","cadence":"nightly","lesson":"caf' + [char]0xE9 + '"}' + "`n"), $utf8)
    Apply $e | Out-Null
    [IO.File]::WriteAllText($e.Q, ('{"action":"set_cadence","ticker":"NVDA","cadence":"weekly"}' + "`n"), $utf8)
    Apply $e | Out-Null
    $wl = [IO.File]::ReadAllText($e.Wl, $utf8) | ConvertFrom-Json
    $wl._comment | Should Be ('caf' + [char]0xE9)
    (@($wl.stocks | Where-Object ticker -eq 'NVDA')[0].lesson) | Should Be ('na' + [char]0xEF + 've')
    (@($wl.stocks | Where-Object ticker -eq 'KO')[0].lesson) | Should Be ('caf' + [char]0xE9)
  }

  It 'when watchlist.json cannot be replaced: reports waiting, keeps the batch, logs nothing as applied, then applies later' {
    $e = New-TestEnv @($nvda) @(@{ action = 'set_cadence'; ticker = 'NVDA'; cadence = 'paused' })
    $lock = [IO.File]::Open($e.Wl, 'Open', 'Read', 'Read')
    try { $out = Apply $e } finally { $lock.Dispose() }
    (($out -join ' ') -match 'waiting') | Should Be $true
    (($out -join ' ') -match 'applied') | Should Be $false
    (ReadWl $e).stocks[0].cadence | Should Be 'nightly'
    @(DoneEntries $e).Count | Should Be 0
    Test-Path "$($e.Wl).tmp" | Should Be $false
    $out2 = Apply $e
    (($out2 -join ' ') -match 'NVDA now paused') | Should Be $true
    (ReadWl $e).stocks[0].cadence | Should Be 'paused'
    @(DoneEntries $e).Count | Should Be 1
  }

  It 'processes a batch stranded in a .moving file by a crashed run' {
    $e = New-TestEnv @($nvda) $null
    $line = (@{ action = 'add'; ticker = 'KO'; list = 'core'; cadence = 'nightly' } | ConvertTo-Json -Compress)
    [IO.File]::WriteAllText("$($e.Q).moving.20260101000000000.abc", $line + "`n", $utf8)
    $out = Apply $e
    (($out -join ' ') -match 'added KO') | Should Be $true
    @(Get-ChildItem (Split-Path $e.Q) -Filter 'watchlist.jsonl.*').Count | Should Be 0
  }

  It 'does not delete a batch file that grew after it was read' {
    $e = New-TestEnv @($nvda) $null
    $proc = "$($e.Q).processing"
    [IO.File]::WriteAllText($proc, ((@{ action = 'add'; ticker = 'KO'; list = 'core'; cadence = 'nightly' } | ConvertTo-Json -Compress) + "`n"), $utf8)
    # Simulated late append: the file gains a line between our read and delete. Done via the test hook.
    $global:AfterBatchRead = { [IO.File]::AppendAllText($proc, ((@{ action = 'add'; ticker = 'PEP'; list = 'core'; cadence = 'nightly' } | ConvertTo-Json -Compress) + "`n"), $utf8) }
    try { Apply $e | Out-Null } finally { $global:AfterBatchRead = $null }
    Test-Path $proc | Should Be $true
    $out = Apply $e
    (@((ReadWl $e).stocks | Where-Object ticker -eq 'PEP')).Count | Should Be 1
  }

  It 'rejects a list written in capitals' {
    $e = New-TestEnv @($nvda) @(@{ action = 'add'; ticker = 'KO'; list = 'CORE'; cadence = 'nightly' })
    $out = Apply $e
    (($out -join ' ') -match 'list must be') | Should Be $true
  }

  It 'does not cut an emoji in half when capping the lesson at 200 characters' {
    $emoji = [char]::ConvertFromUtf32(0x1F600)
    $e = New-TestEnv @($nvda) @(@{ id = '1'; action = 'add'; ticker = 'KO'; list = 'core'; cadence = 'nightly'; lesson = (('x' * 199) + $emoji + 'tail') })
    Apply $e | Out-Null
    $bytes = [IO.File]::ReadAllBytes($e.Wl)
    $text = (New-Object Text.UTF8Encoding($false, $true)).GetString($bytes)
    $ko = @(($text | ConvertFrom-Json).stocks | Where-Object { $_.ticker -eq 'KO' })[0]
    ($ko.lesson -match [string][char]0xFFFD) | Should Be $false
    $ko.lesson.Length | Should Be 199
  }

  It 'skips requests already in the done log, so a batch that survived a crash is not applied or logged twice' {
    $reqs = @(@{ id = 'r1'; action = 'add'; ticker = 'AMD'; list = 'core'; cadence = 'nightly' }, @{ id = 'r2'; action = 'set_cadence'; ticker = 'NVDA'; cadence = 'weekly' })
    $e = New-TestEnv @($nvda) $reqs
    $first = @(Apply $e)
    ($first -join ' ') | Should Match 'added AMD'
    # Simulate the crash: results were logged but the batch file was not deleted.
    $lines = foreach ($r in $reqs) { $r | ConvertTo-Json -Compress }
    [IO.File]::WriteAllText($e.Q, (($lines -join "`n") + "`n"), $utf8)
    $second = @(Apply $e)
    $second.Count | Should Be 0
    @(DoneEntries $e).Count | Should Be 2
    @((ReadWl $e).stocks | Where-Object { $_.ticker -eq 'AMD' }).Count | Should Be 1
    (Test-Path $e.Q) | Should Be $false
  }

  It 'still applies a new request that arrives in the same batch as an already-logged one' {
    $e = New-TestEnv @($nvda) @(@{ id = 'r1'; action = 'add'; ticker = 'AMD'; list = 'core'; cadence = 'nightly' })
    Apply $e | Out-Null
    $lines = @((@{ id = 'r1'; action = 'add'; ticker = 'AMD'; list = 'core'; cadence = 'nightly' } | ConvertTo-Json -Compress), (@{ id = 'r3'; action = 'add'; ticker = 'KO'; list = 'brands'; cadence = 'weekly' } | ConvertTo-Json -Compress))
    [IO.File]::WriteAllText($e.Q, (($lines -join "`n") + "`n"), $utf8)
    $out = @(Apply $e)
    ($out -join ' ') | Should Match 'added KO'
    ($out -join ' ') | Should Not Match 'AMD'
    @(DoneEntries $e).Count | Should Be 2
  }
}
