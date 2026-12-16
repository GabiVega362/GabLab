{ pkgs, ... }:

# ┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓
# ┃                 Services                  ┃
# ┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛
{
    virtualisation.docker.enable = true;
    environment.etc."rakazo/compose.yaml".source = ./docker-compose.images.yml;

    systemd = {
        services = {
            docker = {
                requires = [ "firewall.service" ];
                after = [ "firewall.service" ];
            };
            rakazo = {
                description = "Mis esclavos";
                wantedBy = [ "multi-user.target" ];
                requires = [ "docker.service" ];
                after = [ "docker.service" ];
                serviceConfig = {
                    Type = "oneshot";
                    RemainAfterExit = true;
                    WorkingDirectory = "/var/lib/rakazo";
                    # El updater comparte este directorio, no los enlaces de /etc al store de Nix.
                    ExecStartPre = "${pkgs.coreutils}/bin/install -m 0644 /etc/rakazo/compose.yaml /var/lib/rakazo/docker-compose.images.yml";
                    ExecStart = "${pkgs.docker-compose}/bin/docker-compose --env-file /var/lib/rakazo/.env -f /var/lib/rakazo/docker-compose.images.yml up -d";
                    ExecStop = "${pkgs.docker-compose}/bin/docker-compose --env-file /var/lib/rakazo/.env -f /var/lib/rakazo/docker-compose.images.yml stop";
                    TimeoutStopSec = "55min";
                };
            };

            rakazo-retencion-imagenes = {
                description = "Retirar imágenes antiguas de Rakazo sin uso";
                after = [ "docker.service" "rakazo.service" ];
                path = [ pkgs.docker ];
                serviceConfig = {
                    Type = "oneshot";
                    ExecStart = "${pkgs.python3}/bin/python3 -I ${./retener_imagenes.py}";
                    TimeoutStartSec = "30min";
                    Nice = 10;
                };
            };

            rakazo-documentary-supervisor = {
                requires = [ "rakazo.service" ];
                after = [ "rakazo.service" ];
                serviceConfig = {
                    Type = "exec";
                    ExecStart = "${pkgs.docker}/bin/docker exec -u 1000:1000 rakazo-api-1 node --import tsx /data/documentary-supervisor/supervisor.mjs /data/documentary-supervisor/config.json";
                    ExecStop = "-${pkgs.docker}/bin/docker exec -u 1000:1000 rakazo-api-1 /usr/bin/pkill -TERM -f '^node --import tsx /data/documentary-supervisor/supervisor[.]mjs /data/documentary-supervisor/config[.]json$'";
                };
            };
        };
        timers.rakazo-retencion-imagenes = {
            wantedBy = [ "timers.target" ];
            timerConfig = {
                OnCalendar = "*-*-* 04:40:00 Europe/Madrid";
                Persistent = true;
            };
        };
        timers.rakazo-documentary-supervisor = {
            wantedBy = [ "timers.target" ];
            timerConfig = {
                OnCalendar = "*-*-* 06:05:00 Europe/Madrid";
                Persistent = true;
            };
        };
    };

# ┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┓
# ┃                 Network                   ┃
# ┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━┛

    networking.firewall.extraCommands = ''
        # Contenedores: sin conexiones nuevas hacia la propia VM.
        ip46tables -I nixos-fw 1 -i docker0 -m conntrack ! --ctstate ESTABLISHED,RELATED -j DROP
        ip46tables -I nixos-fw 1 -i br+ -m conntrack ! --ctstate ESTABLISHED,RELATED -j DROP

        # Preparar la cadena incluso si Docker todavia no ha arrancado.
        iptables -w -nL DOCKER-USER >/dev/null 2>&1 ||
            iptables -w -N DOCKER-USER

        # shortcut: solo web IPv4 en 5173 y bridges estandar; revisar si cambia la publicacion.
        iptables -w -C DOCKER-USER -i ens18 ! -s 10.10.20.1 -p tcp --dport 5173 -m conntrack --ctdir ORIGINAL -j DROP 2>/dev/null ||
            iptables -w -I DOCKER-USER 1 -i ens18 ! -s 10.10.20.1 -p tcp --dport 5173 -m conntrack --ctdir ORIGINAL -j DROP
    '';
}