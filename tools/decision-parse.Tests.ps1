. (Join-Path $PSScriptRoot 'decision-parse.ps1')

Describe 'Read-PmDecision' {
  It 'reads the last Portfolio Manager JSON block, even with LaTeX-style escapes inside' {
    $log = @'
noise {"decision": "BUY", "confidence": 0.9}
more noise
{"decision": "HOLD", "confidence": 0.62, "action_now": "wait_for_trigger", "trigger_price": 130.5, "rationale": "Up 5\% this week"}
Final trading decision: HOLD (Confidence: 0.62)
'@
    $d = Read-PmDecision $log
    $d.Decision | Should Be 'HOLD'
    $d.Confidence | Should Be 0.62
    $d.Action | Should Be 'wait_for_trigger'
    $d.Label | Should Be 'Buy if price reaches trigger'
    $d.Json.trigger_price | Should Be 130.5
    $d.Json.rationale | Should Be 'Up 5% this week'
  }
  It 'falls back to the final decision line when there is no JSON block' {
    $d = Read-PmDecision 'Final trading decision: SELL (Confidence: 0.55)'
    $d.Decision | Should Be 'SELL'
    $d.Confidence | Should Be 0.55
    $d.Json | Should BeNullOrEmpty
  }
  It 'marks an unreadable decision for review instead of passing it off as a real Wait' {
    $d = Read-PmDecision 'the model said nothing useful'
    $d.Decision | Should Be 'HOLD'
    $d.Confidence | Should Be 0.3
    $d.Label | Should Be 'Needs review'
    $d.Unreadable | Should Be $true
  }
  It 'marks a repeated template for review: the model chose nothing, whatever the rest of the block says' {
    $log = @'
{"decision": "BUY|HOLD|SELL", "confidence": 0.6, "action_now": "wait_for_trigger", "trigger_price": 12.5, "trigger_type": "breakout"}
Final trading decision: HOLD (Confidence: 0.30)
'@
    $d = Read-PmDecision $log
    $d.Decision | Should Be 'HOLD'
    $d.Confidence | Should Be 0.3
    $d.Action | Should Be ''
    $d.Label | Should Be 'Needs review'
    $d.Unreadable | Should Be $true
    $d.Json | Should BeNullOrEmpty
    (Read-PmDecision '{"decision": "", "confidence": 0.6}').Unreadable | Should Be $true
    (Read-PmDecision '{"decision": "buy", "confidence": 0.6}').Decision | Should Be 'BUY'
  }
  It 'is not marked for review when the decision was read' {
    (Read-PmDecision 'Final trading decision: HOLD (Confidence: 0.5)').Unreadable | Should Be $false
    (Read-PmDecision 'Final trading decision: HOLD (Confidence: 0.5)').Label | Should Be 'Wait'
  }
}

Describe 'Read-ProfessorReview' {
  It 'reads the last educational-review JSON block' {
    $log = @'
noise {"decision": "BUY", "confidence": 0.7}
```json
{"summary": "first", "why_not_before_flag": "x", "figures_explained": "x", "buy_low_sell_high": "x", "risk_temperament": "x", "portfolio_fit": "x"}
```
more noise
```json
{"summary": "second", "why_not_before_flag": "wait for confirmation", "figures_explained": "ma50", "buy_low_sell_high": "momentum", "risk_temperament": "moderate", "portfolio_fit": "growth"}
```
'@
    $r = Read-ProfessorReview $log
    $r.summary | Should Be 'second'
    $r.portfolio_fit | Should Be 'growth'
  }
  It 'returns null when no review is present' {
    Read-ProfessorReview 'no json here' | Should BeNullOrEmpty
  }
}

