# Cómo contribuir al proyecto

> Esta guía se aplica a todas las personas y agentes que trabajen en este
> repositorio. Léela entera antes de hacer cualquier cambio.

## Reglas de obligado cumplimiento

### 1. No trabajes directamente en `main`

`main` es la rama estable. No hagas commits de trabajo directamente en ella.
Crea una rama dedicada antes de empezar cualquier cambio, por pequeño que sea.

Si ya has hecho cambios sin commit en `main`, para. Si son tuyos y pertenecen
al mismo trabajo, crea la rama desde el `HEAD` actual sin descartarlos:

```bash
git switch -c fix/mi-cambio
```

Si hay cambios ajenos, no los guardes en un stash ni los incluyas en tu commit.

### 2. No fusiones sin autorización explícita

Solo la persona responsable del proyecto puede autorizar una fusión. Espera
su indicación expresa; si hay dudas, pregunta. Usa siempre `--no-ff` para
conservar la topología de ramas en el historial:

```bash
git switch main
git merge --no-ff -m "chore(merge): integrate feat/mi-cambio" feat/mi-cambio
```

No hagas push a ninguna rama por iniciativa propia. Si la persona responsable
te indica expresamente que publiques en `main`, haz un push normal a
`origin/main`, sin abrir una pull request ni forzar el push.

### 3. Respeta la convención de nombres

Aplica las reglas de [nombres de ramas](#nombres-de-ramas) y
[mensajes de commit](#mensajes-de-commit).

### 4. Todas las comprobaciones aplicables deben pasar

Ejecuta la batería de comprobaciones vigente antes de dar el cambio por
terminado o pedir una fusión. En GabLab, usa `nix flake check` según
`README.md` y las comprobaciones específicas del cambio. Validar no autoriza
desplegar, reiniciar servicios ni aplicar reglas de red. Si alguna comprobación falla o no se puede ejecutar, deja
constancia: el cambio no está listo para fusionarse.

## Nombres de ramas

Usa el formato `tipo/descripcion-breve` en *kebab-case*. Después de la barra,
usa solo letras minúsculas sin tildes, números y guiones. Elige un nombre
concreto (`fix/aviso-ssl`, no `fix/cosas`) y dedica cada rama a un solo propósito.

| Prefijo | Uso |
| --- | --- |
| `feat/` | Funcionalidad nueva |
| `fix/` | Corrección de errores |
| `chore/` | Mantenimiento: dependencias, configuración, herramientas o limpieza |
| `docs/` | Solo documentación |
| `refactor/` | Reorganización de código sin cambiar su comportamiento |
| `style/` | Formato o espacios en blanco |
| `test/` | Solo pruebas |
| `perf/` | Mejoras de rendimiento |
| `cybinn/` | I+D interna o trabajo experimental |

## Mensajes de commit

Sigue estrictamente [Conventional Commits](https://www.conventionalcommits.org/).
El ámbito (`scope`) es obligatorio. Escribe la descripción en imperativo.
El cuerpo, si lo hay, explica por qué se hace el cambio, no qué se ha cambiado.
Los agentes de IA no deben añadir trailers `Co-Authored-By:`.

```text
type(scope): descripción breve en imperativo
```

Tipos: `feat`, `fix`, `chore`, `docs`, `refactor`, `style`, `test` y `perf`.
Tienen el mismo significado que sus prefijos de rama. Los commits de fusión
siguen el mismo formato; especifica el mensaje con `-m`.

Ejemplos válidos:

```text
feat(browser): add SSL preflight check
fix(cli): remove the extra blank line from help
chore(deps): update Playwright
docs(git): document branch conventions
test(config): add a regression test for invalid input
refactor(core): extract config parsing
```

Ejemplos inválidos: `fix stuff` (sin formato ni ámbito), `feat(ui): Added new logo`
(pasado), `update` (impreciso), `WIP` (no se sube a una rama compartida) y un
commit que mezcle correcciones, dependencias y refactors no relacionados.

## Resumen del flujo

1. Parte de un `main` actualizado y crea una rama dedicada (`git switch -c docs/guia`).
2. Haz el cambio, valida y crea los commits con el formato acordado.
3. Antes de pedir la fusión, comprueba que todas las validaciones han pasado.
4. Publica la rama de trabajo solo si te lo indican expresamente.
5. Fusiona solo con autorización explícita y usando `--no-ff`. Si te indican que publiques la fusión, sube `main` directamente, sin PR.
6. Comprueba que `main` contiene todos los commits de la rama fusionada
   (también en el remoto si publicaste la rama). Después borra la rama de
   trabajo en local y, si existe, en el remoto. No fuerces el borrado ni borres
   una rama con trabajo pendiente.
