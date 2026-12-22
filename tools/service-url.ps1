# A service URL on this PC, taken from Compose itself: it knows the published port, so there is no guessed default
# here. A caller that needs it while the service is down gets a clear error instead.
function Get-ServiceUrl {
  param(
    [Parameter(Mandatory)][string]$Service,
    [Parameter(Mandatory)][int]$ContainerPort,
    [string]$Path = '',
    [string]$Url
  )
  if ($Url) { return $Url.TrimEnd('/') }
  $mapping = @(& (Join-Path $PSScriptRoot 'compose.ps1') port $Service $ContainerPort 2>$null) | Where-Object { $_ } | Select-Object -First 1
  if (-not $mapping) { throw "The $Service service is not running: start it with .\tools\compose.ps1 up -d $Service." }
  $mapping = ([string]$mapping).Trim()
  $at = $mapping.LastIndexOf(':')
  $hostPart = $mapping.Substring(0, $at).Trim().Trim('[', ']')
  $port = $mapping.Substring($at + 1).Trim()
  if ($hostPart -in @('', '0.0.0.0', '::')) { $hostPart = 'localhost' }
  return "http://${hostPart}:$port$Path"
}
