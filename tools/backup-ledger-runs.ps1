<#
.SYNOPSIS
  Copies the run archive (data/ledger/runs plus the ledger files) and the watchlist to a second disk. Add-only: it never deletes or mirrors,
  so a mistake in the source can never remove what was already backed up.
.EXAMPLE
  .\tools\backup-ledger-runs.ps1
  .\tools\backup-ledger-runs.ps1 -Destination 'D:\path\to\second-disk\ledger'
#>
param(
  [string]$Destination = $(if ($env:TA_BACKUP_DIR) { $env:TA_BACKUP_DIR } else { Join-Path (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent) 'my-Trading-Agents-ledger-backup' })
)
$ErrorActionPreference = 'Continue'
$root = Split-Path $PSScriptRoot -Parent
$src = Join-Path $root 'data\ledger'
$drive = Split-Path -Qualifier $Destination
if ($drive -and -not (Test-Path "$drive\")) {
  Write-Warning "Backup skipped: $drive is not connected ($Destination). Plug the drive in and run tools\backup-ledger-runs.ps1."
  exit 0
}
New-Item -ItemType Directory -Force -Path $Destination | Out-Null
# First, so a robocopy error below cannot skip it.
try { . (Join-Path $PSScriptRoot 'watchlist.ps1'); $null = Backup-Watchlist -Destination (Join-Path $Destination 'watchlist') } catch { Write-Warning "Watchlist backup failed: $($_.Exception.Message)" }
# /E subfolders, no /MIR and no /PURGE (add-only); /XO leaves a newer backup copy alone; quiet except the totals.
$null = robocopy (Join-Path $src 'runs') (Join-Path $Destination 'runs') /E /XO /R:1 /W:1 /NFL /NDL /NP /NJH /NJS
$rc = $LASTEXITCODE
foreach ($f in 'history.jsonl', 'decisions.jsonl') { if (Test-Path (Join-Path $src $f)) { Copy-Item (Join-Path $src $f) (Join-Path $Destination $f) -Force } }
if ($rc -ge 8) { Write-Warning "Backup finished with robocopy errors (code $rc). Check $Destination."; exit 1 }
$n = (Get-ChildItem (Join-Path $Destination 'runs') -Recurse -File -ErrorAction SilentlyContinue | Measure-Object).Count
Write-Host "Backed up the run archive to $Destination ($n files in runs)."
