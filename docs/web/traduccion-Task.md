# La web en inglés — Task

Spec: [traduccion.md](traduccion.md). Progreso: 31 / 31 — cerrada el 2026-12-19, mergeada a `main`.

## Relevo (2026-12-19) — léelo primero

**Dónde está.** Fase 7 (el primer idioma en la raíz), 7.1–7.6 hechas; solo falta el `close`, cuando Pedro lo pida. Todo empujado en
`worktree-web-traducir-ingles`. Pedro: **empujar tras cada commit**, sin preguntar; nunca `main`.

**Lo hecho en la sesión del 2026-12-19:** hallazgos 170 y 171 resueltos con tests (framework:
`server/src/locale.ts` es la regla, `rootLocale`; `prefixFirstLocale` en config, i18n `$href`,
compiler, vite, testing, cli); SDD-58 enmendada; docs, guía del MCP y README; skills corregidas
(ya no dicen `web-publica`). Los tres tutoriales de i18n reescritos con ejecución real y sus
soluciones en `tutorials/` al día. Salieron y se arreglaron: `fudic g page` escribía su test con
`/en/about`, y `visit('/')` / `add i18n` con `prefixFirstLocale` usaban `/es/` con barra.

**Lo que falta, en orden:**
1. 7.4, cierre: `web/apps/tutorials` tiene **22 mensajes `en` por revisar** (los de
   `two-languages`, `localized-urls` y `plurals-and-formats`, y quizá `index`). Traducirlos con el
   método de [traduccion-catalogos.md](traduccion-catalogos.md): poner la `translation` nueva y
   quitar el campo `review`, solo con Edit. `pnpm translate` en `web/apps/tutorials` hasta
   `0 to review · 0 untranslated`. Marcar 7.4, commit, push.
2. 7.5: los tests de las páginas de las tres apps visitan `/en/x`, que ya no existe (el inglés,
   primer idioma de las apps, está en `/x`; el español en `/es/x`). Ponerlos al día, y los e2e de
   `web/tests`. Builds, anclas (`node .claude/skills/capitulo-web/scripts/anchors.cjs web` →
   `broken: 0`). Publicar con `gh workflow run deploy-web.yml --ref worktree-web-traducir-ingles` y
   comprobar con curl en `fudic.pedrohurt.workers.dev`: `/` y `/es` dan `200`, sin `307`.
3. 7.6 ya está hecha en lo que toca (las skills no citan la regla vieja); marcarla.
4. El cierre (`close`), solo cuando Pedro lo pida.

Cobertura: solo al cierre, en el `close`; en local, como mucho la de un paquete ligero.

## Relevo (2026-12-18, tarde) — histórico

**Dónde está.** Rama `worktree-web-traducir-ingles`, todo commiteado y empujado (último:
`docs(web-i18n): the i18n chapters…`). Sin `close` lanzado: se lanza solo al cierre. Fases 1–4
hechas (hallazgos 155–166 resueltos, con tests, docs y tutoriales). La extensión instalada en VS
Code es la de esta rama (`pnpm --filter fudic-vscode install:vsix` la reinstala).

**Lo que ya funciona (decisión de abajo, ya implementada).** `i18nMeta` en `fudic.json` (las tres
apps la tienen: `og:title`, `og:description` y `og:url`); `t` sin import en un `.fud`; `@t("…")`
en cualquier sitio de la vista y en el autocompletado; `t("…")` en el `@code`. Ejemplo hecho:
`web/apps/site/src/routes/docs/i18n/urls.fud` (sus `og:` en texto, sin `canonical`, el paginador
con `@t`). La sección «Decisión del 2026-12-18» de abajo manda sobre el traspaso anterior.

**Fases 5 y 6 hechas (2026-12-18).** La web traducida está publicada en
`fudic.pedrohurt.workers.dev` (fudic.dev aún no está en Cloudflare). Siguiente: el cierre, con el
workflow `close`, cuando Pedro lo pida. El método de la traducción (por página y con contexto, no
mensaje a mensaje) está en [traduccion-catalogos.md](traduccion-catalogos.md).

