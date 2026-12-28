# SDD-96 — Tareas

> **SDD:** [SDD-96 — Los iconos de la guía](./SDD-96-iconos-de-la-guia.md)
> **Progreso:** 18 / 19; falta `close` en verde en GitHub.
>
> **Orden.** Primero lo que puede tumbar el diseño: que se vea en los cuatro navegadores (fase 1).
> Después el registro, lo que lleva cada página, y lo que lo enseña.

## Fase 1 — Se ve en todos

- [x] **1. La prueba en navegadores** (criterio 9): una propiedad personalizada con el SVG, leída como
  máscara dentro de un shadow root, en Chrome, Edge, Firefox y WebKit. Corre en GitHub. Si alguno
  falla, se para y se vuelve a la SDD.

## Fase 2 — El registro

- [x] **2. Los iconos de la cadena** en `@fudic/resolve`: los de la guía base, los extraídos y los
  propios, con su origen (criterio 5).
- [x] **3. Leer un SVG**: `viewBox`, nombre y `FUD1641`; el texto que se escribe, sin comentarios ni
  metadatos.
- [x] **4. Los diagnósticos** `FUD1640`, `FUD1641` y `FUD1642`, con su `.md`.

## Fase 3 — Los de cada página

- [x] **5. El tipo `Icon`**: generado con los nombres del proyecto, y al día al cambiar la carpeta
  (criterio 8).
- [x] **6. Los usados** (§4.1): desde el CSS y desde las props, por todo el grafo (criterios 2 y 3).
- [x] **7. El CSS de la página** (§4.2), en línea y en hoja (criterios 1 y 4).
- [x] **8. `fudic dev`**: lo mismo que el build, y recarga al cambiar un icono.
- [x] **9. La CSP**: `img-src data:` en `.fudic/csp-needs.json` (criterio 10).

## Fase 4 — Saber cuáles hay

- [x] **10. La CLI**: `icons/<nombre>` en `guide list` y `guide eject` (criterio 6).
- [x] **11. `/_guide`**: la sección «Icons» (criterio 7).
- [x] **12. El editor**: completado en `Icon` y en `var(--guide-icon-`.

## Fase 5 — Cierre

- [x] **13.** `close.svg` en `@fudic/guide`, su README, la página de iconos de la documentación, las
  notas de cambios y la guía del MCP.

## Fase 6 — El sprite que se descarga (§3.4)

- [x] **14. La prueba en navegadores** (criterio 14): `<use>` de un fichero dentro de un shadow root, con
  el color del texto, y una sola descarga con la precarga puesta, en los cuatro motores.
- [x] **15. El marcador** `fudic:icons` en `<link rel="preload">`, en la página o en su layout, `FUD1643` y `FUD1644`.
- [x] **16. El build**: el sprite de cada página, con su hash (criterio 13), y su CSP.
- [x] **17. `fudic dev`**: lo mismo que el build, y recarga al cambiar un icono.
- [x] **18. El editor y la documentación**: el marcador en la guía del MCP, la web y las notas de
  cambios.
- [ ] **19.** `close` en verde en GitHub.
