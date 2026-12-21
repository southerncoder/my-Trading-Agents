# Shared helpers for reading an analysis log (one `node cli.js analyze` run). Dot-source this file.
# Used by nightly-brief.ps1 (the nightly run) and analyze-ticker.ps1 (one ticker on demand), so both read
# the Portfolio Manager's decision the same way.

function Num($v) { if ($null -eq $v) { return $null }; $s = ([string]$v) -replace '[^0-9.\-]', ''; $n = 0.0; if ($s -and [double]::TryParse($s, [Globalization.NumberStyles]::Float, [Globalization.CultureInfo]::InvariantCulture, [ref]$n)) { return $n }; return $null }
function Cut($s, $n) { if ($s) { $s = [string]$s; $s.Substring(0, [Math]::Min($n, $s.Length)) } else { '' } }
function Raw($v) { if ($null -eq $v) { return $null }; if ($v -is [psobject] -and $v.PSObject.Properties['raw']) { return $v.raw }; return $v }

# Free-form action words from the model, mapped onto the allowed set.
function NormAction($v) {
  if (-not $v) { return '' }
  $s = ([string]$v).Trim().ToLower() -replace '[\s-]+', '_'
  if ($s -in 'enter_now','wait_for_trigger','hold_existing','reduce','exit') { return $s }
  if ($s -match 'trigger|pullback|dip|limit|on_|if_|pending|wait') { return 'wait_for_trigger' }
  if ($s -match 'partial|enter|buy|add|accumulate|initiate|short') { return 'enter_now' }
  if ($s -match 'trim|reduce|scale') { return 'reduce' }
  if ($s -match 'exit|sell|close|cover') { return 'exit' }
  if ($s -match 'hold|keep|maintain') { return 'hold_existing' }
  return ''
}

# The label the pages show for a decision and action.
function CallLabel($d, $a) {
  if ($a -eq 'wait_for_trigger') { if ($d -eq 'SELL') { return 'Short if price reaches trigger' } else { return 'Buy if price reaches trigger' } }
  if ($d -eq 'BUY') { if ($a -eq 'hold_existing') { return 'Keep' } else { return 'Buy now' } }
  if ($d -eq 'SELL') { if ($a -eq 'reduce') { return 'Trim' } elseif ($a -eq 'enter_now') { return 'Short (bet price falls)' } else { return 'Exit' } }
  if ($a -eq 'hold_existing') { return 'Keep' } else { return 'Wait' }
}

# How a NEW position (action_now 'enter_now') lines up with Wall Street's average rating, fetched the same
# night. Yahoo's scale: 1 strong buy, 2 buy, 3 hold, 4 sell, 5 strong sell; its own label turns to Hold above
# 2.5. A buy-lean is rating <= 2.5, a sell-lean >= 3.5; in between the street has no lean. Returns 'agrees',
# 'against' or 'none' (also when there is no usable rating), or $null when the call is not a new position.
# Context only, never a veto; shorts are scored against a sell-lean.
function Get-StreetFlag($Analyst, $ActionNow, $Label, $Decision) {
  if ($ActionNow -ne 'enter_now') { return $null }
  $m = [regex]::Match([string]$Analyst, '[0-9]+(\.[0-9]+)?')
  $r = if ($m.Success) { [double]$m.Value } else { $null }
  if ($null -eq $r) { return 'none' }
  $short = ([string]$Label -match '^Short') -or ([string]$Decision -eq 'SELL')
  if ($short) { if ($r -ge 3.5) { return 'agrees' }; if ($r -le 2.5) { return 'against' }; return 'none' }
  if ($r -le 2.5) { return 'agrees' }
  if ($r -ge 3.5) { return 'against' }
  return 'none'
}

