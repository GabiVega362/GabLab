from statistics import median
from time import perf_counter

from tests.support import FLAKE, command


if __name__ == "__main__":
    argv = (
        "nix", "eval", "--offline", "--no-write-lock-file", "--impure", "--json",
        "--expr", f"(import ./tests/contract/config.nix) {FLAKE}",
    )
    command(*argv)  # Warm local caches; no builds or downloads measured.
    samples = []
    for _ in range(5):
        start = perf_counter()
        command(*argv)
        samples.append(perf_counter() - start)
    print("Evaluación de contratos Nix, caché caliente (s):",
          ", ".join(f"{sample:.3f}" for sample in samples))
    print(f"Mediana {median(samples):.3f}; mín. {min(samples):.3f}; máx. {max(samples):.3f}")
