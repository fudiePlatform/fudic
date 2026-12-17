# La web en inglés — Task

Spec: [traduccion.md](traduccion.md). Progreso: 4 / 21

## Fase 1 — El i18n en la web, y los fallos reproducidos con `main`

- [x] 1.1 `@fudic/i18n`, `locales: ["en", "es"]` y `site` en las tres apps; script `translate`.
- [x] 1.2 `fudic translate` en `site` y una página traducida a mano (Idiomas y URLs).
- [x] 1.3 Build y `dev` con el código de `main`: anotar lo que sale mal, con su salida real.
- [x] 1.4 Cada fallo reproducido, apuntado en los hallazgos: del 155 al 162.

## Fase 2 — Los arreglos del framework

- [ ] 2.1 Entidades en el mensaje (155), con su test.
- [ ] 2.2 Espacios dentro de `<pre>` (156), con su test.
- [ ] 2.3 El idioma tras el `base` de la app destino (157), con sus tests.
- [ ] 2.4 El idioma del código, distinto del primero de `locales` (158), con sus tests.
- [ ] 2.5 El `@code` añadido, tras los `<link>` de cabecera (159), con su test.
- [ ] 2.6 Lo que llama un `@snippet`, en la página que lo usa (160), con su test.
- [ ] 2.7 `og:title` y `og:description` traducibles (161), con su test.
- [ ] 2.8 `fudic add i18n` y el `lang` de un layout de librería (162), con su test.
- [ ] 2.9 La página de 1.2, otra vez: sale bien en `/en/` y en `/es/`.

## Fase 3 — El layout

- [ ] 3.1 Selector de idioma en la cabecera, a la misma página en el otro idioma.
- [ ] 3.2 Sin `canonical` ni `og:url` duplicados: el `<head>` de cada página con los de Fudic.
- [ ] 3.3 `translate="no"` en los bloques de código sin texto para una persona.

## Fase 4 — La traducción

- [ ] 4.1 Catálogos `en` de `site`.
- [ ] 4.2 Catálogos `en` de `mcp`.
- [ ] 4.3 Catálogos `en` de `tutorials` y de `@web/ui`.

## Fase 5 — Pruebas de la web

- [ ] 5.1 `test`, `spec` y e2e de la web al día con las URL con idioma.

## Cierre

- [ ] Workflow `close` en verde; cobertura sin bajar de su suelo.
- [ ] Hallazgos marcados como resueltos; README de la web (§4, §7 y registro) al día.
