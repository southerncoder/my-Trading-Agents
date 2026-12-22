# Dot-source to get Import-Endpoints: puts the hosts, ports and addresses from docker/secrets/endpoints.env (gitignored;
# copy tools/endpoints.env.example) into the environment. A value the caller already set wins. Nothing is built in: a missing
# file or an unfilled value stops with an error.
function Import-Endpoints([string]$File = (Join-Path $PSScriptRoot '..\docker\secrets\endpoints.env')) {
  if (-not (Test-Path -PathType Leaf $File)) {
    throw 'No docker/secrets/endpoints.env. Copy tools/endpoints.env.example there and fill in your hosts and ports.'
  }
  foreach ($line in Get-Content $File) {
    if ($line -notmatch '^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$') { continue }
    $name = $Matches[1]; $value = $Matches[2]
    if ([Environment]::GetEnvironmentVariable($name)) { continue }
    if (-not $value -or $value -match '<.*>') { throw "$name has no value in docker/secrets/endpoints.env." }
    [Environment]::SetEnvironmentVariable($name, $value)
  }
}

# One setting by name, or an error that says where to put it.
function Get-Endpoint([Parameter(Mandatory)][string]$Name) {
  Import-Endpoints
  $value = [Environment]::GetEnvironmentVariable($Name)
  if (-not $value) { throw "$Name is not set. Add it to docker/secrets/endpoints.env (see tools/endpoints.env.example)." }
  $value
}
