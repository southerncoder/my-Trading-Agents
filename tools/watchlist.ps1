# Watchlist helpers. Dot-source this file: . .\tools\watchlist.ps1
# data\watchlist\watchlist.json holds the stocks; cadence decides which ones run on a given night. It is local data
# (gitignored). A clone has none, so the first use copies tools\watchlist.example.json there; an install from when the
# list was the tracked tools\watchlist.json gets that list back instead.
$script:WatchlistPath = Join-Path (Split-Path $PSScriptRoot -Parent) 'data\watchlist\watchlist.json'
$script:WatchlistExamplePath = Join-Path $PSScriptRoot 'watchlist.example.json'
$script:WatchlistRepoRoot = Split-Path $PSScriptRoot -Parent

# Windows PowerShell 5.1 reads BOM-less UTF-8 as ANSI with Get-Content; always read through this.
function Read-Utf8([string]$Path) { [IO.File]::ReadAllText($Path, (New-Object Text.UTF8Encoding($false))) }

# Runs git and returns what it printed, read as UTF-8 (5.1 would decode it with the console's code page); $null on failure.
function Invoke-GitText([string]$RepoRoot, [string]$Arguments, [string]$InputText = '') {
  $p = New-Object Diagnostics.Process
  $p.StartInfo = New-Object Diagnostics.ProcessStartInfo 'git', $Arguments
  $p.StartInfo.WorkingDirectory = $RepoRoot
  $p.StartInfo.UseShellExecute = $false
  $p.StartInfo.CreateNoWindow = $true
  $p.StartInfo.RedirectStandardInput = $true
  $p.StartInfo.RedirectStandardOutput = $true
  $p.StartInfo.RedirectStandardError = $true
  $p.StartInfo.StandardOutputEncoding = New-Object Text.UTF8Encoding($false)
  try {
    [void]$p.Start()
    # Both outputs are read while we write, or a full pipe would leave each side waiting for the other.
    $out = $p.StandardOutput.ReadToEndAsync(); $err = $p.StandardError.ReadToEndAsync()
    $p.StandardInput.Write($InputText); $p.StandardInput.Close()
    $p.WaitForExit(); [void]$err.Result
    if ($p.ExitCode -ne 0) { return $null }
    return $out.Result
  } catch { return $null } finally { $p.Dispose() }
}

# The list of an install from when it was the tracked tools\watchlist.json: the file itself, or, once a pull has deleted
# it, its last committed version. Only commits this checkout has been on count (the reflog), so a fresh clone, whose
# history also holds an old list, still starts from the example. Returns the text, or $null.
function Get-LegacyWatchlist([string]$RepoRoot = $script:WatchlistRepoRoot) {
  $usable = { param($t) try { @(($t.TrimStart([char]0xFEFF) | ConvertFrom-Json).stocks | Where-Object { $_.ticker }).Count -gt 0 } catch { $false } }
  $file = Join-Path $RepoRoot 'tools\watchlist.json'
  if (Test-Path $file) { $text = Read-Utf8 $file; if (& $usable $text) { return $text } }
  $seen = Invoke-GitText $RepoRoot 'log -g --format=%H HEAD'
  if (-not $seen) { return $null }
  $asks = @($seen -split "`r?`n" | Where-Object { $_ } | Select-Object -Unique | ForEach-Object { "${_}:tools/watchlist.json" })
  # Starts with an empty line: on a UTF-8 console 5.1 puts a BOM before the first one, which would spoil a commit's name.
  $found = Invoke-GitText $RepoRoot 'cat-file --batch-check' ("`n" + ($asks -join "`n") + "`n")
  $blob = @($found -split "`r?`n" | Where-Object { $_ -match '^[0-9a-f]+ blob ' } | Select-Object -First 1)
  if ($blob.Count -eq 0) { return $null }
  $text = Invoke-GitText $RepoRoot "cat-file blob $(($blob[0] -split ' ')[0])"
  if ($text -and (& $usable $text)) { return $text }
  return $null
}

