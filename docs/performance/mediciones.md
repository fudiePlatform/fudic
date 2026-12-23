# Mediciones de rendimiento

Lo que se ha medido de verdad, con cómo se midió y lo que queda abierto. Cada medida dice su
fecha y su máquina: una cifra sin eso no se compara con nada.

## 1. La primera página de `fudic dev` (2026-12-23)

**Qué se midió.** `web/apps/site`, primera visita a `/docs/cli/dev` con el arranque de dev ya
terminado (espera de 60 s). Perfil de CPU con `node:inspector`, con Vite en el mismo proceso, y un
plugin espía que lista los módulos que Vite transforma en cada visita. Máquina de Pedro (Windows).
No se tocó código para medir.

| Visita | Tiempo |
|---|---|
| Primera página de la app | 1,1 s |
| La misma página, otra vez | 0,18 s |
| Otra página del mismo layout | 0,2 s |
| `/docs/architecture`, primera vez | 0,56 s |

**Dónde se van los 1,1 s de la primera visita.**

| Parte | Tiempo | Qué es |
|---|---|---|
| Carga del runtime en el SSR de Vite | ~500 ms | 89 módulos transformados; 82 no son `.fud`, casi todos de los `dist` de los paquetes (`ssr`, `dom`, `i18n`, `di`, `conventions`…). Solo en la primera página de la app. |
| · `ssrTransformScript` de Vite | 122 ms | Reescritura de imports y `combineSourcemaps`. |
| · `loadWithSourceMap` de fudic | 89 ms | `packages/vite/src/inputmaps.ts`: por cada `.js` lee el fichero, su `.map` y **todos** los `.ts` fuente para `sourcesContent`. |
| · `existsSync` | 71 ms | |
| · `addWatchFile` / `ensureWatchedFile` | 64 ms | El vigilante de Vite apunta los ficheros de uno en uno. |
| Compilar los 7 `.fud` | 225 ms | La página, el layout `ui/docs.fud` y 5 componentes (`ui-lang`, `ui-theme`, `ui-nav`, `ui-code`, `ui-toc`). Una página nueva del mismo layout: unos 60 ms de compilador. |
| `mainSource` (el coordinador de dev) | 69 ms | Recorre todas las rutas con `routeInParts` → `holdsCut` buscando `@await`. Una vez. |
| Recolector de basura | 103 ms | |

`/docs/architecture` tarda 560 ms la primera vez por `src/snippets/architecture.fud` (74 KB, lleno
de `@switch`): unos 116 ms son solo de parseo.

**Lo que está mal, con nombre.**

1. `@fudic/i18n` arrastra el catálogo entero de diagnósticos al render
   (`packages/diagnostics/dist/src/index.js`, 212 KB): `packages/i18n/src/icu.ts:15` y
   `catalog.ts:11` importan `FUD1023` / `FUD1024` desde el índice de `@fudic/diagnostics`.
2. `loadWithSourceMap` lee todos los fuentes `.ts` de cada módulo del runtime al cargarlo.
3. El vigilante de Vite apunta ficheros uno a uno (ya estaba en el hallazgo 173).
4. Cada visita, también la repetida, vuelve a procesar los 7 `<style>` en línea de la página por el
   `html-proxy` de Vite (`/ruta?html-proxy&direct&index=N.css`). Es lo único que se rehace siempre:
   los 20–30 ms de la visita repetida.

**Conclusiones.**

- El hallazgo 173 (`docs/web/hallazgos-fudic.md`) atribuye el coste a «el compilador por página», y
  no es así: el compilador es ~20 % de la primera página. Lo gordo es la carga del runtime en el SSR
  de Vite. El 173 hay que corregirlo con esta tabla.
- El build solo se beneficiaría de la parte del compilador; la carga del runtime en el SSR de Vite es
  cosa de dev. El build no está medido.

**Sin medir.** `/` en frío (`devStart` la prepara al arrancar) y el typecheck de dev, que va en otro
proceso.

**Cómo repetirlo.** Los scripts están en [`scripts/`](./scripts/), al lado de este documento.
Escriben sus perfiles (`.cpuprofile`) y la lista de módulos de cada visita (`.loads.txt`) donde
diga el prefijo de salida: que sea una carpeta fuera del repositorio.

- `first-page.mjs`: arranca Vite en el proceso, espera `SETTLE` ms y perfila la primera y la segunda
  visita de cada página. En Git Bash, con `MSYS_NO_PATHCONV=1`:
  `SETTLE=60000 MSYS_NO_PATHCONV=1 node first-page.mjs <ruta>/web/apps/site <salida>/fs /docs/cli/dev /docs/cli/fmt`
  (Vite en el puerto 5199, que no choca con los de los e2e ni con un `fudic preview`).
- `tree.mjs`: árbol de llamadas bajo una función: `node tree.mjs <perfil> <regex de función> [ms mínimos] [profundidad]`.
- `buckets.mjs`: tiempo propio por dueño (compilador, plugin de Vite, otros paquetes, Vite, GC…):
  `node buckets.mjs <perfil>…`.
- `analyze.mjs`: tiempo propio e inclusivo por función y por fichero: `node analyze.mjs <perfil>`.

## 2. La CPU del Worker en Cloudflare (2026-12-23)

**Qué se midió.** La web publicada en fudic.dev, plan gratuito de Workers (límite: 10 ms de CPU por
petición). La CPU de cada petición, con `wrangler tail --format json` (`cpuTime`), en una ronda por
los 524 códigos de diagnóstico en los dos idiomas (1 048 páginas servidas por el servidor) y cinco
`404`.

| Medida | CPU |
|---|---|
| Mediana | 1 ms |
| p99 | 6 ms |
| Primera petición de un isolate nuevo | **8–18 ms** |
| Sonda (un Worker que no hace nada), primera petición | 0 ms |
| Nuestro Worker, primera petición de algo que no pinta | 0–1 ms |

Todo `200` o `404`, y **ningún error 1102** (límite de CPU): Cloudflare no cortó ninguna petición.

**Lo que dice.** El arranque del Worker, que ya carga todo el código (los módulos de pintado y, desde
la SDD-92, también el código de servidor que su `load` ejecuta), no se cobra a la petición. Lo que
cuesta es la primera vez que el isolate **ejecuta** el pintado. Dentro de esos 8–18 ms no se ha
perfilado qué parte es de fudic y qué parte del motor: Cloudflare no da un perfil de CPU de una
petición en producción.

**Por qué no se adelanta al arranque.** Habría que pintar una página al arrancar, y pintar una página
que se sirve en cada petición genera su nonce. Cloudflare no deja generar valores aleatorios fuera de
una petición: rechaza el despliegue.

**Decisión.** El criterio 42 de la SDD-92 pedía menos de 10 ms también en la primera petición de un
isolate nuevo. Pedro lo dio por cumplido así (2026-12-23), porque ninguna petición se cortó nunca. Queda
anotado aquí por si el límite o el tráfico cambian: los 8–18 ms son por isolate nuevo, no por petición.