Describe 'Read-ProfessorInfographics' {
  It 'reads the last PROFESSOR_INFOGRAPHICS_JSON line, nesting intact' {
    $log = @'
PROFESSOR_INFOGRAPHICS_JSON: {"schema_version":1,"model":"old","sections":{}}
more noise
PROFESSOR_INFOGRAPHICS_JSON: {"schema_version":1,"model":"new","sections":{"timing":{"quiz":{"choices":["a","b","c"]}}}}
done
'@
    $i = Read-ProfessorInfographics $log
    $i.model | Should Be 'new'
    @($i.sections.timing.quiz.choices).Count | Should Be 3
  }
  It 'reads the line from a log with Windows line endings' {
    (Read-ProfessorInfographics "x`r`nPROFESSOR_INFOGRAPHICS_JSON: {`"schema_version`":1}`r`ny").schema_version | Should Be 1
  }
  It 'returns null when the line is missing or broken' {
    Read-ProfessorInfographics 'nothing' | Should BeNullOrEmpty
    Read-ProfessorInfographics 'PROFESSOR_INFOGRAPHICS_JSON: {"broken' | Should BeNullOrEmpty
  }
  It 'leaves the review readable when the infographics line follows it in the log' {
    $log = @'
```json
{"summary": "s", "why_not_before_flag": "x", "figures_explained": "x", "buy_low_sell_high": "x", "risk_temperament": "x", "portfolio_fit": "growth"}
```
PROFESSOR_INFOGRAPHICS_JSON: {"schema_version":1,"sections":{"summary":{"headline":"h"},"portfolio":{"locker":"growth"}}}
'@
    (Read-ProfessorReview $log).portfolio_fit | Should Be 'growth'
  }
}

Describe 'NormAction and CallLabel' {
  It 'maps free-form actions onto the allowed set' {
    NormAction 'Enter on trigger' | Should Be 'wait_for_trigger'
    NormAction 'enter_partial' | Should Be 'enter_now'
    NormAction 'scale out' | Should Be 'reduce'
    NormAction 'close position' | Should Be 'exit'
    NormAction 'maintain' | Should Be 'hold_existing'
    NormAction '' | Should Be ''
  }
  It 'labels calls the way the pages show them' {
    CallLabel 'BUY' 'enter_now' | Should Be 'Buy now'
    CallLabel 'SELL' 'wait_for_trigger' | Should Be 'Short if price reaches trigger'
    CallLabel 'SELL' 'enter_now' | Should Be 'Short (bet price falls)'
    CallLabel 'SELL' 'reduce' | Should Be 'Trim'
    CallLabel 'SELL' 'exit' | Should Be 'Exit'
    CallLabel 'HOLD' 'hold_existing' | Should Be 'Keep'
  }
  It 'Num reads numbers out of text' {
    Num '$1,234.5' | Should Be 1234.5
    Num 'n/a' | Should BeNullOrEmpty
  }
}

Describe 'Read-PositionSize' {
  It 'reads the line the graph logged, without colors and trace id' {
    $esc = [string][char]27
    $log = "The plan says Position size: 3% of cash`ngraph:x:analyzeAndDecide - $esc[32mPosition size: buy 2 shares at 50.00 = `$100$esc[39m (trace: t1)"
    Read-PositionSize $log | Should Be 'buy 2 shares at 50.00 = $100'
  }
  It 'gives nothing when no call was sized' {
    Read-PositionSize 'The plan says Position size: 3% of cash' | Should BeNullOrEmpty
  }
}

Describe 'Get-StreetFlag' {
  It 'flags new long positions against the street' {
    Get-StreetFlag '1.4 - Strong Buy' 'enter_now' 'Buy now' 'BUY' | Should Be 'agrees'
    Get-StreetFlag '2.5 - Buy' 'enter_now' 'Buy now' 'BUY' | Should Be 'agrees'
    Get-StreetFlag '2.9 - Hold' 'enter_now' 'Buy now' 'BUY' | Should Be 'none'
    Get-StreetFlag '3.6 - Sell' 'enter_now' 'Buy now' 'BUY' | Should Be 'against'
  }
  It 'flags new short positions the other way round' {
    Get-StreetFlag '4.2 - Sell' 'enter_now' 'Short (bet price falls)' 'SELL' | Should Be 'agrees'
    Get-StreetFlag '3.6 - Sell' 'enter_now' 'Short (bet price falls)' 'SELL' | Should Be 'agrees'
    Get-StreetFlag '3.0 - Hold' 'enter_now' 'Short (bet price falls)' 'SELL' | Should Be 'none'
    Get-StreetFlag '1.4 - Strong Buy' 'enter_now' 'Short (bet price falls)' 'SELL' | Should Be 'against'
  }
  It 'says none when the rating is missing or unreadable' {
    Get-StreetFlag $null 'enter_now' 'Buy now' 'BUY' | Should Be 'none'
    Get-StreetFlag 'no rating tonight' 'enter_now' 'Buy now' 'BUY' | Should Be 'none'
  }
  It 'only flags new positions' {
    Get-StreetFlag '1.4 - Strong Buy' 'wait_for_trigger' 'Buy if price reaches trigger' 'HOLD' | Should BeNullOrEmpty
    Get-StreetFlag '1.4 - Strong Buy' 'exit' 'Exit' 'SELL' | Should BeNullOrEmpty
    Get-StreetFlag '1.4 - Strong Buy' 'hold_existing' 'Keep' 'BUY' | Should BeNullOrEmpty
  }
}
