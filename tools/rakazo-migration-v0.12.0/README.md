# Esbirros: Rakazo v0.8.0 → v0.12.0

**v0.12.0 desplegada en Esbirros.** El [Compose versionado](../../corns/hosts/esbirros/esbirros/docker-compose.images.yml) coincide con la candidata `compose.yaml`, basada en el [Compose oficial de imágenes v0.12.0](https://github.com/elie222/rakazo/blob/v0.12.0/infra/compose/docker-compose.images.yml), con `v0.12.0` en lugar de `edge` como tag por defecto (app y computer). Conserva el proyecto `rakazo`, el PostgreSQL 16 fijado por digest y los volúmenes actuales. No usar el Compose de producción de upstream (PostgreSQL 18), su actualizador ni `down -v`. No cambiar claves ni ejecutar conversiones opcionales de cifrado en esta migración.

## Validado en la preparación

Compose 5.0.2 de Esbirros aceptó la candidata por stdin con `config --quiet`, el env real y las variables de la unidad, sin mostrar secretos ni escribir en la VM. La resolución conserva servicios, volúmenes, bind web `10.10.20.10`, API en loopback, origen HTTPS y montaje compartido. Las imágenes de app/computer existen para `linux/amd64`; Postgres vivo es 16.15 (`Etc/UTC`) y usa el mismo digest de la candidata. Las 49 pruebas locales de continuidad pasaron. En Esbirros se comprobó también que `node --import tsx` carga los diez módulos que usa el supervisor y encuentra todos los exports esperados en la imagen oficial v0.12.0. Se ejecutó como UID 1000, sin red, montajes del host ni credenciales reales, y con 384 MiB de límite. Esto no sustituye la prueba funcional ni la restauración.

El ensayo con datos sintéticos pasó en Esbirros durante una pausa autorizada. Los proyectos de prueba usaron redes internas, sin puertos publicados ni socket Docker. v0.12.0 arrancó sano tras pasar de 221 a 284 migraciones registradas y conservó los marcadores de PostgreSQL y `/data`. El dump y el archivo de `/data` se restauraron en volúmenes nuevos; v0.8.0 volvió a arrancar sano con las 221 migraciones y ambos marcadores. Producción se reanudó en v0.8.0, con los dos ordenadores y el timer activos y HTTP 200 por el proxy. El ensayo no creó un respaldo real ni ejecutó una rutina o Page de producción.

## Resultado del corte

Producción arrancó en v0.12.0 el 17/11/2026. `migrate` terminó con código 0; API, worker, supervisor y PostgreSQL están sanos; el proxy devolvió HTTP 200 y el timer está activo. PostgreSQL registra 284 migraciones aplicadas y conserva las 673 ejecuciones contabilizadas antes del corte. La regla temporal de mantenimiento se retiró. No se ejecutaron rutinas, Pages ni modelos de producción como prueba.

Respaldo en frío, dump y configuración: `/var/lib/rakazo/backups/cutover.OLTM9Sab` (root, `0700`). Se comprobó la copia cifrada en `~/.local/state/rakazo-backups/esbirros-pre-v0.12.0-20261117T200958Z.tar.age` descifrándola en flujo y contrastando los ocho SHA-256 antes de permitir la activación. La identidad de recuperación está en `~/.local/state/rakazo-backups/identity.agekey` y no debe copiarse junto al archivo cifrado. Se conserva la generación anterior `/nix/store/3mj33vl3qbr7bl3zjp4vsq5nxzrqnh3q-nixos-system-esbirros-gablab-26.05.20260418.b12141e`.

## Checklist previo al corte

1. **Ensayo sintético completado.** En un proyecto Docker aislado, sin conectores, salida de red, rutinas ni credenciales de producción, ensayar `v0.8.0 → v0.12.0` con los mismos Compose y PostgreSQL. Crear datos sintéticos en v0.8.0, respaldar, restaurar y verificar que `migrate` termine en cero y que API/worker/supervisor estén sanos. Restaurar también el estado anterior y arrancar v0.8.0 para comprobar la vuelta atrás. No arrancar una copia del worker con una BD real restaurada: podría recoger trabajos pendientes.
2. **Imports comprobados; prueba funcional pendiente.** En la imagen candidata, verificar con `node --import tsx` desde `/app/apps/api`, como UID 1000 y sin invocar sus puntos de entrada, que estén disponibles los módulos y exports internos que importan `supervisor.mjs`, `routine.mjs` y `pages.mjs` de `tools/rakazo-continuity/`. Probar el flujo con fixture: encola con el mismo nonce, conserva checkpoint y puede reabrir una Page existente. Esto no está cubierto por el healthcheck de Rakazo. Si se rompe la integración, no cortar.
3. Confirmar acceso al proxy, responsables, ventana sin trabajos largos, espacio para imágenes y respaldo, y almacenamiento cifrado separado para copia y recuperación. Registrar estado inicial: bots, rutinas y eventos pendientes, Pages representativas, último checkpoint y ordenadores activos. No copiar secretos a consola ni al repo. Acordar si hay almacenamiento de objetos externo; si lo hay, incluir su estado en el respaldo y en el ensayo de recuperación.
4. Preparar una generación de Esbirros cuyo único cambio funcional sea sustituir `corns/hosts/esbirros/esbirros/docker-compose.images.yml` por esta candidata. Revisar qué unidades y recursos cambiaría antes de activar. El Compose servido por `/etc/rakazo/compose.yaml` es declarativo; no se edita en la VM. Antes de la ventana, con autorización, descargar app y computer y contrastar los índices de GHCR: app `sha256:0ede140417319081bf646c97768976aaf0643e07b8ca2970d43da789ecff3b82`, computer `sha256:fceeee2f6eb34ca3a3cd6f83f6dbf30cd276c6edf9ccfab0c7ec22946a5bb1ad`. Conservar las imágenes v0.8.0 y la generación anterior.

## Corte autorizado

1. Pausar entradas en el proxy/conectores sin cambiar permisos de bots. Parar `rakazo-documentary-supervisor.timer`, esperar a que termine su servicio o pararlo ordenadamente y comprobar su checkpoint. No iniciar el servicio a mano como prueba. Esperar a que no queden turnos ni trabajos activos y detener ordenadamente los ordenadores de bots: son contenedores dinámicos, no servicios Compose. Confirmar que ninguno queda escribiendo en `rakazo_appdata`. Dejar constancia de las entradas que habrá que reintentar.
2. Parar `rakazo.service` mediante systemd. Confirmar que no quedan escritores. Para el respaldo lógico, arrancar **solo el contenedor PostgreSQL existente** con `docker start rakazo-postgres-1`, esperar a que esté sano y hacer el dump desde el host como root. Crear un directorio nuevo y privado (`0700`, `umask 077`, `$backup` absoluto) y usar `set -euo pipefail`. Ejemplo de núcleo del respaldo, no de despliegue:

   ```bash
   docker exec rakazo-postgres-1 sh -ec 'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$backup/rakazo.dump"
   docker exec -i rakazo-postgres-1 pg_restore --list < "$backup/rakazo.dump" > "$backup/rakazo.toc"
   docker stop rakazo-postgres-1
   for volume in rakazo_appdata rakazo_webassets; do
     dir=$(docker volume inspect --format '{{.Mountpoint}}' "$volume")
     test -d "$dir"
     tar --numeric-owner --acls --xattrs -C "$dir" -czf "$backup/$volume.tgz" .
     tar -tzf "$backup/$volume.tgz" > /dev/null
   done
   cp -L -- /var/lib/rakazo/rakazo.env "$backup/rakazo.env"
   (cd "$backup" && sha256sum rakazo.dump rakazo_appdata.tgz rakazo_webassets.tgz rakazo.env > SHA256SUMS)
   ```

   Conservar claves y configuración con acceso restringido. `pg_restore --list` solo valida el índice; no sustituye un restore. Como respaldo de reversión preferente, tomar un snapshot recuperable de la VM/disco **en este punto**, con PostgreSQL y escritores parados, o preparar y ensayar la restauración a volúmenes nuevos (dump, roles propietarios, grants y credenciales de la misma instantánea). Copiar el respaldo cifrado fuera de la VM. Si no hay punto de vuelta atrás comprobado, no activar.
3. Activar la generación aprobada con la candidata. Si la activación no arranca Rakazo, usar `systemctl start rakazo.service` (aplica URL, bind, límites y montaje compartido). Antes de activar, confirmar que el timer no podrá arrancar durante la validación, incluido un posible disparo pendiente por `Persistent=true`. `systemctl start` no es prueba de salud: comprobar `migrate` con código 0, Postgres/API/worker/supervisor `healthy`, web accesible a través del proxy, y que un ordenador iniciado por el supervisor usa v0.12.0 y conserva su home. Si reutiliza un contenedor antiguo, recrearlo por el ciclo soportado y solo tras verificar que los datos persistentes están en su volumen, no en su capa escribible.
4. Validar login, bots y sus permisos, rutinas y estado del supervisor, Pages privadas y acceso a artefactos. Revisar configuración de aprobación de webhooks/correo: desde v0.11 el modo de aprobación y `Always allow` también aplican a esos disparadores. No ejecutar rutinas reales ni gastar cuota como comprobación por defecto. Revisar el selector OAuth por `gpt-6.2-sol` / `gpt-6.2-astra` por separado; la actualización no garantiza que aparezcan. Reanudar entradas y timer cuando se acepte el resultado; confirmar el próximo disparo (timer persistente, puede recuperar uno omitido) y que no se duplica el trabajo.

## Si hay que volver

Con entradas bloqueadas y timer parado, parar la versión nueva y los ordenadores dinámicos. Preservar logs y estado fallido de forma privada. Volver a la generación v0.8.0 **con el estado anterior al corte** (snapshot en frío o restauración previamente ensayada de BD, archivos y claves). No arrancar v0.8.0 encima de la BD que ya tocó `migrate`; bajar el tag no revierte el esquema. Verificar salud, Pages, checkpoint, permisos y rutinas antes de restablecer entradas. Los cambios aceptados por v0.12.0 tras el snapshot no se recuperan automáticamente: conservarlos aparte y decidir cuáles reconciliar.
