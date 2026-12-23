# A service URL on this PC, taken from Compose itself: it knows the published port, so there is no guessed default
# here. A caller that needs it while the service is down gets a clear error instead.

. (Join-Path $PSScriptRoot 'endpoints.ps1')
# Each service and the setting that holds its port inside the container.
$script:ServicePorts = @{
  'yahoo-finance' = 'YAHOO_FINANCE_CONTAINER_PORT'; 'portfolio-service' = 'PORTFOLIO_CONTAINER_PORT'
  'web-api' = 'WEB_API_CONTAINER_PORT'; 'web-frontend' = 'FRONTEND_CONTAINER_PORT'; 'neo4j' = 'NEO4J_HTTP_CONTAINER_PORT'
  'zep-graphiti' = 'GRAPHITI_CONTAINER_PORT'; 'postgresql' = 'POSTGRES_CONTAINER_PORT'
}
function Get-ServiceUrl {
  param(
    [Parameter(Mandatory)][string]$Service,
    [string]$Path = '',
    [string]$Url
  )
  if ($Url) { return $Url.TrimEnd('/') }
  if (-not $script:ServicePorts[$Service]) { throw "No port setting is known for the $Service service (tools/service-url.ps1)." }
  $containerPort = Get-Endpoint $script:ServicePorts[$Service]
  $mapping = @(& (Join-Path $PSScriptRoot 'compose.ps1') port $Service $containerPort 2>$null) | Where-Object { $_ } | Select-Object -First 1
  if (-not $mapping) { throw "The $Service service is not running: start it with .\tools\compose.ps1 up -d $Service." }
  $mapping = ([string]$mapping).Trim()
  $at = $mapping.LastIndexOf(':')
  $hostPart = $mapping.Substring(0, $at).Trim().Trim('[', ']')
  $port = $mapping.Substring($at + 1).Trim()
  if ($hostPart -match '^[0.:]*$') { $hostPart = Get-Endpoint 'PUBLIC_HOST' }   # published on every address
  return "http://${hostPart}:$port$Path"
}
