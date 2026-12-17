# La web en inglés — Task

Spec: [traduccion.md](traduccion.md). Progreso: 14 / 21

## Traspaso (2026-12-18) — léelo antes de tocar nada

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

**Decisión para seguir (tomada; no se vuelve a discutir).**
- **Open Graph.** Se quitan `og:title` y `og:description` de las páginas. Repiten `<title>` y
  `description`, que se traducen solos, y quien comparte un enlace usa esos dos cuando faltan las
  `og:`. También se quitan `canonical` y `og:url`, porque los escribe Fudic con el idioma. Queda
  `og:type` y `og:site_name`.
- **Títulos del paginador.** `@render pager(prevTitle: "Los catálogos", …)` pasa un texto literal
  que el snippet pinta tal cual. El compilador ya extrae solo un literal pintado
  (`@(ok ? "sí" : "no")`, `messages.ts`, «literals in result position»). Hay que hacer que extraiga
  también un literal pasado a un parámetro de `@render` que el snippet pinta como texto. Así las
  páginas no cambian. Es la tarea 4.0. Hasta que esté, ni una página.
- **`urls.fud` tiene que volver a la forma sencilla.** Hoy lleva el `@code` con `t()`, `cardTitle`,
  `cardDescription` y `@t(…)` en el paginador. Se quita todo eso: sin `og:title` ni
  `og:description`, y con el paginador escrito como estaba (`prevTitle: "Los catálogos"`).
- **El arreglo del hallazgo 162 se queda.** Admite `t()` en un argumento de `@render`. Es correcto
  aunque la web ya no lo use: un argumento es la prop de un snippet. No se revierte.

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

## Fase 4 — La traducción

- [ ] 4.0 El compilador extrae el literal que se pasa a un parámetro de `@render` que el snippet
  pinta como texto. Test en `packages/compiler/test/i18n/`. Hallazgo nuevo en los dos ficheros.
  Comprobación: con `urls.fud` en su forma sencilla, `pnpm translate` en `web/apps/site` saca «Los
  catálogos» y «Servicios» como mensajes, y el build los pinta en inglés en `/en/`.
- [ ] 4.1 Las páginas de las tres apps y de `@web/ui`. En cada una: quitar `canonical`, `og:url`,
  `og:title` y `og:description`, y poner `translate="no"` en los `<pre>` sin texto para una
  persona. Nada más. Son ediciones pequeñas en 256 ficheros: se pueden repartir entre agentes, con
  esa única instrucción.
- [ ] 4.2 `pnpm translate` en `web/apps/site`, `web/apps/mcp` y `web/apps/tutorials`. Después,
  rellenar los catálogos `en`. Las instrucciones y el glosario para los agentes están en
  [traduccion-catalogos.md](traduccion-catalogos.md); a cada agente se le da su lote de ficheros.
  El modelo de un catálogo terminado es `web/apps/site/src/locales/en/routes/docs/i18n/urls.json`.
  Lo de `@web/ui` se traduce en cada app (`src/locales/en/libs/ui/…`).
- [ ] 4.3 `pnpm build` de las tres apps. Comprobar que `/es/<página>` pinta lo mismo que la web de
  hoy, y que `/en/<página>` sale en inglés.

## Fase 5 — Pruebas de la web

- [ ] 5.1 `fudic add i18n` cambió los `visit('/x')` de los tests de las páginas a `/en/x`, que
  esperan texto en español. Hay que dejarlos al día: o visitan `/es/x`, o esperan el inglés.
  También `spec` y los e2e de `web/tests`.

## Cierre

- [ ] Workflow `close` en verde (`gh workflow run close --ref worktree-web-traducir-ingles`, tras
  empujar la rama cuando Pedro lo pida); cobertura sin bajar de su suelo.
- [ ] Hallazgos al día; README de la web (§4, §7 y registro) y estado de la spec.
