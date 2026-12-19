# Pester 3.4 tests for the model profile loader. Run: Invoke-Pester tools\model-profile.Tests.ps1
. "$PSScriptRoot\model-profile.ps1"

$names = 'DEFAULT_LLM_MODEL', 'QUICK_THINK_LLM', 'DEEP_THINK_LLM', 'RESEARCH_MANAGER_LLM_MODEL', 'TRADER_LLM_MODEL', 'PORTFOLIO_MANAGER_LLM_MODEL'

Describe 'Use-ModelProfile' {
  $saved = @{}; foreach ($n in $names) { $saved[$n] = [Environment]::GetEnvironmentVariable($n) }
  Set-Content (Join-Path $TestDrive 'model-profiles.json') '{"default":"a","profiles":{"a":{"fast":"f1","decision":"d1"}}}'

  It 'uses the committed starter when there is no local file' {
    (Use-ModelProfile -Dir $TestDrive).Decision | Should Be 'd1'
  }
  It 'lets the local file choose the default and add or replace profiles' {
    Set-Content (Join-Path $TestDrive 'model-profiles.local.json') '{"default":"b","profiles":{"b":{"fast":"f2","decision":"d2"}}}'
    $p = Use-ModelProfile -Dir $TestDrive
    "$($p.Profile) $($p.Fast) $($p.Decision)" | Should Be 'b f2 d2'
    $env:PORTFOLIO_MANAGER_LLM_MODEL | Should Be 'd2'
    (Use-ModelProfile -Dir $TestDrive -Name a).Decision | Should Be 'd1'
  }
  It 'names the known profiles when the name is wrong' {
    { Use-ModelProfile -Dir $TestDrive -Name nope } | Should Throw 'Known: a, b'
  }

  foreach ($n in $names) { [Environment]::SetEnvironmentVariable($n, $saved[$n]) }
}
