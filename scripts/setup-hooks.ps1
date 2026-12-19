# Installs the repo's git hooks into .git/hooks (hooks are not tracked by git).
#   .\scripts\setup-hooks.ps1
$root = Split-Path $PSScriptRoot -Parent
$src = Join-Path $PSScriptRoot 'hooks'
$dst = Join-Path $root '.git\hooks'
if (-not (Test-Path $dst)) { Write-Error "No .git\hooks folder at $dst. Run this from a clone of the repository."; exit 1 }
foreach ($f in Get-ChildItem $src -File) {
  $target = Join-Path $dst $f.Name
  if ($f.Extension -eq '.ps1') { Copy-Item $f.FullName $target -Force }
  else {
    # Scripts run by sh must have LF line endings, whatever the checkout used.
    $text = [IO.File]::ReadAllText($f.FullName) -replace "`r`n", "`n"
    [IO.File]::WriteAllText($target, $text, (New-Object Text.UTF8Encoding($false)))
  }
  Write-Host "Installed $($f.Name)"
}
Write-Host 'Done. Commits and pushes are now checked for secrets and private values, and commits also for lint.'
