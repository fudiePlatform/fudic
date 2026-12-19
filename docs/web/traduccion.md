# La web en inglés

**Estado:** Hecho (2026-12-19) · **Rama sugerida:** `worktree-web-traducir-ingles` · **Task:**
[traduccion-Task.md](traduccion-Task.md)

Paso 6 del orden de trabajo de la web ([README.md](README.md) §4 y §7): la web se traduce al
inglés con `@fudic/i18n`, el inglés pasa a ser el idioma principal y el español queda como segundo.

## 1. Qué

- Las tres apps (`site`, `mcp`, `tutorials`) declaran `"locales": ["en", "es"]` y `site`.
- **El código no se toca: los `.fud` siguen en español.** Se ejecuta `fudic translate` y se
  rellenan los catálogos de `src/locales/en/`. El build hace el resto. Los de `es` no se escriben
  a mano.
- El inglés es el primero de `locales`: el idioma de `/` sin prefijo y de un navegador que no
  pide ni inglés ni español.
- En la cabecera del layout hay un selector que lleva a **la misma página** en el otro idioma.
- Lo que no es texto para una persona lleva `translate="no"`: los nombres de los idiomas del
  selector y los bloques de código sin comentarios ni textos.
- Las URL quedan `/en/docs/…`, `/mcp/en/…`, `/tutorials/en/…`: el idioma va tras el `base` de
  cada app. Un enlace de una app a otra conserva el idioma de la página.

## 2. Hallazgos

El i18n solo se había probado con `examples/i18n`: una app en `/`, sin código en las páginas y sin
entidades. La web tiene las tres cosas. Cada fallo se reproduce primero con el código de `main`
(fase 1) y solo se arregla lo que falla de verdad. Cada uno se anota en
[hallazgos-fudic.md](hallazgos-fudic.md) y en [hallazgos-por-paquete.md](hallazgos-por-paquete.md),
y queda resuelto. La fase 1 los reprodujo todos, y salieron otros cuatro: del 155 al 162 de
hallazgos-fudic.md. Los que se sospechaban al empezar:

1. Un texto con `&lt;` o `&amp;` se extrae con la entidad escrita, y la traducción se escribe
   escapada: en inglés saldría «&lt;nav&gt;» en pantalla.
2. Dentro de un `<pre>` el mensaje junta los espacios y los saltos de línea: el código traducido
   saldría en una línea.
3. El prefijo del idioma de un enlace no tiene en cuenta el `base`: desde `/docs`, `/mcp/tools`
   iría a `/en/mcp/tools`, que no existe.
4. `fudic translate` da por hecho que el código está en el primer idioma de `locales`: con
   `["en", "es"]` y el código en español, rellena el inglés con el español y da el español por
   pendiente entero.

## 3. Cómo se verifica

1. En `pnpm build` de cada app, `/es/<página>` pinta lo mismo que la web de hoy en `/<página>`.
2. `/en/<página>` sale en inglés, con los bloques de código con sus saltos de línea y sin
   entidades a la vista.
3. Los enlaces de una app a otra llevan el idioma de la página: `/mcp/es/…` desde `/es/docs/…`.
4. El selector lleva de `/en/docs/x` a `/es/docs/x` y al revés, en las tres apps.
5. `fudic translate` no da nada por pendiente en `es`.
6. Cada hallazgo reproducido tiene su test, que falla sin el arreglo.
7. Las pruebas de la web (`test`, `spec`, e2e) en verde, y el workflow `close` en verde.

## 4. Fuera de alcance

Reescribir textos de la web: se traduce lo que hay. Los tutoriales siguen con su solución en
`tutorials/<slug>/` tal cual.

## 8. Decisiones

- **8.1 El código se queda en español** (Pedro, 2026-12-17: «se supone que deben traducirse json
  y hacer el build»). Se descartó reescribir los `.fud` en inglés.
- **8.2 Las URL entre apps.** El idioma va tras el `base` de la app destino. Las bases salen de
  las apps del mismo `deploy.group`, que son las que salen juntas a un origen.
- **8.3 Nada repetido en cada página** (2026-12-18). Las páginas pierden `canonical`, `og:url`,
  `og:title` y `og:description`: los dos primeros los escribe Fudic con el idioma, y los otros dos
  repiten `<title>` y `description`, que se traducen solos. Los títulos que una página pasa al
  paginador los extrae el compilador (tarea 4.0), sin `t()` en cada página.