**La tarea 5.1** (hecha). Reglas de Pedro para esta fase:
- **Una cosa cada vez.** Primero las páginas (5.1). Al acabarla, build y anclas en verde, commit y
  push, y **se para y se le dice a Pedro**. No se pasa a los catálogos (5.2) sin su orden.
- **Agentes solo con su autorización, y nunca con Opus 5.5**: `model: "sonnet"` (o `haiku`). Pedro
  aún no ha autorizado lanzarlos: pregúntale antes.
- 5.1 en cada `.fud` de `web/apps/{site,mcp,tutorials}/src/routes` y `web/libs/ui/src` (256): quitar
  `<link rel="canonical" …>` del `<head>`; en `@render pager(…)` pasar `prevTitle: "X"` y
  `nextTitle: "Y"` a `prevTitle: @t("X")`, `nextTitle: @t("Y")`; `translate="no"` en los `<pre>`
  sin texto para una persona (código, salidas de terminal). Nada más: los `og:` se quedan.
  Comprobación: `pnpm --filter @web/site build` (y `@web/mcp`, `@web/tutorials`),
  `node .claude/skills/capitulo-web/scripts/anchors.cjs web` → `broken: 0`.

**Tras la 5.1 (con orden de Pedro):** 5.2 `pnpm translate` en las tres apps y los catálogos `en`
([traduccion-catalogos.md](traduccion-catalogos.md)); 5.3 build y comprobar `/en/` y `/es/`;
fase 6, los tests de la web; cierre con `close`.

## Traspaso (2026-12-18) — histórico

**Dónde se trabaja.** Worktree `.claude/worktrees/web-traducir-ingles`, rama
`worktree-web-traducir-ingles`. Cuatro commits sobre `main`, nada empujado. Ya tiene `pnpm install`
y los paquetes construidos. El código de la web sigue en español: el inglés sale de los catálogos
`src/locales/en/**.json` que escribe `fudic translate`.

**Qué funciona ya, comprobado con `pnpm --filter @web/site build`.** «Idiomas y URLs»
(`web/apps/site/src/routes/docs/i18n/urls.fud`) sale entera en `/en/docs/i18n/urls` y en
`/es/docs/i18n/urls`:
- `lang` correcto y un solo `canonical` con el idioma.
- Las entidades se leen bien y los bloques de código conservan sus saltos de línea.
- Los enlaces a otras apps llevan el idioma (`/mcp/en/`, `/tutorials/en/`), y el paginador también.
- El selector de idioma `ui-lang` está en la cabecera.

**Lo que está sin commitear.** Solo `web/apps/site/src/locales/` (las de `en` y `es`, escritas por
`pnpm translate` en `web/apps/site`), con `urls.json` de `en` traducido a mano. Las páginas están
como en el último commit: el intento de la fase 4 con agentes se deshizo entero (ver abajo).

**Dos errores míos que Pedro pilló. No repetirlos.**
1. Metí en el compilador una lista de `meta` (`og:title`, `twitter:*`…) para que se tradujeran
   solas. Era una opinión mía impuesta a todos los usuarios del framework, y se quitó. Regla:
   si el usuario ya puede hacerlo con lo que hay, no se toca el framework.
2. Lancé nueve agentes a poner en las 256 páginas un `import { t }`, dos `const` para Open Graph y
   `@t()` en cada paginador. Es código repetido 256 veces para tapar dos cosas que se resuelven de
   otra forma. Se paró y se deshizo. Regla: si un cambio se repite en cientos de páginas, el
   planteamiento está mal; se para y se busca dónde se resuelve una vez.

**Decisión del 2026-12-18 (consensuada con Pedro; sustituye a la del traspaso).** La de antes
partía de un dato falso: `og:description` no repite `description` en 199 de las 256 páginas. Y el
criterio es otro: Fudic es un framework, y lo que se hace es un i18n potente para cualquier
usuario, no un apaño para la web. Lo que haya que cambiar en las páginas, se cambia.

