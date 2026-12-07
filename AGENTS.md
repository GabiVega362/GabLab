# GabLab

GabLab declara con Nix la configuración de su pasarela y sus servidores NixOS. El checkout describe la configuración candidata; no demuestra qué generación, contenedores o reglas están activos.

## ⚖️ Normas de contribución

Antes de hacer cualquier cambio, **lee [CONTRIBUTING.md](CONTRIBUTING.md) entero**.
Es de lectura obligatoria para cualquier persona o agente de IA.

- No trabajes ni hagas commits directamente en `main`: usa una rama dedicada con el formato `tipo/descripcion-breve` (por ejemplo, `feat/x`, `fix/y`, `chore/z`).
- No fusiones sin autorización explícita de la persona responsable del proyecto; usa siempre `--no-ff`.
- Usa **Conventional Commits** con **ámbito obligatorio** (`type(scope): descripción breve en imperativo`).
- No añadas trailers `Co-Authored-By:` a los mensajes de commit.
- Todas las comprobaciones aplicables deben pasar antes de dar el cambio por terminado.

Si hay dudas sobre el flujo de Git, prevalece `CONTRIBUTING.md`.

## Pstack opcional

Usa Architect para comparar diseños cuando un cambio afecte a varios hosts o módulos. Trabaja directamente si la tarea es pequeña. Delega de forma adaptativa dentro del alcance autorizado, sin ampliar los permisos concedidos. Usa Swarm para tareas independientes, con un único escritor por checkout y worktrees separados si hay escrituras concurrentes. Usa Interrogate para revisar cambios delicados con evidencia verificable, sin aplicar correcciones durante la revisión. El agente principal comprueba los resultados y conserva la responsabilidad del cierre.

Pstack no concede permisos. Aplica las normas de operación y validación de este archivo y el flujo Git de [CONTRIBUTING.md](CONTRIBUTING.md). No uses los pasos de publicación o fusión de Pstack como sustituto del flujo de GabLab. Un worktree no aísla credenciales, red ni servicios. Si no puedes limitar el acceso de un subagente al alcance autorizado, no lo lances.

## Arquitectura y configuración de hosts

Parte de `flake.nix`: cada clave de `nixosConfigurations` apunta a `corns/hosts/<host>/default.nix`. Usa esa clave como objetivo de la flake; no la confundas con `networking.hostName` ni con el destino SSH. Las rutas siguientes son relativas al directorio de cada host:

- `router`: interfaces, reenvío, nftables y ACME en `default.nix`. Para seguir el recorrido de una conexión, consulta `.wireguard/`, `.pihole/`, `.caddy/CaddyFile` y `.nftables/tables.nft` según corresponda.
- `spidernet`: red y firewall en `default.nix`; servicios en `.pairdrop/` y `.vegflix/`. El montaje NFS y los servicios multimedia están en `.vegflix/`; el NAS no es un objetivo de esta flake.
- `esbirros`: red del nodo en `default.nix`; Docker, Compose de Rakazo, unidades, temporizador y filtrado de contenedores en el subdirectorio `esbirros/`.

## Módulos, nombres y dependencias

- Los imports son explícitos. Sigue los de cada host hasta `corns/modules/` (arranque, disco, usuarios y red/SSH) y los ficheros locales. Comprueba qué otros hosts importan un módulo antes de cambiarlo.
- Conserva las rutas y mayúsculas reales. `default.nix` es la entrada de cada host; los servicios no siguen un prefijo obligatorio ni todos viven en directorios ocultos. Mantén lo específico junto al host y comparte solo lo que deba comportarse igual.
- `flake.nix` incorpora Disko y Agenix a los sistemas y pasa los argumentos comunes con `specialArgs`. Comprueba los inputs y `flake.lock` antes de cambiar paquetes: Sonarr usa un input distinto. No actualices el lock como efecto lateral.
- Comprueba quién define cada opción antes de cambiar prioridades. Usa `lib.mkDefault` si una definición normal debe sustituir el valor **entero**, también cuando sea una lista. Si la lista debe acumular elementos de varios módulos, define las aportaciones a la misma prioridad: una definición normal descarta la de `mkDefault`, no se añade a ella. Reserva `lib.mkForce` para sustituciones intencionadas, como la puerta de enlace de Esbirros.
- Si hace falta condicionar configuración, usa `lib.mkIf`; si hay que combinar bloques independientes, considera `lib.mkMerge`. Ninguno sustituye a un import ni al orden de arranque de systemd.
- En unidades y scripts generados por Nix, referencia el ejecutable del host por su paquete (p. ej., `${pkgs.wireguard-tools}/bin/wg`) o declara su entorno de ejecución. No presupongas que el PATH interactivo, el del servicio y el del contenedor coinciden.

