#!/usr/bin/env bash
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export COVERAGE_FILE="$tmp/.coverage"
coverage() { uv run --no-project --python "$(command -v python3)" --with coverage==7.13.4 python -m coverage "$@"; }

# Measure the real Nix-patched module, not fixtures, stdlib or tests. Report
# both lines and branches even if the assertions fail, preserving both statuses.
status=0
coverage run --branch --include='*/arr_indexers/dontorrent.py' -m unittest -v \
    tests/unit/test_indexer.py tests/fuzz/test_indexer.py tests/regression/test_indexer.py \
    tests/component/test_indexer_http.py || status=1
coverage report --show-missing || status=1
exit "$status"