- **Las `meta` que se traducen las dice el proyecto (hallazgo 163).** Fudic sigue el estándar HTML,
  que solo traduce el `content` de `description` y `keywords`. Open Graph y Twitter no son HTML, y
  las plataformas inventan más, así que el compilador no lleva una lista cerrada: el proyecto
  añade las suyas en `fudic.json`, una vez. Se compara con el `name` o el `property` de la `meta`.
  Prioridad: un `@t("…")` en el `content` manda siempre; luego `translate="no"`, que deja la `meta`
  sin traducir aunque esté en la lista; luego la lista; luego el estándar. `fudic add i18n` la
  escribe con las de Open Graph y Twitter, como plantilla que el usuario cambia. Va en el schema
  de `fudic.json`, para que la extensión la complete y la valide.
- **Las `meta` cuya URL lleva el idioma (hallazgo 164).** Fudic escribe el `canonical` con el
  idioma, pero no el `og:url`. La misma configuración tiene una segunda lista, la de las `meta`
  cuyo valor es una URL, que recibe el idioma como un `href`: una ruta que empieza por `/`, o una
  URL absoluta del `site` de la app. Por defecto, vacía; `fudic add i18n` pone `og:url`.
- **`t` sin importar (hallazgo 165).** Se declara en `fudic-globals.d.ts`, como `props<T>()` y los
  hooks: el editor la ofrece en el autocompletado, con su ayuda, en `tsc` y en CI. El compilador
  trata como la `t` de `@fudic/i18n` una `t` que el `.fud` no declara ni importa; si declara o
  importa la suya, gana la suya, y el import explícito de hoy sigue valiendo. Toda app tiene un
  idioma (SDD-71, que ya retiró el `FUD1021` de «app sin `locales`»), así que `t` vale en
  cualquiera: en una de un idioma, su texto es el texto. Por eso no hay error «sin idiomas»: se
  decidió así al ver que el compilador ya reescribe cada `t()` en toda app. Solo en un `.fud`: un
  `.ts` la sigue importando, igual que pasa con `props`.
- **Snippets: no se extrae el literal de un argumento de `@render` (la antigua 4.0 se descarta).**
  Un literal pasado a un snippet puede ser un valor que el snippet compara en un `@if`, y
  traducirlo lo rompería. El texto se marca con `@t("…")` en el argumento, que vale desde el 162.
- **Las páginas.** Se quedan con sus `og:`. Pierden el `canonical` propio, que ya escribe Fudic
  con el idioma. El paginador pasa sus títulos con `@t("…")`. `urls.fud` vuelve a no tener
  `@code` ni constantes para Open Graph.
- **GitHub.** Ni un `close` hasta el cierre.
- **Agentes.** Las 256 páginas se pueden repartir entre agentes, pero no se lanzan sin la
  autorización de Pedro.

## Reglas de Pedro que aplican aquí

- Lo técnico lo decide la sesión, sin preguntarle. Al hablarle: llano, máximo 10 líneas.
- Fallo que sale: primero se reproduce, luego se arregla con su test y se apunta en
  `hallazgos-fudic.md` y `hallazgos-por-paquete.md`, ya resuelto.
- Nada de remiendos: ni expresiones regulares sobre texto, ni nombres de paquete escritos a mano,
  ni imports «por si acaso».
- Editar solo con Edit/Write; nada de `sed`/`python`/`node` para editar.
- Commits en inglés, sin trailers. No se empuja sin que Pedro lo pida.

## Fase 1 — El i18n en la web, y los fallos reproducidos con `main`

- [x] 1.1 `@fudic/i18n`, `locales: ["en", "es"]` y `site` en las tres apps; script `translate`.
- [x] 1.2 `fudic translate` en `site` y una página traducida a mano (Idiomas y URLs).
- [x] 1.3 Build y `dev` con el código de `main`: anotar lo que sale mal, con su salida real.
- [x] 1.4 Cada fallo reproducido, apuntado en los hallazgos.

