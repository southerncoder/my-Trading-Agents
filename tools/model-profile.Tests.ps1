# Pester 3.4 tests for the model profile loader. Run: Invoke-Pester tools\model-profile.Tests.ps1
. "$PSScriptRoot\model-profile.ps1"

$names = 'DEFAULT_LLM_MODEL', 'QUICK_THINK_LLM', 'DEEP_THINK_LLM', 'RESEARCH_MANAGER_LLM_MODEL', 'TRADER_LLM_MODEL', 'PORTFOLIO_MANAGER_LLM_MODEL'

Describe 'Use-ModelProfile' {
  $saved = @{}; foreach ($n in $names) { $saved[$n] = [Environment]::GetEnvironmentVariable($n) }

  It 'uses the starter when docker/secrets has no model profiles' {
    (Use-ModelProfile -SecretsDir $TestDrive).Profile | Should Be 'local'
  }
  It 'uses docker/secrets instead when it has them' {
    Set-Content (Join-Path $TestDrive 'model-profiles.json') '{"default":"b","profiles":{"b":{"fast":"f2","decision":"d2"}}}'
    $p = Use-ModelProfile -SecretsDir $TestDrive
    "$($p.Profile) $($p.Fast) $($p.Decision)" | Should Be 'b f2 d2'
    $env:PORTFOLIO_MANAGER_LLM_MODEL | Should Be 'd2'
  }

  foreach ($n in $names) { [Environment]::SetEnvironmentVariable($n, $saved[$n]) }
}
