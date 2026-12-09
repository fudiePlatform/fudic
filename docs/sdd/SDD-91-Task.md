# SDD-91 — Tareas

> **SDD:** [SDD-91 — Las páginas estáticas, con hashes en la CSP y un `304`](./SDD-91-paginas-estaticas-con-hashes.md)
> **Paquetes:** `@fudic/transport` · `@fudic/server` · `@fudic/config` · `@fudic/cli` · documentación
> **Rama:** `web-publica`, commit y push por fase.
> **Progreso:** 8 / 12 — `En curso`.

---

## Fase 1 — La página sin nonce

- [x] **1. `staticPage` en `@fudic/transport`.** Quita el marcador, calcula los hashes de cada
  script y `<style>`, cambia el script de módulo externo por el cargador (§4.2), y el `ETag`.
  `null` con un script clásico externo.
- [x] **2. `hashPolicy` y `staticPageHeadersFor`.** `'nonce-{nonce}'` → hashes por directiva; sin
  hashes, fuera `'unsafe-inline'`; `null` con cargador y sin `'strict-dynamic'`.
- [x] **3. El `304` de las páginas en `@fudic/server`.** Memo por ruta; `ETag`; `304` con las
  cabeceras y sin `103`; la página que no se puede, con nonce como antes.
- [x] **4. Los ficheros estáticos de Node.** `ETag` débil y `Last-Modified`; `304` por
  `If-None-Match` o `If-Modified-Since`.

## Fase 2 — Pruebas en navegador y tests

- [x] **5. Chrome, Edge y Firefox** con la web en `vite preview` (§4.3, criterio 10).
- [x] **6. Tests de `@fudic/transport`.** `test/static-page.test.ts` y `test/headers.test.ts`:
  criterios 1, 3–6, el hash comparado con el de `node:crypto`, los saltos `\r\n`, comentarios y
  `</script>` dentro de un script; `static-page.ts` al 100 %.
- [x] **7. Tests de `@fudic/server`.** `test/server.test.ts` y `test/files.test.ts`: criterios 1–3,
  5, 7 y 8; el paquete al 100 %.
- [x] **8. `fudic preview`.** Comprobar que el proxy de la CLI pasa `If-None-Match` y el `304`
  (criterio 9); si no, arreglarlo con su test. Pasa ambos sin cambios: probado con las tres apps de
  `web/` (`304` en `/`, `/mcp/` y `/tutorials/`).

## Fase 3 — Documentación y cierre

- [ ] **9. La plantilla de `page.headers`** (`@fudic/config`, `templates.ts`) y el `page.headers` de
  las apps de `web/`: el comentario de `{nonce}` cuenta los dos caminos.
- [ ] **10. La web.** `docs/security/csp` (el nonce, las páginas estáticas, el cargador),
  `docs/security/headers` (el `103`), `docs/vite/build`, `docs/security` y los tutoriales que digan
  que una página prerenderizada lleva nonce.
- [ ] **11. Hallazgo 107 resuelto** en `hallazgos-fudic.md`, y `hallazgos-por-paquete.md` (tabla de
  `server`, Avance y la prioridad 6).
- [ ] **12. Cierre.** Suites de `transport` y `server` con cobertura, `pnpm typecheck`, `INDEX.md`
  (fila y registro) y el SDD en `Hecho`.