# The Portfolio Manager's decision from a log: the last JSON block with a "decision" field, else the
# "Final trading decision" line, else HOLD at 0.3 marked 'Needs review' (Unreadable), so a parsing failure is never
# shown as a real Wait. A block whose decision is not BUY, HOLD or SELL is unreadable too.
function Read-PmDecision([string]$Text) {
  $json = $null
  $ms = [regex]::Matches($Text, '\{[^{}]*"decision"[^{}]*\}')
  # Models sometimes write LaTeX-style escapes (\%) inside the JSON; strip them or the whole block is lost.
  if ($ms.Count) { try { $json = ($ms[$ms.Count - 1].Value -replace '\\(?!["\\/bfnrtu])', '') | ConvertFrom-Json } catch { $json = $null } }
  # A block that repeats the template ("BUY|HOLD|SELL") holds no decision, and the "Final" line after it is only the
  # service's default, so neither may count as a real call.
  $noChoice = $json -and ([string]$json.decision) -notin 'BUY','HOLD','SELL'
  if ($noChoice) { $json = $null }
  $fin = [regex]::Match($(if ($noChoice) { '' } else { $Text }), 'Final trading decision:\s*(BUY|HOLD|SELL)\s*\(Confidence:\s*([0-9.]+)\)')
  $d = if ($json) { ([string]$json.decision).ToUpper() } elseif ($fin.Success) { $fin.Groups[1].Value } else { 'HOLD' }
  $c = if ($json -and $json.confidence) { [double]$json.confidence } elseif ($fin.Success) { [double]$fin.Groups[2].Value } else { 0.3 }
  $a = if ($json) { NormAction $json.action_now } else { '' }
  $unreadable = -not $json -and -not $fin.Success
  $label = if ($unreadable) { 'Needs review' } else { CallLabel $d $a }
  [pscustomobject]@{ Json = $json; Decision = $d; Confidence = $c; Action = $a; Label = $label; Unreadable = $unreadable }
}

# The Professor's beginner-friendly review from a log: the last fenced JSON block (or plain JSON object)
# that contains both "summary" and "portfolio_fit". Handles multi-line output and nested braces.
function Read-ProfessorReview([string]$Text) {
  # Try fenced json blocks first.
  $fenced = [regex]::Matches($Text, '```(?:json)?\s*(\{[\s\S]*?\})\s*```')
  $candidates = @()
  foreach ($m in $fenced) {
    $c = $m.Groups[1].Value
    if ($c -match '"summary"' -and $c -match '"portfolio_fit"') { $candidates += $c }
  }
  # Fallback: last plain { ... } that contains the two keys (greedy to allow nested values).
  if ($candidates.Count -eq 0) {
    $plain = [regex]::Matches($Text, '\{[\s\S]*?"summary"[\s\S]*?"portfolio_fit"[\s\S]*?\}')
    if ($plain.Count) { $candidates += $plain[$plain.Count - 1].Value }
  }
  if ($candidates.Count -eq 0) { return $null }
  $last = $candidates[$candidates.Count - 1]
  try { return ($last -replace '\\(?!["\\/bfnrtu])', '') | ConvertFrom-Json } catch { return $null }
}

# The size of a BUY or SELL for the chosen paper portfolio, from the graph's own log line (never the models' text).
# $null when there is none, as for a HOLD.
function Read-PositionSize([string]$Text) {
  $ms = [regex]::Matches($Text, 'analyzeAndDecide - (?:\x1b\[\d+m)?Position size: ([^\r\n\x1b]+)')
  if (-not $ms.Count) { return $null }
  return ($ms[$ms.Count - 1].Groups[1].Value -replace '\s*\(trace:.*$', '').Trim()
}

# The Professor's slide specs: one unfenced line the CLI prints (the last one wins). $null when absent or broken.
function Read-ProfessorInfographics([string]$Text) {
  $ms = [regex]::Matches($Text, '(?m)^PROFESSOR_INFOGRAPHICS_JSON: (.+?)\r?$')
  if (-not $ms.Count) { return $null }
  try { return $ms[$ms.Count - 1].Groups[1].Value | ConvertFrom-Json } catch { return $null }
}
