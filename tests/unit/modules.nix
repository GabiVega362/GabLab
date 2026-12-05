let
  network = import ../../corns/modules/network.nix;
  boot = import ../../corns/modules/boot.nix;
  disk = (import ../../corns/modules/disko.nix).disko.devices.disk.main;
in { inherit network boot disk; }
