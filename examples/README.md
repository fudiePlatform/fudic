# examples

Aplicaciones ejecutables que demuestran fudic de punta a punta. Cada ejemplo es un
paquete privado del workspace que consume los `@fudic/*` publicados (su `dist`), igual
que haría un proyecto de usuario tras `npm install` — no importa código fuente de los
paquetes ni usa alias.

| Ejemplo | Qué demuestra |
|---|---|
| [`basic`](./basic) | El banco de pruebas general: routing por ficheros, prerender y render en el Service Worker, componentes con CSS con scope, hidratación, formularios, funciones de servidor, DI, sesión y tests e2e en un navegador de verdad (`pnpm test:e2e`). |
| [`i18n`](./i18n) | Una app en `es` y `en`: rutas con prefijo, texto traducido al compilar con los catálogos de `pnpm translate`, pipes de `Intl` y plurales. |
| [`workspace`](./workspace) | **Dos aplicaciones en un mismo origen**, cada una su propio proyecto y su propio build: `/` y `/admin/`. Lo que el origen comparte sin querer es `CacheStorage`, y ahí es donde se ve que cada app necesita un `id`. |
| [`fudapi-editor`](./fudapi-editor) | Unos `.fudapi` para probar el lenguaje en el editor: errores, completado, hover, ir a la definición, formato y los tipos que se generan para `src/server`. No se construye. |
| [`vista-errores`](./vista-errores) | Lo que no se puede escribir en una vista, caso a caso, con el diagnóstico que da cada uno encima; `typecheck/test/vista-errores.test.ts` lo comprueba. Vive fuera de `basic` porque no compila, a propósito. |
| [`pieces-bench`](./pieces-bench) | Lo que descarga de verdad cada escenario de SDD-45, medido en un navegador; `pnpm check:pieces` y `pnpm build` comprueban que cada pieza del runtime exporta lo que la otra importa. |

Los tutoriales de fudic.dev tienen su proyecto terminado en [`tutorials/`](../tutorials), no aquí.

`pnpm build` en la raíz los construye después de los paquetes (orden topológico de pnpm),
de modo que un ejemplo roto rompe el build: son verificación, no decoración.