# Makes the list when there is none: from an older install's list if there was one, otherwise from the example. Returns
# $true only when it made one. Never touches an existing list.
function Initialize-Watchlist([string]$Path = $script:WatchlistPath, [string]$ExamplePath = $script:WatchlistExamplePath, [string]$RepoRoot = $script:WatchlistRepoRoot) {
  if (Test-Path $Path) { return $false }
  $old = Get-LegacyWatchlist $RepoRoot
  if ($old) {
    New-Item -ItemType Directory -Force -Path (Split-Path $Path) | Out-Null
    [IO.File]::WriteAllText($Path, $old.TrimStart([char]0xFEFF), (New-Object Text.UTF8Encoding($false)))
    Write-Warning "Your watchlist moved from tools\watchlist.json to $Path. Check it: changes you had not committed may be missing."
    return $true
  }
  if (-not (Test-Path $ExamplePath)) { return $false }
  New-Item -ItemType Directory -Force -Path (Split-Path $Path) | Out-Null
  Copy-Item $ExamplePath $Path -ErrorAction Stop
  Write-Warning "No watchlist found, so one was started from watchlist.example.json. Edit $Path to choose your stocks."
  return $true
}

# True while the live list is still the untouched example, so each night can say so. Line endings do not count as an edit.
function Test-StarterWatchlist([string]$Path = $script:WatchlistPath, [string]$ExamplePath = $script:WatchlistExamplePath) {
  if (-not (Test-Path $Path) -or -not (Test-Path $ExamplePath)) { return $false }
  $plain = { param($p) ((Read-Utf8 $p) -replace "`r", '').Trim() }
  return ((& $plain $Path) -ceq (& $plain $ExamplePath))
}

# Keeps a dated copy of each version of the list in $Destination. Add-only: a copy is never replaced, an unchanged list is
# not copied again, and a list that is broken or empty is not copied at all. Returns the new file's path, or nothing.
function Backup-Watchlist([string]$Destination, [string]$Path = $script:WatchlistPath) {
  if (-not (Test-Path $Path)) { return }
  $text = Read-Utf8 $Path
  $wl = $null
  try { $wl = $text | ConvertFrom-Json } catch { }
  if (-not $wl -or @($wl.stocks | Where-Object { $_.ticker }).Count -eq 0) {
    Write-Warning "Watchlist not backed up: $Path is empty or not valid. Earlier copies are untouched."
    return
  }
  New-Item -ItemType Directory -Force -Path $Destination | Out-Null
  $last = Get-ChildItem $Destination -Filter 'watchlist.*.json' -File | Sort-Object Name | Select-Object -Last 1
  if ($last -and (Read-Utf8 $last.FullName) -ceq $text) { return }
  $copy = Join-Path $Destination ('watchlist.' + (Get-Date).ToString('yyyyMMdd-HHmmssfff') + '.json')
  Copy-Item $Path $copy -ErrorAction Stop
  return $copy
}

function Get-Watchlist([string]$Date = (Get-Date -Format yyyy-MM-dd)) {
  $null = Initialize-Watchlist
  if (-not (Test-Path $script:WatchlistPath)) { return $null }
  try { $wl = Read-Utf8 $script:WatchlistPath | ConvertFrom-Json } catch { Write-Warning "watchlist.json is not valid JSON: $($_.Exception.Message)"; return $null }
  $day = ([datetime]$Date).DayOfWeek
  $core = @(); $brands = @(); $once = @(); $lessons = @{}; $skipped = @()
  foreach ($s in @($wl.stocks)) {
    $t = ([string]$s.ticker).Trim().ToUpper()
    if ($t -notmatch '^[A-Z][A-Z0-9.\-]{0,9}$') { Write-Warning "Skipping bad ticker '$($s.ticker)' in watchlist.json"; continue }
    $cad = if ($s.cadence) { ([string]$s.cadence).ToLower() } else { 'nightly' }
    $run = switch ($cad) { 'nightly' { $true } 'weekly' { $day -eq 'Monday' } 'once' { $true } 'paused' { $false } default { Write-Warning "Unknown cadence '$cad' for $t; treating as paused"; $false } }
    if (-not $run) { $skipped += $t; continue }
    if ($cad -eq 'once') { $once += $t }
    if ($s.lesson) { $lessons[$t] = [string]$s.lesson }
    if ($s.list -eq 'core') { $core += $t } else { $brands += $t }
  }
  [pscustomobject]@{ Core = $core; Brands = $brands; Once = $once; Skipped = $skipped; Lessons = $lessons }
}