## Fase 2 — Los arreglos del framework (hallazgos 155–162, todos resueltos y con test)

- [x] 2.1 155: entidades en el mensaje.
- [x] 2.2 156: espacios dentro de `<pre>`.
- [x] 2.3 157: el idioma tras el `base` de la app destino. Las bases se sacan de las apps del mismo
  `deploy.group`, leídas con `@fudic/config` (`workspace.ts`, que antes era de la CLI).
- [x] 2.4 158: `sourceLocale` en `fudic.json`. Las tres apps tienen
  `"locales": ["en", "es"], "sourceLocale": "es"`.
- [x] 2.5 159: el `@code` que añade la traducción, tras los `<link>`; en un layout, dentro del
  `<head>`, y su import de `@fudic/i18n` sin `FUD0700`.
- [x] 2.6 160: las piezas que llama un `@snippet` las trae la expansión al `@code` de la página.
- [x] 2.7 161: lo que lee el `<head>` de una ruta entra en el corte del servidor.
- [x] 2.8 162: `t()` en un argumento de `@render`.

Lo que el usuario ya resuelve con lo que hay no es hallazgo: el `lang` de un layout de librería
(se quitó de `@web/ui`) y `@fudic/i18n` como dependencia de la librería cuyos `.fud` se traducen
(añadido a `@web/ui`).

## Fase 3 — El layout

- [x] 3.1 Selector de idioma `ui-lang` en la cabecera (`web/libs/ui/src/snippets/site.fud`). Sin
  JavaScript lleva a la portada de cada idioma; con él, a la misma página, tomada de los
  `<link rel="alternate" hreflang>` que Fudic escribe. Tiene su test.
- [x] 3.2 `translate="no"` en los `<pre>` sin texto para una persona, probado en `urls.fud`.

## Fase 4 — El i18n del framework (hallazgos 163–165)

- [x] 4.1 163: las `meta` que traduce el proyecto. `@fudic/config` lee la lista (y `FUD0725` si no
  es una lista de textos), el schema de `fudic.json` la describe, el compilador la usa al extraer
  y al compilar, y `fudic translate` y el editor ven los mismos mensajes. `fudic add i18n` la
  escribe.
- [x] 4.2 164: las `meta` con URL. La segunda lista, el mismo camino; `$href` pone el idioma en una
  URL absoluta del `site`, en el build y en el navegador.
- [x] 4.3 165: `t` en `fudic-globals.d.ts` y sin import en un `.fud`, con su autocompletado probado
  en el servidor de lenguaje. Un fichero que declara una `t` propia en cualquier sitio se queda
  con la suya. `t` usada como valor, sin llamarla, es `FUD1020` («not-called»). `keywords` no
  entra en la lista del estándar: el SDD-58 lo dejó fuera y un test lo fija.
- [x] 4.3 bis 166: en la vista, `@t("…")` en cualquier sitio (contenido, atributos, props,
  argumentos de `@render`), ofrecida tras `@` como `@data`; en el `@code`, `t("…")`. Se
  actualizarán los tutoriales con esa regla.
- Tests que fijan el comportamiento de antes y se reescriben con el ok de Pedro:
  `compiler/test/i18n/extract.test.ts` («with only format imported, no call is looked at»: ahora
  `t(x)` sin import es `FUD1020`), `config/test/schema.test.ts` (una clave más) y dos de
  `cli/test/workspace/add-and-pieces.test.ts` (`add i18n` escribe `i18nMeta`), y
  `compiler/test/semantic/view-portable.test.ts` (`<p>@(t("x"))</p>` ya no es `FUD1140`).
- [x] 4.4 Ejemplo para Pedro: `urls.fud` en su forma sencilla, con sus `og:` y `@t()` en el
  paginador, en `/en/` y `/es/`. Con su ok, los tests de cada uno y los hallazgos marcados.
