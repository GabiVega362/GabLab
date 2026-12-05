f:
let
  configs = builtins.mapAttrs (_: h: h.config) f.nixosConfigurations;
  r = configs.router;
  e = configs.esbirros;
  s = configs.spidernet;
  router = {
    lan = (builtins.head r.networking.interfaces.ens18.ipv4.addresses).address;
    lab = (builtins.head r.networking.interfaces.ens20.ipv4.addresses).address;
    wg = r.networking.wireguard.interfaces.wireguard.ips;
    dnsHosts = r.services.pihole-ftl.settings.dns.hosts;
    piholePorts = r.services.pihole-web.ports;
    nft = r.networking.nftables.enable;
    inherit (r.networking.nftables) ruleset;
    firewall = r.networking.firewall.enable;
    nat = r.networking.nat.enable;
    forwarding = r.boot.kernel.sysctl."net.ipv4.ip_forward";
    caddy = toString r.services.caddy.configFile;
    acme = { inherit (r.security.acme.certs."gablab.wtf") domain extraDomainNames environmentFile; };
  };
  esbirros = {
    lab = (builtins.head e.networking.interfaces.ens18.ipv4.addresses).address;
    gw = e.networking.defaultGateway.address;
    dockerRequires = e.systemd.services.docker.requires;
    dockerAfter = e.systemd.services.docker.after;
    inherit (e.systemd.services.rakazo.serviceConfig) ExecStart ExecStop;
    compose = toString e.environment.etc."rakazo/compose.yaml".source;
    timer = e.systemd.timers.rakazo-documentary-supervisor.timerConfig;
    supervisorRequires = e.systemd.services.rakazo-documentary-supervisor.requires;
  };
  spidernet = {
    lan = (builtins.head s.networking.interfaces.ens18.ipv4.addresses).address;
    pairdrop = s.services.pairdrop.port;
    arrPorts = {
      prowlarr = s.services.prowlarr.settings.server.port;
      sonarr = s.services.sonarr.settings.server.port;
      radarr = s.services.radarr.settings.server.port;
      bazarr = s.services.bazarr.listenPort;
    };
    homeMedia = { inherit (s.fileSystems."/data") fsType options; };
    users = builtins.mapAttrs (name: _: s.users.users.${name}.extraGroups) {
      sonarr = null; radarr = null; bazarr = null;
    };
    mediaGid = s.users.groups.nas-media.gid;
    indexer = {
      inherit (s.systemd.services.arr-indexers.serviceConfig)
        DynamicUser NoNewPrivileges PrivateTmp ProtectHome ExecStart CapabilityBoundingSet;
    };
  };
in { inherit router esbirros spidernet; }
