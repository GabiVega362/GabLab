# ┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓
# ┃                   Tools                   ┃
# ┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛
{ ... }:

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

# ┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓
# ┃                 Services                  ┃
# ┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛

    # Los puertos solo se autorizan para Caddy en spidernet/default.nix.
    services.prowlarr = {
        enable = true;
        openFirewall = false;
    };

    services.sonarr = {
        enable = true;
        openFirewall = false;
    };

    services.radarr = {
        enable = true;
        openFirewall = false;
    };

    services.bazarr = {
        enable = true;
        openFirewall = false;
    };
}