## Operación y seguridad

- Diagnostica sin modificar y respeta los cambios ajenos. Cada cambio concreto en un archivo `.nix` o en cualquier otro archivo de configuración de infraestructura requiere autorización explícita previa, incluido el formateo. El criterio es qué configura el archivo, no su extensión: también abarca `flake.lock`, `CaddyFile`, reglas nftables, Compose, claves SSH autorizadas y ficheros Agenix.
- Cada despliegue, reinicio o aplicación de reglas de red requiere autorización explícita previa para esa operación y su destino. Autorizar una edición o una prueba local no autoriza actuar sobre un sistema en servicio.
- Para red, identifica origen, destino y ruta (LAN, WireGuard, Internet o segmento de Esbirros). Contrasta DNS, interfaz de escucha, proxy, filtrado del router y del destino según el recorrido. Distingue tráfico al propio nodo de tráfico reenviado a un contenedor.
- Antes de tocar el acceso remoto, prepara una vía de recuperación utilizable y conserva la sesión existente. Después prueba una conexión nueva desde el origen previsto antes de cerrar la anterior. Para SSH consulta `corns/modules/network.nix`: el puerto 22 no es el SSH administrativo.
- Usa Agenix. `secrets.nix` asigna destinatarios a ficheros cifrados; en módulos consumidores usa la ruta de ejecución de `config.age.secrets.<nombre>.path`. No muestres ni guardes secretos en claro ni los interpoles en el Nix Store, diffs o registros.

## Validación y flujo de trabajo

- Entorno: `nix develop --no-update-lock-file` usa `shells/nixos.nix`. No entres en la shell, formatees ni ejecutes pruebas si el encargo es solo de inspección.
- Antes de cerrar un cambio, ejecuta `nix flake check --no-update-lock-file` y las comprobaciones aplicables. Si la flake necesita actualizar el lock, detente e informa; no retires la opción para conseguir que pase.
- Desde la raíz, `bash tests/run.sh` ejecuta la batería por defecto. Consulta `tests/README.md` para seleccionar categorías. La validación local puede descargar dependencias, construir herramientas y el indexador en el store, escribir cachés y temporales, y arrancar procesos de prueba. `coverage` es opcional y utiliza `uv`.
- Las pruebas de red se ejecutan sin `sudo`, en namespaces desechables. La categoría `functional` **aplica reglas nftables reales dentro del namespace**: la autorización debe cubrir esa prueba aislada, también si se lanza como parte de la batería por defecto. No autoriza aplicar reglas al host. Si falta aislamiento, no ejecutes la prueba fuera del lanzador.
- Evaluar una derivación no la construye. Para comprobar un sistema completo sin activarlo, usa `nix build --no-link --no-update-lock-file '.#nixosConfigurations.router.config.system.build.toplevel'`, sustituyendo `router` por el host objeto del cambio. `--no-link` evita el enlace `result`, no la escritura en el store.
- El procedimiento remoto de `README.md` usa `nixos-rebuild switch`: activa la configuración en el destino. Antes de un despliegue autorizado, confirma destino y recuperación; después verifica generación activa y comportamiento afectado desde la ruta prevista. Volver de generación no restaura los datos de las aplicaciones.
- Informa de qué comprobaste, dónde, resultado y pendientes. Distingue checkout, evaluación, compilación, activación y verificación en el destino. Si una comprobación aplicable falla o no se puede ejecutar, no des el cambio por terminado.

## Documentación por tarea

- Brainstorm / continuidad documental: `tools/rakazo-continuity/README.md` indica cómo ejecutar las pruebas Node y distingue los fixtures del entorno privado.
