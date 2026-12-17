# La web en inglés — Task

Spec: [traduccion.md](traduccion.md). Progreso: 14 / 20

## Fase 1 — El i18n en la web, y los fallos reproducidos con `main`

- [x] 1.1 `@fudic/i18n`, `locales: ["en", "es"]` y `site` en las tres apps; script `translate`.
- [x] 1.2 `fudic translate` en `site` y una página traducida a mano (Idiomas y URLs).
- [x] 1.3 Build y `dev` con el código de `main`: anotar lo que sale mal, con su salida real.
- [x] 1.4 Cada fallo reproducido, apuntado en los hallazgos: del 155 al 162.

## Fase 2 — Los arreglos del framework

- [x] 2.1 Entidades en el mensaje (155), con su test.
- [x] 2.2 Espacios dentro de `<pre>` (156), con su test.
- [x] 2.3 El idioma tras el `base` de la app destino (157), con sus tests.
- [x] 2.4 El idioma del código, distinto del primero de `locales`: `sourceLocale` (158), con sus
  tests.
- [x] 2.5 El `@code` añadido, tras los `<link>` de cabecera; en un layout, dentro del `<head>` y
  sin `FUD0700` (159), con su test.
- [x] 2.6 Lo que llama un `@snippet`, en la página que lo usa (160), con su test.
- [x] 2.7 La página de 1.2, otra vez: sale bien en `/en/` y en `/es/` (`pnpm build`).

Lo que el usuario ya resuelve con lo que hay no es hallazgo: `og:title` con `content=@t("…")`,
el `lang` de un layout de librería quitándolo, y `@fudic/i18n` como dependencia de la librería
cuyos `.fud` se traducen.

## Fase 3 — El layout

- [x] 3.1 Selector de idioma en la cabecera (`ui-lang`): sin JavaScript lleva a la portada de cada
  idioma; con él, a la misma página, que cada página nombra en sus `<link rel="alternate">`.
- [x] 3.2 La forma del `<head>` de una página, probada en «Idiomas y URLs»: sin `canonical` ni
  `og:url` propios (los escribe Fudic con el idioma), y `og:title` y `og:description` con `t()` en
  el `@code`. Salió el hallazgo 161.
- [x] 3.3 `translate="no"` en los bloques de código sin texto para una persona, probado en la
  misma página.

## Fase 4 — La traducción

En cada página: el `<head>` de 3.2, el `translate="no"` de 3.3 y sus catálogos `en`.

- [ ] 4.1 `site`.
- [ ] 4.2 `mcp`.
- [ ] 4.3 `tutorials` y `@web/ui`.

## Fase 5 — Pruebas de la web

- [ ] 5.1 `test`, `spec` y e2e de la web al día con las URL con idioma.

## Cierre

- [ ] Workflow `close` en verde; cobertura sin bajar de su suelo.
- [ ] Hallazgos marcados como resueltos; README de la web (§4, §7 y registro) al día.
