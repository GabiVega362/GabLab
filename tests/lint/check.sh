#!/usr/bin/env bash
set -euo pipefail
status=0
while IFS= read -r -d '' file; do
    nix-instantiate --parse "$file" >/dev/null || status=1
    statix check "$file" || status=1
done < <(git ls-files -co --exclude-standard -z -- '*.nix')
while IFS= read -r -d '' file; do
    bash -n "$file" || status=1
done < <(git ls-files -co --exclude-standard -z -- 'tests/*.sh')
exit "$status"
