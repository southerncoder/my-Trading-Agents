# Starts the local image service (Forge) for the nightly run, if it is configured and not already up.
# "If available" means: a launch command is set in docker/secrets/art-profiles.json (gitignored, host-specific) under
# backends.forge.start. A public clone has no such command, so this prints one line and does nothing — the slide
# pictures then fall back exactly as before (code-drawn owl, or no banner image without Pillow). Always exits 0:
# the image service is a nice-to-have and must never fail the night.
#
#   .\tools\start-forge.ps1            # start if configured and not answering, wait until its API is ready
#   .\tools\start-forge.ps1 -Quiet     # same, fewer messages
#
# Put the real, machine-specific launch in docker/secrets/art-profiles.json, for example:
#   { "backends": { "forge": {
#       "start": "<path to the launcher, e.g. a .bat>",     // it must start the API
#       "start_dir": "<folder>",                            // working directory (defaults to the start file's folder)
#       "start_args": "--api",                              // optional extra arguments
#       "start_wait_s": 300                                 // how long to wait for the API (default 300)
#   } } }
param([switch]$Quiet)
$ErrorActionPreference = 'Continue'
function Say([string]$m) { if (-not $Quiet) { Write-Host $m } }

$root = Split-Path $PSScriptRoot -Parent
$base = Join-Path $PSScriptRoot 'art-profiles.json'
if (-not (Test-Path $base)) { Say 'Forge: no art-profiles.json; skipping.'; exit 0 }
try {
  $profile = Get-Content $base -Raw | ConvertFrom-Json
  $localPath = Join-Path $root 'docker\secrets\art-profiles.json'
  $forge = $profile.backends.forge
  if (Test-Path $localPath) {
    $localForge = (Get-Content $localPath -Raw | ConvertFrom-Json).backends.forge
    if ($localForge) { foreach ($p in $localForge.PSObject.Properties) { $forge | Add-Member -NotePropertyName $p.Name -NotePropertyValue $p.Value -Force } }
  }
} catch { Say "Forge: could not read art profile ($($_.Exception.Message)); skipping."; exit 0 }

# The address is a setting (FORGE_URL in docker/secrets/endpoints.env); the profile only names it.
. (Join-Path $PSScriptRoot 'endpoints.ps1')
try { $url = [regex]::Replace([string]$forge.url, '\$\{(\w+)\}', { param($m) Get-Endpoint $m.Groups[1].Value }) } catch { Say "Forge: $($_.Exception.Message) Skipping."; exit 0 }
if (-not $url) { Say 'Forge: no address in the art profile; skipping.'; exit 0 }
$probe = "$url/sdapi/v1/options"
function Test-Forge { try { Invoke-WebRequest -Uri $probe -UseBasicParsing -TimeoutSec 5 | Out-Null; $true } catch { $false } }

if (Test-Forge) { Say "Forge: already up at $url."; exit 0 }
$start = [string]$forge.start
if (-not $start) { Say 'Forge: no launch command configured (backends.forge.start in docker/secrets/art-profiles.json); the nightly art will use the code-drawn owl.'; exit 0 }
if (-not (Test-Path $start)) { Say "Forge: configured launcher not found ($start); skipping."; exit 0 }

$dir = if ($forge.start_dir) { [string]$forge.start_dir } else { Split-Path $start -Parent }
$wait = if ($forge.start_wait_s) { [int]$forge.start_wait_s } else { 300 }
$fileArgs = if ($forge.start_args) { [string]$forge.start_args } else { '' }
Say "Forge: starting $start ..."
try {
  if ($fileArgs) { Start-Process -FilePath $start -ArgumentList $fileArgs -WorkingDirectory $dir -WindowStyle Hidden }
  else { Start-Process -FilePath $start -WorkingDirectory $dir -WindowStyle Hidden }
} catch { Say "Forge: could not launch ($($_.Exception.Message)); the nightly art will use the code-drawn owl."; exit 0 }

$deadline = (Get-Date).AddSeconds($wait)
while (-not (Test-Forge) -and (Get-Date) -lt $deadline) { Start-Sleep -Seconds 5 }
if (Test-Forge) { Say "Forge: ready at $url." } else { Say "Forge: did not answer within $wait s; the nightly art will use the code-drawn owl." }
exit 0