- [x] 4.5 Documentación: «Idiomas y URLs», «El código», la referencia de `@fudic/i18n` y los campos
  de `fudic.json` en la web; la guía del MCP (`pages.md`, `view.md`, `components.md` y sus `es/`);
  el README de `@fudic/i18n`; los tutoriales `two-languages`, `localized-urls` y
  `plurals-and-formats` con su solución en `tutorials/`.

## Fase 5 — La traducción

- [x] 5.1 Las páginas de las tres apps y de `@web/ui`. En cada una: quitar el `canonical` propio,
  poner `@t("…")` en los títulos del paginador y `translate="no"` en los `<pre>` sin texto para
  una persona. Nada más. Hecho con cuatro agentes sonnet (autorizados por Pedro): los 1.600 `<pre>`
  son código o salida de terminal, y todos llevan `translate="no"`. Salió el hallazgo 167
  (`@t("…(…)…")` en un `@render` era `FUD0895`), resuelto con su test. Las tres builds y las
  anclas (`broken: 0`) en verde.
- [x] 5.2 Hecho el 2026-12-18 con el método por página de
  [traduccion-catalogos.md](traduccion-catalogos.md): nueve agentes sonnet por capítulos, con los
  nombres del menú fijados antes; dos repasos de enlaces (cada enlace con el título de su destino) y
  los títulos de los tutoriales en gerundio. Salieron textos que no pasaban por los catálogos y se
  pusieron con `@t`: la lista lateral y las categorías de tutoriales, sus niveles y «N tutoriales»
  (un plural); y el aviso de enlace externo del CSS, con `:lang(es)`. Las tres apps: 10.935
  mensajes, 0 sin traducir, 0 inválidos; los SVG, sin español.
  Lo de antes: `pnpm translate` en `web/apps/site`, `web/apps/mcp` y `web/apps/tutorials`. Después,
  rellenar los catálogos `en`. Las instrucciones y el glosario para los agentes están en
  [traduccion-catalogos.md](traduccion-catalogos.md); a cada agente se le da su lote de ficheros
  (también con la autorización de Pedro). El modelo de un catálogo terminado es
  `web/apps/site/src/locales/en/routes/docs/i18n/urls.json`. Lo de `@web/ui` se traduce en cada
  app (`src/locales/en/libs/ui/…`).
- [x] 5.3 Pedro la leyó publicada en `fudic.pedrohurt.workers.dev` (2026-12-18) y la da por buena.
  Publicarla sacó el hallazgo 168 (`_headers` de Cloudflare), resuelto. Era: `pnpm build` de las tres apps. Comprobar que `/es/<página>` pinta lo mismo que la web de
  hoy, y que `/en/<página>` sale en inglés, `og:` incluidas.

## Fase 6 — Pruebas de la web

- [x] 6.1 Hecho el 2026-12-18. Los tests que miran texto visitan `/es/x` y esperan los enlaces con
  su prefijo (`/tutorials/es/x`); los de snippets, que se pintan en el primer idioma, esperan el
  inglés; `write.test.ts` lee `<pre translate="no">`; el e2e espera a que una página sin prefijo
  llegue a la de su idioma. Salió el hallazgo 169 (en un test, el idioma iba delante de la base),
  resuelto. site 169, mcp 30 y tutorials 169 tests en verde, e2e 9/9 en Chrome, Edge y Firefox.
  Era: `fudic add i18n` cambió los `visit('/x')` de los tests de las páginas a `/en/x`, que
  esperan texto en español. Hay que dejarlos al día: o visitan `/es/x`, o esperan el inglés.
  También `spec` y los e2e de `web/tests`.

## Fase 7 — El primer idioma sin prefijo (decidido con Pedro el 2026-12-19)

