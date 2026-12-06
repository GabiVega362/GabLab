# Pruebas de GabLab

Desde la raíz del checkout:

```bash
bash tests/run.sh                     # batería por defecto
bash tests/run.sh unit contract       # sólo las categorías indicadas
bash tests/run.sh coverage benchmark  # mediciones opcionales
```

Requisitos: Linux x86_64, Git, Bash, Nix con flakes y Python ≥ 3.9.
Para `functional`, `acceptance`, `property` y `mutation` hacen falta namespaces
de usuario y red sin privilegios (`unshare -Urn`) e `ip`; además, `functional`
requiere `nsenter`, `sysctl`, veth y nftables del kernel y su CLI, y las suites
de Caddy necesitan `openssl`. No usar `sudo`. `coverage` requiere `uv`, que
resuelve una versión fija de coverage.py. Nix puede descargar herramientas o
la fuente fijada del indexador si no están en caché, sin reescribir `flake.lock`.
No se inicia Docker, se carga un secreto, se contacta con un upstream real ni
se aplica configuración al host. Caddy y nftables sólo reciben tráfico dentro
del namespace desechable.

| Carpeta | Qué comprueba |
| --- | --- |
| [unit/](unit/) | Módulos Nix compartidos, manifiesto/cabeceras Agenix, parser Torznab y cálculo PoW del indexador parcheado. |
| [functional/](functional/) | nftables real: tráfico sintético permitido y denegado, DNS TCP/UDP, NAT y aislamiento LAN/laboratorio/VPN. Control previo sin reglas para cada camino denegado. No establece túneles WireGuard. |
| [component/](component/) | Ambos Compose con el parser real y entorno ficticio; HTTP del indexador real sobre un par de sockets Unix, con upstream simulado. No arrancan las imágenes. |
| [fuzz/](fuzz/) | 256 entradas de descubrimiento con ruido binario y enlaces mezclados, con semilla y caso reproducibles. No es fuzzing guiado por cobertura. |
| [property/](property/) | La lista de acceso de Esbirros, evaluada con Caddy y TLS reales para las 256 direcciones IPv4 del segmento VPN. No generaliza a IPv6. |
| [contract/](contract/) | DNS, TLS, listener y destinos Caddy/Compose/Nix; arranque declarado, montaje NFS y hardening del indexador. |
| [acceptance/](acceptance/) | Peticiones HTTPS a los cinco virtual hosts con TLS de prueba, upstreams locales y rechazo de un origen no autorizado. |
| [regression/](regression/) | Respuestas de descubrimiento y descarga del indexador que construye Nix, sin descargar ficheros. |
| [mutation/](mutation/) | Control con el Caddyfile intacto y dos mutaciones dirigidas en copias temporales. Sólo cuentan si el servidor arranca y cambia el comportamiento esperado. No es un score global. |
| [lint/](lint/), [static/](static/) | Sintaxis Nix y Bash de pruebas, avisos de Statix y declaraciones sin uso de Deadnix. |
| [smoke/](smoke/) | Flake y evaluación de las derivaciones de los tres hosts; no construye ni arranca los sistemas completos. |
| [coverage/](coverage/) | Líneas y ramas ejecutadas de `arr_indexers/dontorrent.py` del paquete que construye Nix. No hay porcentaje global de IaC. Imprime el informe aunque fallen asserts y devuelve error igualmente. |
| [benchmark/](benchmark/) | Cinco evaluaciones Nix de contratos con caché local caliente, sin umbral artificial. No mide carga real de servicios. |

## Límites

- La regresión de descarga comprueba que el indexador parcheado rechaza
  URLs HTTP o con un host distinto del esperado. Statix y Deadnix fallan
  si detectan avisos.
- El lanzador continúa con otras categorías si una falla, pero devuelve un
  estado no cero. No hay skips silenciosos si faltan herramientas o namespaces.
- Se descartan por ahora verificación formal (no hay modelo formal vinculado
  a la configuración ejecutada), usabilidad y UI/UX (no hay frontend versionado),
  carga/rendimiento de producción (sin entorno y objetivos de carga acordados)
  y pentest (las comprobaciones de aislamiento son defensivas y no son un
  pentest). Tampoco se verifican ACME real, NAS, servicios activos ni despliegue.
