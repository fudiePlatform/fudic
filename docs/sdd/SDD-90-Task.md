# SDD-90 — Tareas

> **SDD:** [SDD-90 — HTTPS en local](./SDD-90-https-en-local.md)
> **Paquetes:** `@fudic/diagnostics` · `@fudic/server` · `@fudic/vite` · `@fudic/cli` ·
> `scripts/https-cert/` · `.github/workflows/` · documentación y tutoriales
> **Rama:** `sdd-90-https-en-local`, desde `web-publica`, en el mismo worktree; al cerrar se mergea
> en `web-publica`. Commit y push por fase.
> **Progreso:** 16 / 16 — `Hecho` (2026-12-09).

**El orden manda en dos puntos.**

- **El aviso del 95 va primero (fase 1).** Es de `@fudic/server`, no depende del certificado y
  cierra el hallazgo aunque el resto tarde.
- **El certificado antes que el proxy (fases 2 y 3 antes que la 4).** `--https` crea el
  certificado si falta: necesita `fudic cert` hecho.

**Cobertura.** `@fudic/server` y `@fudic/diagnostics` nacieron al 100 y siguen al 100. En
`@fudic/cli`, el código nuevo (`src/cert/` y lo nuevo de `src/serve/`) se declara al 100 en
`vitest.config.ts`, fichero a fichero, como `src/workspace/link.ts`. `@fudic/vite` no baja de lo
que tiene. Lo que llama a `certutil`, `security` o al disco se prueba con el comando sustituido
por una función inyectada; lo de verdad, en Docker y en el workflow (fase 6).

---

## Fase 1 — El aviso de `trustProxy` (hallazgo 95)

- [x] **1. `FUD1600`–`FUD1604`.**
  - Un fichero por código en `packages/diagnostics/src/codes/`, con su `.md` de unas cinco líneas
    y su línea en `index.ts`, y el catálogo regenerado (SDD §3.7).
  - `FUD1601` nombra `fudic cert --trust`; `FUD1602` lleva el motivo; `FUD1603` dice cómo instalar
    `libnss3-tools`; `FUD1604` con el texto en condicional de §3.8.
  - *Tests:* cada código, en `test/branches.test.ts`.
  - *Paquete:* `diagnostics`.
- [x] **2. `onWarning` y `FUD1604`.**
  - `ServerOptions.onWarning?: (diagnostic: Diagnostic) => void`, por defecto `console.warn` con
    el código y el mensaje.
  - La primera petición con `Forwarded` o `X-Forwarded-Proto` y `trustProxy` apagado la llama una
    vez por servidor creado; la respuesta no cambia (SDD §3.8).
  - *Tests:* criterio 17 (dos peticiones, una llamada; `Forwarded: proto=https` igual; con
    `trustProxy` o sin cabeceras, ninguna; la misma respuesta).
  - *Paquete:* `server`.

## Fase 2 — El certificado

- [x] **3. El codificador DER.**
  - `src/cert/der.ts`: lo justo para el `TBSCertificate` de §3.3 (`SEQUENCE`, `INTEGER`, `OID`,
    `UTCTime`, `BIT STRING`, `OCTET STRING`, `[n]` explícitos, `UTF8String`, `BOOLEAN`).
  - *Tests:* cada tipo contra bytes conocidos, longitudes de una y de varias cifras.
  - *Paquete:* `cli`.
- [x] **4. Crear y leer el certificado.**
  - `src/cert/create.ts`: clave P-256, `TBSCertificate`, firma, PEM y la comprobación con
    `X509Certificate` antes de escribir; si no cuadra, `FUD1600` y nada en disco (SDD §4.1).
  - `~/.fudic/https/localhost.crt` y `.key`, la clave solo legible por el usuario.
  - Uno caducado o a menos de 30 días se rehace.
  - *Tests:* criterios 1 y 2; la comprobación fallida no escribe; un error de disco es `FUD1600`.
  - *Paquete:* `cli`.

## Fase 3 — La confianza y `fudic cert`

- [x] **5. Windows y macOS.**
  - `src/cert/trust/windows.ts` y `macos.ts` con los comandos de la tabla de §4.2: `trust`,
    `check` y `clean`. Antes de escribirlos, se mira cómo lo hace `dotnet dev-certs` y se sigue
    lo mismo, o se apunta en el SDD por qué no.
  - Un fallo del comando es `FUD1602` con su salida.
  - *Tests:* los comandos que se ejecutan y su lectura, con el ejecutor inyectado.
  - *Paquete:* `cli`.
- [x] **6. Linux.**
  - `src/cert/trust/linux.ts`: `~/.fudic/https/trust/` para OpenSSL y el aviso de `SSL_CERT_DIR`;
    con `certutil`, `~/.pki/nssdb` y cada perfil de Firefox; sin él, `FUD1603`. Como .NET 9.
  - *Tests:* con y sin `certutil`, con cero, uno y dos perfiles de Firefox; `clean` deshace cada
    sitio.
  - *Paquete:* `cli`.
