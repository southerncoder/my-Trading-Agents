# Pester 3.4 tests for the model profile loader. Run: Invoke-Pester tools\model-profile.Tests.ps1
. "$PSScriptRoot\model-profile.ps1"

$names = Get-ModelEnvNames

Describe 'Use-ModelProfile' {
  $saved = @{}; foreach ($n in $names) { $saved[$n] = [Environment]::GetEnvironmentVariable($n) }

  It 'stops when docker/secrets has no model profiles' {
    { Use-ModelProfile -SecretsDir $TestDrive } | Should Throw 'model-profiles.example.json'
  }
  It 'reads docker/secrets when it has them' {
    Set-Content (Join-Path $TestDrive 'model-profiles.json') '{"default":"b","profiles":{"b":{"fast":"f2","decision":"d2","memory":"m","embedding":"e"}}}'
    $p = Use-ModelProfile -SecretsDir $TestDrive
    "$($p.Profile) $($p.Fast) $($p.Decision)" | Should Be 'b f2 d2'
    "$env:PORTFOLIO_MANAGER_LLM_MODEL $env:PROFESSOR_LLM_MODEL $env:NEWS_ANALYST_LLM_MODEL" | Should Be 'd2 d2 f2'
  }
  It 'gives single agents their own model, and a one-off wins' {
    Set-Content (Join-Path $TestDrive 'model-profiles.json') '{"default":"b","profiles":{"b":{"fast":"f2","decision":"d2","memory":"m","embedding":"e","agents":{"news_analyst":"n","trader":"t"}},"c":{"fast":"f3","decision":"d3","memory":"m","embedding":"e"}}}'
    $p = Use-ModelProfile -SecretsDir $TestDrive -Agents @{ trader = 'once' }
    "$env:NEWS_ANALYST_LLM_MODEL $env:TRADER_LLM_MODEL $env:SOCIAL_ANALYST_LLM_MODEL $env:DEEP_THINK_LLM" | Should Be 'n once f2 d2'
    "$($p.Agents.news_analyst) $($p.Agents.Count)" | Should Be 'n 14'
    $null = Use-ModelProfile -SecretsDir $TestDrive -Name c
    "$env:NEWS_ANALYST_LLM_MODEL $env:TRADER_LLM_MODEL" | Should Be 'f3 d3'
  }
  It 'refuses a profile without a decision model' {
    Set-Content (Join-Path $TestDrive 'model-profiles.json') '{"default":"b","profiles":{"b":{"fast":"f2","decison":"d2","memory":"m","embedding":"e"}}}'
    { Use-ModelProfile -SecretsDir $TestDrive } | Should Throw 'no model for: decision'
  }
  It 'lets the caller override a shared model for every agent that uses it, then puts the shell back' {
    Set-Content (Join-Path $TestDrive 'model-profiles.json') '{"default":"b","profiles":{"b":{"fast":"f2","decision":"d2","memory":"m","embedding":"e","agents":{"news_analyst":"n"}}}}'
    foreach ($n in $names) { [Environment]::SetEnvironmentVariable($n, $null) }
    $env:DEEP_THINK_LLM = 'big'; $env:SAFE_ANALYST_LLM_MODEL = 'safe'
    $mine = Enter-ModelProfile -SecretsDir $TestDrive
    "$env:DEEP_THINK_LLM $env:TRADER_LLM_MODEL $env:SAFE_ANALYST_LLM_MODEL $env:NEWS_ANALYST_LLM_MODEL $env:RISKY_ANALYST_LLM_MODEL" | Should Be 'big big safe n f2'
    Restore-ModelEnv $mine
    "[$env:DEEP_THINK_LLM][$env:TRADER_LLM_MODEL][$env:SAFE_ANALYST_LLM_MODEL]" | Should Be '[big][][safe]'
  }
  It 'sets the memory graph models, and stops when one is missing' {
    Set-Content (Join-Path $TestDrive 'model-profiles.json') '{"default":"b","profiles":{"b":{"fast":"f","decision":"d","memory":"m","embedding":"e"},"c":{"fast":"f","decision":"d","memory":"m"}}}'
    $null = Use-ModelProfile -SecretsDir $TestDrive
    "$env:GRAPHITI_LLM_MODEL $env:EMBEDDING_MODEL" | Should Be 'm e'
    { Use-ModelProfile -SecretsDir $TestDrive -Name c } | Should Throw 'embedding'
  }
  It 'refuses an agent it does not know' {
    { Use-ModelProfile -SecretsDir $TestDrive -Agents @{ news_analist = 'x' } } | Should Throw 'news_analist'
  }

  foreach ($n in $names) { [Environment]::SetEnvironmentVariable($n, $saved[$n]) }
}

Describe 'model-profiles.example.json' {
  $raw = Get-Content "$PSScriptRoot\model-profiles.example.json" -Raw
  $p = ($raw | ConvertFrom-Json).profiles.mine

  It 'shows every setting and agent, and names no model' {
    $values = @($p.fast, $p.decision, $p.memory, $p.embedding) + @($p.agents.PSObject.Properties.Value)
    ($values | Select-Object -Unique) | Should Be '<model>'
    ($p.agents.PSObject.Properties.Name -join ' ') | Should Be ($script:ModelAgents.Keys -join ' ')
  }
  It 'is refused until it is filled in, and works once it is' {
    $saved = @{}; foreach ($n in $names) { $saved[$n] = [Environment]::GetEnvironmentVariable($n) }
    $file = Join-Path $TestDrive 'model-profiles.json'
    Set-Content $file $raw
    { Use-ModelProfile -SecretsDir $TestDrive } | Should Throw 'no model for: fast, decision, memory, embedding, agents.'
    Set-Content $file ($raw -replace '"<model>"', '"m"')
    (Use-ModelProfile -SecretsDir $TestDrive).Agents.trader | Should Be 'm'
    Restore-ModelEnv $saved
  }
}
