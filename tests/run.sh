#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PYTHONDONTWRITEBYTECODE=1

# Only tooling, not a NixOS rebuild. Resolve from the same pin as the flake.
tools() {
    local outputs dir
    outputs=$(nix build --no-link --no-write-lock-file --print-out-paths --impure --expr "
        let pkgs = (builtins.getFlake (toString ./.)).inputs.nixpkgs.legacyPackages.x86_64-linux;
        in with pkgs; [ $* ]")
    while IFS= read -r dir; do export PATH="$dir/bin:$PATH"; done <<< "$outputs"
}

isolated() {
    export GABLAB_TEST_PARENT_NETNS
    GABLAB_TEST_PARENT_NETNS=$(readlink /proc/self/ns/net)
    unshare -Urn python3 -m unittest -v tests/"$1"/test_*.py
}

run() {
    local category=$1
    case "$category" in
        smoke) bash tests/smoke/flake.sh ;;
        lint) tools statix; bash tests/lint/check.sh ;;
        static) tools deadnix; bash tests/static/check.sh ;;
        acceptance|mutation|property) tools caddy; isolated "$category" ;;
        functional) isolated "$category" ;;
        component) tools docker-compose; python3 -m unittest -v tests/component/test_*.py ;;
        contract) tools caddy docker-compose; python3 -m unittest -v tests/contract/test_*.py ;;
        unit|fuzz|regression) python3 -m unittest -v tests/"$category"/test_*.py ;;
        coverage) bash tests/coverage/report.sh ;;
        benchmark) python3 -m tests.benchmark.evaluation ;;
        *) printf 'Categoría desconocida: %s\n' "$category" >&2; return 2 ;;
    esac
}

if (( $# == 0 )); then
    set -- smoke unit component contract functional acceptance fuzz property mutation regression lint static
fi

# Run independent categories even when one fails, but never report global success.
status=0
for category; do
    printf '\n== %s ==\n' "$category"
    (run "$category") &
    pid=$!
    wait "$pid" || status=1
done
exit "$status"