- [x] **7. Firefox en `--check`.**
  - En Windows y macOS, si Firefox está instalado y no confía, `--check` lo dice y nombra
    `security.enterprise_roots.enabled`. Fudic no escribe su configuración.
  - *Tests:* con la preferencia a `true`, a `false` y sin Firefox.
  - *Paquete:* `cli`.
- [x] **8. El comando `fudic cert`.**
  - `fudic cert`, `--trust`, `--check` (sale con 1 si falta algo), `--clean` y `--export <carpeta>`
    (SDD §3.1), con su ayuda.
  - *Tests:* criterios 3, 5 y 6, y la salida de cada opción.
  - *Paquete:* `cli`.

## Fase 4 — El proxy en HTTPS y HTTP/2

- [x] **9. `fudic preview --https`.**
  - `http2.createSecureServer({ key, cert, allowHTTP1: true })`; sin certificado lo crea, y sin
    confianza escribe `FUD1601` y arranca (SDD §3.4, §4.3).
  - Fuera las cabeceras de conexión de la respuesta; `:authority` a `host`; `X-Forwarded-Proto`,
    `-Host`, `-For` y `X-Fudic-Http2: 1` hacia la app; el `103` de la app con `writeEarlyHints`;
    la cancelación del navegador corta la petición a la app.
  - Cada preview arranca con `FUDIC_FRONT=https`; el banner escribe `https://localhost:<puerto><base>`.
  - Sin `--https`, todo como hoy.
  - *Tests:* criterios 7, 9, 10, 11 y 14 con `http2.connect` contra el proxy.
  - *Paquete:* `cli`.
- [x] **10. `fudic dev --https`.**
  - El mismo proxy; el WebSocket de la recarga por HTTP/1.1 con su `upgrade` (SDD §4.4).
  - *Tests:* criterio 13.
  - *Paquete:* `cli`.

## Fase 5 — Las apps de detrás

- [x] **11. `FUDIC_FRONT` en `@fudic/vite`.**
  - Con `FUDIC_FRONT=https`, la preview y el dev server crean el servidor con `trustProxy: true` y
    `secureCookies: true` (SDD §3.6).
  - *Tests:* con y sin la variable; criterio 18 (detrás del proxy, `FUD1604` no sale).
  - *Paquete:* `vite`.
- [x] **12. `X-Fudic-Http2` en `@fudic/server`.**
  - Con `trustProxy`, `wantsEarlyHints` acepta una navegación con `X-Fudic-Http2: 1`; sin él, no.
  - *Tests:* criterio 12.
  - *Paquete:* `server`.

## Fase 6 — Probado en los tres sistemas

- [x] **13. Docker para Linux.**
  - `scripts/https-cert/`: las dos imágenes (con y sin `libnss3-tools`) y `run.sh`;
    `pnpm test:https-cert` en el `package.json` raíz (SDD §4.2.1).
  - *Comprueba:* criterio 15.
- [x] **14. El workflow `https-cert`.**
  - `.github/workflows/https-cert.yml`, con `workflow_dispatch` y `ubuntu-latest`,
    `windows-latest` y `macos-latest`, como dice §4.2.1. Se lanza a mano y pasa en los tres.
  - En Windows, a mano en la máquina de Pedro: `fudic cert --trust` con su cuadro y Chrome sin
    aviso (criterios 4 y 8).
  - *Comprueba:* criterio 16.
  - *Hecho el 2026-12-09.* Docker pasa con y sin `libnss3-tools` (criterio 15). Pedro lo probó en
    Windows con Chrome, Firefox y Edge (criterios 4 y 8). El workflow está escrito; se lanza a mano
    cuando llegue a `main`.

## Fase 7 — Documentación y cierre

- [x] **15. La documentación, los tutoriales y los hallazgos.**
  - Una página para `fudic cert` y `--https` en las de `fudic dev` y `fudic preview`; «Las
    cabeceras» dice cómo ver HSTS en local; «Detrás de un proxy» cuenta `FUD1604`.
  - El tutorial `early-hints` con `fudic preview --https`; `security-headers` y `observatory`
    pueden medir HSTS en local. Sus soluciones, de una ejecución real (SDD §4.5).
  - *Hecho el 2026-12-09, salvo los tutoriales*, que Pedro aplaza a cuando se retomen. Observatory
    da 120, A+, en local; el máximo posible es el hallazgo 128.
  - «Resuelto el …» en el 95 y el CLI-27, sus filas en `hallazgos-por-paquete.md` y la tabla
    «Avance»; el SDD a `Hecho`, su fila y el registro de `INDEX.md`.
- [x] **16. El cierre.**
  - `pnpm typecheck`, `pnpm test`, `pnpm build` y la cobertura de `diagnostics`, `server`, `vite`
    y `cli` (criterio 19). Merge de `sdd-90-https-en-local` en `web-publica`.
  - *Hecho el 2026-12-09.* La suite entera en verde tras arreglar lo que ya estaba roto en
    `web-publica` (las parejas de `FUD0100`, `FUD0101` y `FUD0544`, y `app-card` en `typecheck` y
    `workbench`). `src/cert/**` y `@fudic/server` al 100; la CLI, 1246 tests en su umbral.
