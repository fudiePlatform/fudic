# SDD-96 — Tareas

> **SDD:** [SDD-96 — Los iconos de la guía](./SDD-96-iconos-de-la-guia.md)
> **Progreso:** 0 / 13 — no se empieza hasta que Pedro apruebe la SDD.
>
> **Orden.** Primero lo que puede tumbar el diseño: que se vea en los cuatro navegadores (fase 1).
> Después el registro, lo que lleva cada página, y lo que lo enseña.

## Fase 1 — Se ve en todos

- [ ] **1. La prueba en navegadores** (criterio 9): una propiedad personalizada con el SVG, leída como
  máscara dentro de un shadow root, en Chrome, Edge, Firefox y WebKit. Corre en GitHub. Si alguno
  falla, se para y se vuelve a la SDD.

## Fase 2 — El registro

- [ ] **2. Los iconos de la cadena** en `@fudic/resolve`: los de la guía base, los extraídos y los
  propios, con su origen (criterio 5).
- [ ] **3. Leer un SVG**: `viewBox`, nombre y `FUD1641`; el texto que se escribe, sin comentarios ni
  metadatos.
- [ ] **4. Los diagnósticos** `FUD1640`, `FUD1641` y `FUD1642`, con su `.md`.

## Fase 3 — Los de cada página

- [ ] **5. El tipo `Icon`**: generado con los nombres del proyecto, y al día al cambiar la carpeta
  (criterio 8).
- [ ] **6. Los usados** (§4.1): desde el CSS y desde las props, por todo el grafo (criterios 2 y 3).
- [ ] **7. El CSS de la página** (§4.2), en línea y en hoja (criterios 1 y 4).
- [ ] **8. `fudic dev`**: lo mismo que el build, y recarga al cambiar un icono.
- [ ] **9. La CSP**: `img-src data:` en `.fudic/csp-needs.json` (criterio 10).

## Fase 4 — Saber cuáles hay

- [ ] **10. La CLI**: `icons/<nombre>` en `guide list` y `guide eject` (criterio 6).
- [ ] **11. `/_guide`**: la sección «Icons» (criterio 7).
- [ ] **12. El editor**: completado en `Icon` y en `var(--guide-icon-`.

## Fase 5 — Cierre

- [ ] **13.** `close.svg` en `@fudic/guide`, su README, la página de iconos de la documentación, las
  notas de cambios y la guía del MCP.
