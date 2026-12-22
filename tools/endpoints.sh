# Source this: hosts, ports and addresses from docker/secrets/endpoints.env (gitignored; copy tools/endpoints.env.example).
endpoints_file="$(dirname "${BASH_SOURCE[0]}")/../docker/secrets/endpoints.env"
if [ ! -f "$endpoints_file" ]; then
  echo "No docker/secrets/endpoints.env. Copy tools/endpoints.env.example there and fill in your hosts and ports." >&2
  exit 1
fi
set -a
. "$endpoints_file"
set +a