# After a good run: drop the 'once' stocks that ran.
function Remove-OnceStocks([string[]]$Tickers) {
  if (-not $Tickers -or -not (Test-Path $script:WatchlistPath)) { return }
  $wl = Read-Utf8 $script:WatchlistPath | ConvertFrom-Json
  $wl.stocks = @($wl.stocks | Where-Object { -not (($_.cadence -eq 'once') -and ($_.ticker.ToUpper() -in $Tickers)) })
  [IO.File]::WriteAllText($script:WatchlistPath, (($wl | ConvertTo-Json -Depth 5) + "`n"), (New-Object Text.UTF8Encoding($false)))
}
# --- Change requests from the web UI -------------------------------------------------------------------
# The web API only appends validated requests to data\requests\watchlist.jsonl. This function is the single
# writer of watchlist.json: it applies the requests, records each result in watchlist.done.jsonl and returns
# summary lines for status.txt. Rules are the same as Get-Watchlist, but stricter: list must be core or brands.
# Batches are the files <queue>.processing and <queue>.moving.<time>.<id>. A batch file is deleted only after its
# results are logged and only if it has not grown since it was read, so a crash or a late append loses nothing.
function Apply-WatchlistRequests(
  [string]$WatchlistPath = $script:WatchlistPath,
  [string]$QueuePath = (Join-Path (Split-Path $PSScriptRoot -Parent) 'data\requests\watchlist.jsonl'),
  [string]$DonePath = (Join-Path (Split-Path $PSScriptRoot -Parent) 'data\requests\watchlist.done.jsonl')
) {
  $enc = New-Object Text.UTF8Encoding($false)
  $summary = New-Object System.Collections.Generic.List[string]

  # Move the queue aside first: a request the API appends while we work starts a fresh queue.
  if (Test-Path $QueuePath) {
    try {
      $stamp = (Get-Date).ToString('yyyyMMddHHmmssfff')
      Move-Item $QueuePath ("$QueuePath.moving.$stamp.$([guid]::NewGuid().ToString('N'))") -Force -ErrorAction Stop
    } catch { return @("Watchlist requests are waiting: could not read the request queue ($($_.Exception.Message))") }
  }
  $leaf = Split-Path $QueuePath -Leaf
  $batches = @(Get-ChildItem -LiteralPath (Split-Path $QueuePath) -Filter "$leaf.*" -File -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -match '\.(processing|moving\.[^.]+\.[^.]+)$' } |
    Sort-Object @{ Expression = { if ($_.Name -like '*.processing') { 0 } else { 1 } } }, Name)
  if ($batches.Count -eq 0) { return @() }

  $texts = @{}
  try { foreach ($b in $batches) { $texts[$b.FullName] = Read-Utf8 $b.FullName } }
  catch { return @("Watchlist requests are waiting: could not read the request queue ($($_.Exception.Message))") }
  if ($global:AfterBatchRead) { & $global:AfterBatchRead }   # test hook: simulates an append after the read

  $wl = $null
  try { $wl = Read-Utf8 $WatchlistPath | ConvertFrom-Json } catch { }
  if (-not $wl -or -not ($wl.PSObject.Properties.Name -contains 'stocks')) {
    return @('Watchlist requests are waiting: watchlist.json could not be read, nothing was changed')
  }

  $stocks = New-Object System.Collections.ArrayList
  foreach ($s in @($wl.stocks)) { [void]$stocks.Add($s) }
  $find = { param($t) @($stocks | Where-Object { ([string]$_.ticker).Trim().ToUpper() -eq $t }) }
  $okCadence = 'nightly', 'weekly', 'once', 'paused'
  $results = New-Object System.Collections.Generic.List[string]
  $applied = New-Object System.Collections.Generic.List[string]
  $rejected = New-Object System.Collections.Generic.List[string]

  # A batch that survived a crash after its results were logged must not be applied or logged twice:
  # skip any request whose id is already in the done log.
  $doneIds = New-Object 'System.Collections.Generic.HashSet[string]'
  if (Test-Path $DonePath) {
    try {
      foreach ($dl in ((Read-Utf8 $DonePath).TrimStart([char]0xFEFF) -split "`r?`n")) {
        if (-not $dl.Trim()) { continue }
        try { $d = $dl | ConvertFrom-Json; if ($d.request -and $d.request.id) { [void]$doneIds.Add([string]$d.request.id) } } catch { }
      }
    } catch { }
  }
  $allText = (($batches | ForEach-Object { $texts[$_.FullName].TrimStart([char]0xFEFF) }) -join "`n")
  # A schedule change for a stock the starter list does not have was made on another list. Rejecting it would lose it, so
  # everything waits until the real list is back. (Building a list up from the starter never asks for that.)
  if (Test-StarterWatchlist -Path $WatchlistPath) {
    $known = @($stocks | ForEach-Object { ([string]$_.ticker).Trim().ToUpper() }); $lost = @()
    foreach ($line in ($allText -split "`r?`n")) {
      try { $req = $line | ConvertFrom-Json } catch { continue }
      if (-not $req -or ($req.id -and $doneIds.Contains([string]$req.id))) { continue }
      $t = ([string]$req.ticker).Trim().ToUpper()
      if ([string]$req.action -eq 'add') { $known += $t }
      elseif ([string]$req.action -eq 'set_cadence' -and $t -match '^[A-Z][A-Z0-9.\-]{0,9}$' -and $t -notin $known) { $lost += $t }
    }
    if ($lost.Count -gt 0) {
      return @("Watchlist requests are waiting: they change $(@($lost | Select-Object -Unique) -join ', '), but the watchlist is the starter list. Put your own list in data\watchlist\watchlist.json")
    }
  }
  foreach ($line in ($allText -split "`r?`n")) {
    if (-not $line.Trim()) { continue }
    $req = $null; $reason = $null; $label = '?'
    try { $req = $line | ConvertFrom-Json } catch { $reason = 'unreadable line' }
    if ($req -and $req.id -and $doneIds.Contains([string]$req.id)) { continue }
    if (-not $reason) {
      $t = ([string]$req.ticker).Trim().ToUpper()
      $cad = ([string]$req.cadence).Trim().ToLower()
      $label = $t
      if ($t -notmatch '^[A-Z][A-Z0-9.\-]{0,9}$') { $reason = 'bad ticker'; $label = '?' }
      elseif ([string]$req.action -eq 'add') {
        $list = [string]$req.list
        if ($list -cnotin 'core', 'brands') { $reason = 'list must be core or brands' }
        elseif ($cad -notin $okCadence) { $reason = 'unknown schedule' }
        elseif (@(& $find $t).Count -gt 0) { $reason = 'already on the watchlist' }
        else {
          $o = [ordered]@{ ticker = $t; list = $list; cadence = $cad }
          $lesson = (([string]$req.lesson) -replace '[\x00-\x1f\x7f]', ' ').Trim()
          if ($lesson.Length -gt 200) {
            $cut = $lesson.Substring(0, 200)
            # Never end on half of a surrogate pair (emoji and other characters outside the BMP).
            if ([char]::IsHighSurrogate($cut[$cut.Length - 1])) { $cut = $cut.Substring(0, $cut.Length - 1) }
            $lesson = $cut.Trim()
          }
          if ($lesson) { $o.lesson = $lesson }
          [void]$stocks.Add([pscustomobject]$o)
          $applied.Add("added $t ($list, $cad)")
        }
      }
      elseif ([string]$req.action -eq 'set_cadence') {
        $hit = @(& $find $t)
        if ($cad -notin $okCadence) { $reason = 'unknown schedule' }
        elseif ($hit.Count -eq 0) { $reason = 'not on the watchlist' }
        else {
          $hit[0] | Add-Member -NotePropertyName cadence -NotePropertyValue $cad -Force
          $applied.Add("$t now $cad")
        }
      }
      else { $reason = 'unknown action' }
    }
    if ($reason) { $rejected.Add("$label ($reason)") }
    $results.Add(([pscustomobject]@{ at = (Get-Date).ToString('s'); request = $(if ($req) { $req } else { $line }); result = $(if ($reason) { 'rejected' } else { 'applied' }); reason = $reason } | ConvertTo-Json -Compress -Depth 5))
  }

  if ($applied.Count -gt 0) {
    $wl.stocks = @($stocks.ToArray())
    $tmp = "$WatchlistPath.tmp"
    try {
      [IO.File]::WriteAllText($tmp, (($wl | ConvertTo-Json -Depth 5) + "`n"), $enc)
      Move-Item $tmp $WatchlistPath -Force -ErrorAction Stop
    } catch {
      Remove-Item $tmp -Force -ErrorAction SilentlyContinue
      return @("Watchlist requests are waiting: watchlist.json could not be updated ($($_.Exception.Message)); will retry next run")
    }
  }
  if ($results.Count -gt 0) {
    New-Item -ItemType Directory -Force -Path (Split-Path $DonePath) | Out-Null
    [IO.File]::AppendAllText($DonePath, (($results -join "`n") + "`n"), $enc)
  }
  foreach ($b in $batches) {
    try { if ((Read-Utf8 $b.FullName) -eq $texts[$b.FullName]) { Remove-Item $b.FullName -Force } } catch { }
  }
  if ($applied.Count -gt 0) { $summary.Add('Watchlist changes applied: ' + ($applied -join '; ')) }
  if ($rejected.Count -gt 0) { $summary.Add('Watchlist changes rejected: ' + ($rejected -join '; ')) }
  return $summary.ToArray()
}
