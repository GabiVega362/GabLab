# Continuidad de la revista privada de Rakazo

El supervisor prepara una tirada solo cuando las lecturas del lote están completas y aprobadas. Comprueba los recibos de clasificación, del especialista y de Tindwyl. En una continuación, contrasta el `sourceReceipt` con la asignación guardada en las tareas nativas. Tindwyl aprueba la huella de la redacción exacta antes de preparar el parche. Las figuras aprobadas se enlazan mediante un dossier ZIP privado, sin consumir plazas de imágenes en la Page.

La rutina de Elend usa `save_page` con `preparedEdition: true`. El adaptador lee el paquete privado de la fecha en Madrid, verifica la rutina, la versión y las huellas, y delega el guardado al handler nativo. `taller/patch-save-page-085496a.mjs` solo admite las distribuciones verificadas de esa revisión de Rakazo. No aplicar el parche a otra revisión ni darlo por persistente después de recrear el contenedor.

La recuperación de imágenes citadas se activa de forma optativa mediante `citedArticleMediaLookup` en la configuración privada: reutiliza el archivo antes de consultar, vincula la cuenta autorizada y limita a un intento por publicación citada. No hay reintento automático.

## Comprobaciones y alcance

```sh
node --test tools/rakazo-continuity/*.test.mjs tools/rakazo-continuity/taller/*.test.mjs
```

La integración `taller/continuidad.integration.mjs` requiere el runtime de Rakazo y su base de datos. Se ejecuta en una copia de los módulos bajo `/tmp/elend-cycle-*`, con un paquete privado temporal en ese directorio y una Page `fixture-*`. La prueba rechaza el paquete real, usa recibos sintéticos y revierte las escrituras de la Page al finalizar.

Esta copia no incluye configuración, secretos, recibos ni contenido de producción. Las marcas `REPLACE_EDITORIAL_*` y `REPLACE_CAFE_PAGE_ID` deben sustituirse en la copia privada de despliegue por los identificadores del entorno; no se deben incluir en Git los valores sustituidos. El commit por sí solo no instala ni reinicia servicios.
