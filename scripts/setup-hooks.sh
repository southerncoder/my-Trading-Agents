#!/usr/bin/env bash
# Installs the repo's git hooks into .git/hooks (hooks are not tracked by git).
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
[ -d "$root/.git/hooks" ] || { echo "No .git/hooks folder. Run this from a clone of the repository." >&2; exit 1; }
for f in "$root"/scripts/hooks/*; do
  [ -f "$f" ] || continue
  cp "$f" "$root/.git/hooks/$(basename "$f")"
  chmod +x "$root/.git/hooks/$(basename "$f")"
  echo "Installed $(basename "$f")"
done
echo "Done. Commits and pushes are now checked for secrets and private values, and commits also for lint."
