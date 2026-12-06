# ┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓
# ┃                   Tools                   ┃
# ┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛
{ inputs, pkgs, ... }:

let
    arrIndexersPatch = pkgs.writeText "arr-indexers-url-validation.patch" ''
        --- a/arr_indexers/dontorrent.py
        +++ b/arr_indexers/dontorrent.py
        @@ -87,2 +87,2 @@
        -        if parsed.scheme not in {"http", "https"}:
        +        if parsed.scheme != "https":
                     continue
        @@ -606 +606,8 @@
        -        return absolute_url(base_url, download_url)
        +        resolved_url = absolute_url(base_url, download_url)
        +        base = urllib.parse.urlparse(base_url)
        +        resolved = urllib.parse.urlparse(resolved_url)
        +        if resolved.scheme != "https" or resolved.hostname != base.hostname:
        +            raise RuntimeError(
        +                "proof-of-work response returned an unexpected download URL"
        +            )
        +        return resolved_url
    '';

    arrIndexersSrc = pkgs.applyPatches {
        name = "arr-indexers-0e235c0-src";
        src = pkgs.fetchFromGitHub {
            owner = "Pegoku";
            repo = "arr-indexers";
            rev = "0e235c067c37895b017b48322d33bfdddfee150a";
            hash = "sha256-BcSsjzWpNJPRocyKqotl36/o4EXgUxhNTi5xNAiet98=";
        };
        patches = [ arrIndexersPatch ];
    };
in
{
# ┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓
# ┃                 Storage                   ┃
# ┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛

    # Monta al acceder para que un NAS apagado no bloquee el arranque.
    fileSystems."/data" = {
        device = "192.168.1.149:/";
        fsType = "nfs";
        options = [
            "nfsvers=4.2"          # Versión validada con el NAS.
            "x-systemd.automount"  # Monta cuando un servicio accede a /data.
            "noauto"               # Evita el montaje directo durante el arranque.
            "_netdev"              # Indica que el sistema de archivos necesita red.
            "nofail"               # Permite arrancar aunque el NAS no esté disponible.
        ];
    };

    # El NAS expone las bibliotecas con GID 10; los servicios necesitan
    # escritura para importar medios y guardar subtítulos.
    users = {
        groups.nas-media.gid = 10;
        users = {
            sonarr.extraGroups = [ "nas-media" ];
            radarr.extraGroups = [ "nas-media" ];
            bazarr.extraGroups = [ "nas-media" ];
        };
    };

# ┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓
# ┃                 Services                  ┃
# ┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛

    services = {
        # Los *arr no se publican; Seerr se conecta por localhost.
        prowlarr = {
            enable = true;
            openFirewall = false;
        };

        sonarr = {
            enable = true;
            openFirewall = false;
            # Mantener Sonarr 4 estable mientras el pin común traiga Sonarr 5 preliminar.
            package = inputs.nixpkgs-sonarr.legacyPackages.${pkgs.stdenv.hostPlatform.system}.sonarr;
        };

        radarr = {
            enable = true;
            openFirewall = false;
        };

        bazarr = {
            enable = true;
            openFirewall = false;
        };

        seerr.enable = true;
    };

    # Adaptador Torznab local para DonTorrent. No se expone a la LAN.
    systemd.services.arr-indexers = {
        description = "DonTorrent Torznab adapter";
        wantedBy = [ "multi-user.target" ];
        wants = [ "network-online.target" ];
        after = [ "network-online.target" ];
        environment = {
            PYTHONPATH = "${arrIndexersSrc}";
            DONTORENT_BASE_URL = "auto";
            DONTORENT_PROXY_SOURCE_URL = "https://donproxies.com/";
            ARR_INDEXERS_LOG_LEVEL = "INFO";
        };
        serviceConfig = {
            ExecStart = "${pkgs.python3}/bin/python -m arr_indexers --site dontorrent --host 127.0.0.1 --port 9697";
            DynamicUser = true;
            Restart = "on-failure";
            RestartSec = "5s";
            UMask = "0077";
            NoNewPrivileges = true;
            PrivateDevices = true;
            PrivateTmp = true;
            ProtectControlGroups = true;
            ProtectHome = true;
            ProtectHostname = true;
            ProtectKernelModules = true;
            ProtectKernelTunables = true;
            ProtectSystem = "strict";
            RestrictAddressFamilies = [ "AF_INET" "AF_INET6" ];
            RestrictRealtime = true;
            RestrictSUIDSGID = true;
            LockPersonality = true;
            MemoryDenyWriteExecute = true;
            CapabilityBoundingSet = "";
        };
    };
}
