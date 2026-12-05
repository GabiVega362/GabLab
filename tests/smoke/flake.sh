#!/usr/bin/env bash
set -euo pipefail
nix flake check --no-build --no-write-lock-file
# Force the real system derivations, not just the flake output shape.
nix eval --no-write-lock-file --impure --json --expr '
  builtins.mapAttrs (_: host: host.config.system.build.toplevel.drvPath)
    (builtins.getFlake (toString ./.)).nixosConfigurations
'
printf '\n'
