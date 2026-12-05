#!/usr/bin/env bash
set -euo pipefail
mapfile -d '' -t files < <(git ls-files -co --exclude-standard -z -- '*.nix')
deadnix --fail -- "${files[@]}"