Publicada, `GET /` daba `200` con una página en blanco (`meta refresh` a `/en/`) y luego `/en/`
daba `307` a `/en` (Cloudflare quita la barra). El usuario ve el salto. Decisión: el primer idioma
de `locales` va en la raíz (`/docs/x`) y los demás con prefijo (`/es/docs/x`); `/en/x` no existe.
`"prefixFirstLocale": true` en `fudic.json` vuelve a lo de antes (todos con prefijo y la
redirección en `/`); por defecto, `false`, y ni las apps ni `fudic add i18n` la escriben. La raíz
la decide el primer idioma de `locales`, no `sourceLocale`. Sin redirigir por `Accept-Language`
en las URLs del primer idioma. **Las traducciones, al día:** toda página o tutorial que se toque
se cierra con `pnpm translate` en su app y su catálogo `en` traducido con el método de
[traduccion-catalogos.md](traduccion-catalogos.md): 0 sin traducir, 0 inválidos. Por pasos, parando con Pedro tras cada uno; sin agentes salvo que
él los autorice.

- [x] 7.1 Framework (skill `arreglar-hallazgos`): hallazgos 170 (primer idioma sin prefijo,
  `prefixFirstLocale`) y 171 (la portada de un idioma sin barra final). Pedro lo vio en
  `fudic preview` (Worker local) y lo dio por bueno; tests reescritos y nuevos en `server`,
  `config`, `diagnostics`, `i18n`, `compiler`, `vite`, `testing` y `cli`, en verde. Cobertura de
  los ligeros (server, config, i18n, diagnostics) al 100; la del resto, en el `close`.
- [x] 7.2 Enmienda de la SDD-58 (§3.1, §3.4, §4.5, §4.7, §4.8, §7; criterios 25, 26, 28, 29 y 38;
  39 y 40 nuevos) y su registro en el INDEX. Ninguna otra spec citaba la regla de antes.
- [x] 7.3 Documentación (skill `capitulo-web`): «Idiomas y URLs» (sección nueva «Un prefijo
  también para el primero»), los campos de `fudic.json`, la referencia de `@fudic/i18n` y la de
  testing, `fudic add` (con la salida real de `--dry-run`), la guía del MCP (`pages.md`,
  `config.md` y sus `es/`; a `config.md` le faltaba `sourceLocale` y su test fallaba) y el README
  de `@fudic/i18n`. Catálogos `en` de `site` traducidos: 0 sin traducir. Salió que `visit('/')` con
  `prefixFirstLocale` mandaba a `/es/`: arreglado con su test (hallazgo 171).
- [x] 7.4 Tutoriales (skill `tutorial-web`): `two-languages`, `localized-urls` y
  `plurals-and-formats`, con ejecución real, solución en `tutorials/` y test. Sus 22 mensajes
  `en` traducidos: `0 to review · 0 untranslated`.
- [x] 7.5 La web: builds, tests de páginas (el inglés vuelve a `/x`), e2e, anclas; publicada,
  `curl` a `/` y `/es` da `200`, sin `307`. Tests de site (169), mcp (30) y tutorials (169) en
  verde; e2e 9/9 en Chrome, Edge y Firefox (ya no espera páginas de redirección); anclas
  `broken: 0`. Publicada: `/`, `/es`, `/mcp/`, `/mcp/es`, `/tutorials/` y `/tutorials/es` dan
  `200`; `/en` da `404`.
- [x] 7.6 Las skills `capitulo-web` y `tutorial-web` al día con la regla.

## Cierre

- [x] Workflow `close` en verde sobre `main` (run 50520050591, 2026-12-19). El primero falló por
  cambios de la 7.1 y del hallazgo 166 que no habían pasado por `close` (corpus del typecheck,
  `vista-errores`, snapshot de `fudic new`, `t` en el editor, e2e de páginas estáticas), y el
  segundo por una rama muerta en `language-server` (la lista de nombres ya nunca está vacía,
  porque `t` está en todo ámbito). Cobertura en su suelo.
- [x] Hallazgos al día; la web publicada de nuevo desde `main`: `/`, `/es`, `/mcp/`, `/mcp/es`,
  `/tutorials/` y `/tutorials/es` dan `200`.
