#!/usr/bin/env sh
# Shared by the hooks: runs tools/privacy_check.py with the given options, reading the hook's stdin.
cd "$(git rev-parse --show-toplevel)" || exit 1
[ -f tools/privacy_check.py ] || { echo "[privacy] skipped: tools/privacy_check.py is not on this branch"; exit 0; }
for py in python3 python; do
  # On Windows `python3` can be a store shortcut that does nothing, so try it first.
  if "$py" -c '' >/dev/null 2>&1 </dev/null; then exec "$py" tools/privacy_check.py "$@"; fi
done
echo "[privacy] Python is needed for tools/privacy_check.py and was not found" >&2
exit 1
