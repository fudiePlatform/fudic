# Hallazgos por paquete

Resumen de la conversación del 2026-11-26 sobre [hallazgos-fudic.md](hallazgos-fudic.md): la
clasificación por paquete, cómo se van a arreglar y por qué los tests al 100 % no los cazaron.
Del 84 al 106, los que salieron al terminar los tutoriales, se añadieron el 2026-11-27. Del 118 al
121, los de las pruebas del MCP (`apptest`) y las opiniones de Claude y Grok, el 2026-12-03. Del 122 al
124, el 2026-12-04. Del 155 al 165, los de traducir la web al inglés, el 2026-12-17 y el 18.

Clasifica también los de [hallazgos-cli.md](hallazgos-cli.md), que tiene su propia numeración.
Para distinguirlos, aquí llevan delante «CLI-»: «CLI-6» es el nº 6 de `hallazgos-cli.md`, y un
número solo, como «6», es el de `hallazgos-fudic.md`.
Es un borrador: se rehará cuando cambien los hallazgos.

## Avance

Se actualiza con cada arreglo. En las tablas de la clasificación, ✅ es resuelto y ◐ resuelto
en su paquete, a falta de la parte de otro. Un hallazgo repartido cuenta en cada paquete donde
aparece.

| Paquete | Total | ✅ | ◐ | Quedan |
|---|---|---|---|---|
| @fudic/compiler | 40 | 39 |  | 1 |
| @fudic/i18n | 3 | 3 |  | 0 |
| @fudic/language-core: proyección y tipos | 5 | 5 |  | 0 |
| @fudic/typecheck | 6 | 6 |  | 0 |
| @fudic/vite | 34 | 33 |  | 1 |
| @fudic/formatter | 1 | 1 |  | 0 |
| @fudic/config | 9 | 9 |  | 0 |
| @fudic/server | 7 | 7 |  | 0 |
| @fudic/transport | 5 | 5 |  | 0 |
| @fudic/core | 4 | 4 |  | 0 |
| @fudic/dom | 2 | 2 |  | 0 |
| @fudic/api | 6 | 6 |  | 0 |
| @fudic/forms | 5 | 5 |  | 0 |
| @fudic/http | 3 | 3 |  | 0 |
| @fudic/di | 2 | 2 |  | 0 |
| @fudic/testing | 13 | 13 |  | 0 |
| @fudic/spec y @fudic/workbench | 7 | 7 |  | 0 |
| @fudic/cli | 52 | 52 |  | 0 |
| @fudic/mcp | 12 | 12 |  | 0 |
| @fudic/language-server | 5 | 5 |  | 0 |
| @fudic/vscode | 1 | 1 |  | 0 |
| @fudic/cloudflare | 1 | 1 |  | 0 |
| @fudic/deploy | 1 | 1 |  | 0 |
| examples/basic | 3 | 3 |  | 0 |
| Documentación | 16 | 16 |  | 0 |
| **Total** | **243** | **241** |  | **2** |

## Cómo se arreglan

Sin SDD ni BUG-NN. Se coge un paquete y se arreglan todos los suyos, uno a uno:

1. Se arregla.
2. Pedro lo valida con un ejemplo.
3. Con su ok, se escriben los tests y se comprueba que la cobertura de ese fichero no baja.
4. Al terminar el paquete (o los paquetes), se pasa su regresión entera.

Cada hallazgo se marca en su fichero (`hallazgos-fudic.md` o `hallazgos-cli.md`) con
«Resuelto el <fecha>», como el nº 37 o el CLI-14.

Tres cosas a tener en cuenta:

- **Hallazgos repartidos.** Cuando un hallazgo toca dos paquetes, aquí va en el del arreglo
  principal, y la otra parte se marca con →. No se da por resuelto hasta cerrar todas sus partes:
  5 (`config` y `vite`), 9 (`compiler` y `dom`), 10 (`compiler` y `language-core`),
  20 (`transport`, `cli` y la guía del MCP), 40 (`api` y `dom`), 50 (`compiler` y `server`),
  54 (`compiler` y `testing`), 70 (`testing` y `typecheck`), 68 (`compiler` y `core`), 73 (`compiler` y `vite`), 85 (`compiler` y `vite`), 86 (`testing`
  y `cli`), 87 (`core` y `compiler`), 88 (`testing` y `cli`), 95 (`cli`, `config` y `vite`),
  96 (`config` y `vite`), 108 (`compiler` y `vite`), 99 (`language-server` y `compiler`), 120 (`mcp` y `testing`), 100 (`config` y `vite`), CLI-3
  (`cli` y `config`), CLI-26 (`cli` y `forms`), CLI-30 (`cli` y `vite`), 163 (`compiler`, `config`
  y `cli`), 164 (`compiler`, `config` e `i18n`) , 165 (`compiler` y `language-core`), 166 (`compiler` y `language-server`), 169 (`testing` y `vite`), 170 (`server`, `config`, `i18n`,
  `compiler`, `vite`, `testing` y `cli`) y 171 (`i18n`, `vite` y `server`).
- **Decisiones pendientes de Pedro.** Hay que tomarlas antes de empezar el paquete (ver más abajo).
- **Orden.** Primero un paquete pequeño, para fijar el ritmo (`api` o `transport`). Después `vite`,
  que es lo que más se nota en los tutoriales.

No cuentan: el 2, el 26, el 32 y el 55 (descartados; el 55, colorear el código, queda como tarea de `web/` si se quiere), el 28 y el 29 (duplicados del 5 y del 9), el 37 (resuelto) y el
CLI-14 (resuelto). Del CLI-20 solo queda la parte que no se resolvió.

## Prioridad para el lanzamiento

Lo que Pedro considera primordial (2026-11-27): lo que nota quien prueba Fudic por primera vez.
Para él es el 75 % del trabajo que queda; el resto de hallazgos va después.

| Orden | Qué | Hallazgo |
|---|---|---|
| 1 | Los tutoriales llevan `sw.json` y solo lo necesita `offline` | Contenido de `tutorials/` |
| 2 | La guía de estilos (774 KB) va en los 79 tutoriales, y StackBlitz clona el repo entero al abrir uno | Contenido de `tutorials/` |
| 3 | El HTML no sale comprimido: es lo que impide nacer con 100 en móvil | 1 |
| 4 | La fuente de la guía pesa 740 KB en dos ficheros | CLI-23 |
| 5 | `fudic new` crea un «Home» vacío | CLI-33 |
| 6 | Ninguna página estática da un `304`, con el nonce de por medio | ✅ 107 |
| 7 | Con varias apps, fuera de `/` el runtime sale sin `Cache-Control` | 83 |
| 8 | `fudic dev` y `fudic preview` en `web/` no sirven solo sus tres apps | CLI-8 (con CLI-2 y CLI-5) |
| 9 | No hay `fudic build` para las mismas apps | CLI-11 |
| 10 | La plantilla trae `Strict-Transport-Security` y Fudic no sirve HTTPS | CLI-27 |
| 11 | HTTP Observatory echa en falta `X-Content-Type-Options` | 95 |
| 12 | HTTP Observatory da 120: tiene que dar el máximo posible, y lo que no se pueda, documentado | ✅ 128 (155/100) |

## Clasificación

### @fudic/compiler (40)

| Nº | Hallazgo |
|---|---|
| ✅ 3 | `<link href>` con nombre de paquete; `@@` en un atributo del head |
| ✅ 127 | En un workspace, la `url()` de la fuente de la marca sale con `./@scope/…` y da 404 |
| ✅ 6 | `style:prop` se acepta y no se emite (→ documentación: los mensajes de FUD0915 y FUD0132) |
| ✅ 7 | Handler delegado que llama a una prop función: el chunk sale roto |
| ✅ 8 | Una ruta no puede pasar una prop función |
| ✅ 9 | Booleano en `aria-*` (→ `dom` en el cliente) |
| ✅ 10 | `@evento` en el tag de un hijo recibe el `CustomEvent`, pieza 1 (→ `language-core`) |
| ✅ 11 | `@import` en el `<head>`: error de Oxc y sin escape |
| ✅ 50 | Script en línea con nonce para el tema (→ `server`: CSP) |
| ✅ 51 | `@@` en una propiedad cuenta como concatenación |
| ✅ 54 | FUD1440 en los snippets (también en `testing`: `renderSnippet` ya no avisa) |
| ✅ 59 | Encabezado dentro de un componente (también en sus `@snippet`): sin aviso, y la bombilla lo afianza |
| ✅ 60 | Propiedad del DOM en una página estática: no se asigna nunca (la página se hidrata para asignarla) |
| ✅ 61 | Spread en una ruta: llega vacío |
| ✅ 65 | FUD1440 pide la hoja de la otra lista para un `<li>` |
| ✅ 66 | `bus:` que nadie anuncia: sin aviso |
| ✅ 68 | Un componente que solo lee un store no se hidrata (→ `core`) |
| ✅ 73 | `summary` en una ruta: `summaryEntriesOf` sin importar (→ `vite`: el error del render, con el 78) |
| ✅ 82 | `fud-data` no sale si solo el `@code` lee `data` |
| ✅ 84 | Un signal dentro de un servicio inyectado no repinta la plantilla |
| ✅ 85 | `FUD0680` y `FUD0684` no salen en el editor; el span de `FUD0680` cae en la página (→ `vite`: la pila) |
| 91 | Una página no puede usar un custom element que no sea un `.fud` (se hace; la forma, al implementarlo) |
| ✅ 94 | `FUD0907` sobre `window`: un mensaje propio para los globales del navegador (→ documentación: `FUD0907.md`) |
| ✅ 97 | Un `<script src>` en el cuerpo sale sin nonce (lleva el nonce siempre) |
| ✅ 108 | Marcadores `fudic:guide` (con `?inline`) y `fudic:favicon` en el layout (→ `vite`) |
| ✅ 110 | La vista de un `task` no se repinta con `progress()` ni con un `error()` en cola |
| ✅ 122 | La tabla de hidratación no tiene los `.fud` nuevos (la bienvenida y `x-slotted`) |
| ✅ 139 | Un `<script type="module" src>` no declara la política `fudic` que crea su cargador, y el editor propone quitarla de `trusted-types` |
| ✅ 155 | Un texto con `&lt;` se traduce y sale «&lt;» en pantalla |
| ✅ 156 | Un bloque de código traducido sale en una sola línea |
| ✅ 159 | Una página sin `@code` con un enlace dinámico no compila en varios idiomas; un layout, tampoco (`FUD0700`) |
| ✅ 160 | Un enlace dinámico dentro de un `@snippet` rompe la página: `$href is not defined` |
| ✅ 161 | Una constante del `@code` que solo lee el `<head>` de una ruta no existe al pintarla |
| ✅ 162 | `t()` en el argumento de un `@render` es `FUD1140` |
| ✅ 163 | Las `meta` de Open Graph y Twitter no se traducen: el proyecto las nombra en `fudic.json` (→ `config`; → `cli`: `fudic add i18n`; → la guía del MCP y la web) |
| ✅ 164 | `og:url` se queda sin el idioma: las `meta` con URL, en `fudic.json` (→ `config`; → `i18n`: `$href` con `site`) |
| ✅ 165 | `t` hay que importarla en cada `.fud`: declarada en `fudic-globals.d.ts`, sin import (→ `language-core`) |
| ✅ 166 | `@t("…")` en cualquier sitio de la vista, no solo en una prop (→ `language-server`: el autocompletado tras `@`) |
| ✅ 167 | `@t("Pintar valores con @(…)")` en un `@render` es `FUD0895`: un paréntesis dentro de la llamada la cortaba |
| ✅ 174 | La primera actualización tras hidratar reescribía todos los textos y atributos: un valor que el navegador lee distinto que el servidor cambiaba en un componente y no en el de al lado |

### @fudic/i18n (3)

| Nº | Hallazgo |
|---|---|
| ✅ 157 | Un enlace a otra app del mismo dominio pierde el idioma (→ `config`: la lectura del workspace; → `vite`: los `base` del grupo) |
| ✅ 164 | `$href` pone el idioma en una URL absoluta del `site` (desde `compiler`) |
| ✅ 171 | La portada de un idioma se enlaza con barra final (`/en/`) y Cloudflare responde `307` (→ `vite`: los `hreflang` y la redirección de `/`; → `server`: el `302` de `/`) |

### @fudic/language-core: proyección y tipos (5)

| Nº | Hallazgo |
|---|---|
| ✅ 10 | Tipar el handler de un `@evento` (pieza 2) |
| ✅ 56 | Los argumentos con nombre de un snippet acaban en el parámetro equivocado |
| ✅ 58 | Errores con los tipos internos `$Missing`, `$Slots` y `$Scalar` |
| ✅ 64 | Leer un `ref` en la plantilla da un error que manda al `.fudapi` |
| ✅ 165 | `t` en `fudic-globals.d.ts`, con su autocompletado (desde `compiler`) |

### @fudic/typecheck (6)

| Nº | Hallazgo |
|---|---|
| ✅ 57 | FUD1152 con `<` sobre un `const` cuyo tipo es un literal |
| ✅ 70 | Un fixture que no da una prop obligatoria no es un error: `$Props` llega como `any` a los `.ts` (desde `testing`) |
| ✅ 136 | En `fudic dev`, dos cambios seguidos dejan la comprobación con errores viejos, y un fixture nuevo no se comprueba (→ `vite`) |
| ✅ 142 | `fudic dev` no ve un paquete instalado mientras está en marcha: `TS2307` hasta reiniciar (→ `vite`) |
| ✅ 150 | Con un `fudic.json` que no se lee, el typecheck juzgaba el Baseline contra el nivel por defecto (→ `vite`: el `FUD0725` en `fudic dev`) |
| ✅ 152 | El servicio de TypeScript solo existía tras un check: el MCP no veía los JSDoc sin un `fudic_status` antes (→ `mcp`) |

### @fudic/vite (34)

| Nº | Hallazgo |
|---|---|
| ✅ 1 | La preview no comprime |
| ✅ 4 | Precargar las fuentes de la guía (→ `config`) |
| ✅ 5 | Falso positivo de FUD1552 en `isHashedName`; que `/_fudic/` sea de Fudic (→ `config`) |
| ✅ 13 | Los diagnósticos de `sw.json` se pierden |
| ✅ 15 | `"dev": "preview"` no pinta |
| ✅ 19 | Cualquier opción de `load` anula los `defaults`; nadie lee la opción `prerender` |
| ✅ 52 | `window is not defined` si se lanza vite por su ruta |
| ✅ 53 | Los componentes de `_error.fud` no se activan en el build |
| ✅ 62 | Un `.fudapi` nuevo no se ve hasta reiniciar |
| ✅ 63 | Componentes nuevos dan errores falsos hasta reiniciar |
| ✅ 67 | Se queda con un `.fud` o un `.fudapi` a medio escribir |
| ✅ 69 | Un componente creado en el navegador no adopta su `<style>` en dev |
| ✅ 71 | Las hojas de `fudic.json` y de la guía no se recargan |
| ✅ 72 | FUD0744 y FUD0890 solo salen al pedir la página, con la pila de Vite |
| ✅ 75 | Quitar un `required` corta la página sin decir nada |
| ✅ 78 | La excepción de un handler o de un `load` no sale en la terminal (con la parte del 73) |
| ✅ 80 | «Cannot GET» de Connect sin `Accept: text/html` |
| ✅ 83 | `originRuntime` no aplica `assets.headers` en una app con `base` |
| ✅ 89 | No ve un catálogo que no existía cuando compiló la página |
| ✅ 92 | El id del build no cambia con la línea `load` ni con `sw.headers` |
| ✅ 113 | Con un error en un `.headers`, `fudic dev` no arranca y vuelca el error como objeto |
| ✅ 114 | El plugin no reconocía el server root con la unidad en otra caja (con los fallos del MCP) |
| ✅ 115 | Diez tests de `plugin.test.ts` fallan desde `c:\` |
| ✅ 116 | Tres ficheros de i18n fallan en la suite completa y pasan solos |
| ✅ 128 | HTTP Observatory da 120: la CSP, COEP, CORP y SRI (→ `config`, `compiler`, `language-server`, la guía del MCP) |
| ✅ 129 | En `fudic dev`, la fuente de una app con base sale sin la base |
| ✅ 130 | Los tests dejan sus carpetas temporales y acaban llenando el disco (→ `typecheck`, `cli`, `language-server` y otros) |
| ✅ 132 | En `fudic dev`, un aviso del compilador sale envuelto en el formato de Vite |
| ✅ 141 | `fudic dev` se queda con un `fudic.json` a medio escribir (vaciado y rellenado en dos escrituras rápidas) |
| ✅ 142 | `fudic dev` no ve un paquete instalado mientras está en marcha (→ `typecheck`: el checker empieza de cero) |
| ✅ 150 | `fudic dev` no decía el `FUD0725` de un `fudic.json` que no se lee (y `typecheck`) |
| ✅ 151 | `fudic dev` no decía nada cuando se iban los avisos |
| ✅ 172 | `fudic dev` tarda casi un minuto en arrancar y cada página nueva entre 10 y 18 s (→ `cli`, `config`, `compiler`) |
| 173 | La primera página de `fudic dev` aún tarda de 2 a 3,5 s: el compilador por página y el vigilante de Vite (→ `compiler`) |

### @fudic/formatter (1)

| Nº | Hallazgo |
|---|---|
| ✅ 133 | `fudic fmt` cambia `@@` por `@` en un atributo |

### @fudic/config (9)

| Nº | Hallazgo |
|---|---|
| ✅ 4 | `"guide": { "preload": [...] }` |
| ✅ 5 | Plantilla de `assets.headers`, varias rutas por bloque, bloque vacío como error, aviso por la coma |
| ✅ CLI-9 | `assets.headers` de `fudic new` deja sin caché lo que emite Fudic (se arregla con el 5) |
| ✅ 96 | `Permissions-Policy` solo se comprueba por su sintaxis (y `vite`: `fudic dev` deja de mandar el valor tras el `FUD1543`) |
| ✅ 100 | Un `baseline` mal escrito trae un `FUD0726` falso; `"2024"` entre comillas (→ `vite`: el `FUD1524` de antes de fallar) |
| ✅ CLI-3 | La plantilla de `page.headers` sin Service Worker (→ `cli`) |
| ✅ 158 | Con el código en un idioma que no es el primero de `locales`, `fudic translate` lo da todo por hecho y por pendiente: `sourceLocale` (→ `cli`) |
| ✅ 163 | Las `meta` que el proyecto traduce, leídas de `fudic.json` y en su schema (desde `compiler`) |
| ✅ 164 | Las `meta` cuya URL lleva el idioma, leídas de `fudic.json` y en su schema (desde `compiler`) |

### @fudic/server (7)

| Nº | Hallazgo |
|---|---|
| ✅ 12 | Una función que monte las tres piezas en su orden (→ documentación) |
| ✅ 16 | `paramFallback: 'notFound'` no se respeta en el servidor |
| ✅ 50 | El nonce del script en línea en la CSP (→ `compiler`) |
| ✅ 107 | Ninguna respuesta da un `304`: sin `ETag`, y con el nonce de por medio (SDD-91: hashes en las páginas estáticas) |
| ✅ 123 | Si el navegador se va a mitad de una página en streaming, escribe en un stream cerrado |
| ✅ 143 | `fudic preview --https` manda HSTS desde `localhost` y Chrome lo guarda para `fudic dev` |
| ✅ 170 | El primer idioma también lleva prefijo y `/` es una página en blanco que redirige: ahora va en la raíz, y `prefixFirstLocale` vuelve a lo de antes (→ `config`, `i18n`, `compiler`, `vite`, `testing`, `cli`) |

### @fudic/transport (5)

| Nº | Hallazgo |
|---|---|
| ✅ 14 | El HTML de `page persist` no caduca nunca |
| ✅ 17 | Un fallo de datos sin red marca la ruta como rota |
| ✅ 18 | `network-only` guarda igualmente las respuestas `200` |
| ✅ 20 | ¿Los patrones de `sw.json` llevan el `base`? (→ `cli`; → documentación: la guía del MCP) |
| ✅ 81 | Una página `sw` guarda los datos por ruta y no por URL |

### @fudic/core (4)

| Nº | Hallazgo |
|---|---|
| ✅ 22 | `strategy()` sigue exportado y nadie lo usa (y los textos, en documentación) |
| ✅ 39 | `Task.progress` no vuelve a `null` al terminar una llamada |
| ✅ 87 | Sin un componente dueño, la semilla `fud-di` no llega a la raíz (→ `compiler`: un token declarado en el `@code` no va al módulo IoC) |
| ✅ 109 | Un emisor dentro de otro componente no levanta a sus receptores del bus |

### @fudic/dom (2)

| Nº | Hallazgo |
|---|---|
| ✅ 9 | Serializar `aria-*` en el cliente |
| ✅ 40 | El tipo `html` pierde su marca de confianza: llega marcado y `@raw` lo pinta (→ `api` y `http`) |

### @fudic/api (6)

| Nº | Hallazgo |
|---|---|
| ✅ 21 | El tipo de `paths` solo admite textos |
| ✅ 23 | Parámetros en kebab-case y argumentos que se llaman como una cláusula |
| ✅ 43 | FUD1063 sin valor; los sufijos de tamaño valen en cualquier número |
| ✅ 74 | `{min}` y `{max}` en `messages` pintan el nombre del tipo |
| ✅ 77 | FUD1080 dice «unknown rule» cuando falta `@fudic/forms` |
| ✅ 134 | El formateador de `.fudapi` alinea `pipe truncate` como si fuera un campo |

### @fudic/forms (5)

| Nº | Hallazgo |
|---|---|
| ✅ 25 | `setFormValue(String(value))` para un `File`, una lista o un `bool` |
| ✅ 41 | `Progress` y `Patch` no se exportan |
| ✅ 124 | Ningún formulario hidrata en el build: `forms/contract` pide `INTEGER_RANGES` a `forms/typed`, que no lo exporta (y el check de piezas, ampliado) |
| ✅ 104 | Una regla `runs remote` no se ejecuta en un test con el formulario solo: pregunta al servidor en memoria (→ `testing`, `http`) |
| ✅ 144 | Un `fudic:error` que nadie recoge no hacía nada: ahora lleva a la página de error (→ `compiler`, `http`) |

### @fudic/http (3)

| Nº | Hallazgo |
|---|---|
| ✅ 42 | `ClientStep` y `ServerStep` se exportan y nadie los usa |
| ✅ 76 | `throw redirect()` no navega sin `error-pages`: el cliente la sigue solo |
| ✅ 79 | Publica los `.map` sin `impl/` |

### @fudic/di (2)

| Nº | Hallazgo |
|---|---|
| ✅ 44 | `destroy` no llega a los hijos |
| ✅ 147 | Sus `.map` sin los fuentes: ocho avisos en cada `fudic test` desde que vitest lo procesa (el 79 otra vez) |

### @fudic/testing (13)

| Nº | Hallazgo |
|---|---|
| ✅ 54 | `renderSnippet` compila el snippet como si fuera un componente (resuelto en el compiler) |
| ✅ 70 | `mount` con `via: 'client'` sigue pasando por el servidor; un fixture sin una prop obligatoria (y en `typecheck`) |
| ✅ 86 | `mount` de un componente que inyecta un servicio provisto da `FUD0680` aunque el test dé `providers` (→ `cli`: el test de `fudic g component` y el de `fudic g service`) |
| ✅ 88 | `visit('/')` en una app con varios idiomas dice que no hay ruta (→ `cli`: `fudic add i18n` y los tests que ya existen) |
| ✅ 102 | `visit` lanza con una URL que no existe, en vez de pintar el 404 |
| ✅ 103 | Faltan `getAll…` y `queryAll…`; `data` de `visit` no está tipado |
| ✅ 106 | `visit` con `data` da 500 si la página tiene un campo `later` |
| ✅ 138 | `renderSnippet` señala el cuerpo del snippet cuando falla la llamada del test (→ `compiler`: los diagnósticos del propio fichero no pasan otra vez por la tabla de la expansión) |
| ✅ 140 | `mount` sin una prop obligatoria deja que reviente el render (`value is not a function`) en vez de decir qué prop falta |
| ✅ 146 | En un proyecto instalado, un test no hidrata una página con dueños: `@fudic/di` no pasaba por el grafo de vitest |
| ✅ 148 | Un test que visita `/en/` y `/es/` con un componente hidratado falla: el tag se define dos veces, una por idioma |
| ✅ 149 | `renderJob` no daba a un componente los servicios que provee un antecesor (→ `mcp`, `workbench`) |
| ✅ 169 | En un test, un enlace de una app con `base` y dos idiomas sale `/es/tutorials/x`: Vitest sirve en `/` (→ `vite`: la base de `vite.config.ts`) |

### @fudic/spec y @fudic/workbench (7)

| Nº | Hallazgo |
|---|---|
| ✅ 31 | El workbench se queda con un `.fudspec` a medio escribir |
| ✅ 45 | `selfTest` se exige y no se ejecuta: deja de exigirse, `FUD0946` retirado |
| ✅ 46 | Guardar `bench.js` no vuelve a ejecutar; `pass: false` en un `given` o un `when` no para el criterio |
| ✅ 105 | El primer `fudic spec` de un proyecto nuevo acaba en error (Vite optimiza a mitad de la ejecución) |
| ✅ 131 | Los tests del workbench sobre `examples/basic` fallan cuando hay carga |
| ✅ 135 | El formateador de `.fudspec` pega el criterio comentado a la cabecera |
| ✅ 149 | El render en el navegador, `fudic_look` y el escaparate no daban a un componente los servicios de su fixture (`servicesGroup` en `spec`) |

### @fudic/cli (48)

| Nº | Hallazgo |
|---|---|
| ✅ 20 | `fudic g app` escribe `"/assets/**"` sin el `base` |
| ✅ 30 | `fudic spec` y `fudic test` no escriben en el `.fudlog` (→ `history`) |
| ✅ 90 | `fudic translate` no avisa de un `t()` con una variable, y borra su traducción |
| ✅ 95 | La plantilla de `page.headers` y `assets.headers` sin `X-Content-Type-Options: nosniff` (la pila de `FUD1543` en el build pasa al CLI-11) |
| ✅ CLI-1 | `fudic new` dentro de un repo git hace su propio `git init` |
| ✅ CLI-2 | `fudic new --workspace` dentro de un workspace pnpm crea uno anidado |
| ✅ CLI-3 | Sin Service Worker, el README y `page.headers` siguen hablando de él (→ `config`: `headers/templates.ts`) |
| ✅ CLI-4 | Recomienda `pnpm dev` y no sus comandos; con `--pm npm`, `npm dev` |
| ✅ CLI-5 | `--project` escoge un proyecto de otro workspace; valida proyectos que el comando no toca |
| ✅ CLI-6 | `g page --layout @web/ui/…` revienta con `ENOENT`; la ruta relativa escribe un `href` frágil; títulos como «Getting-started» |
| ✅ CLI-7 | No hay generador para la hoja de un layout |
| ✅ CLI-8 | `fudic preview` y `fudic dev` en una app sirven todas las del monorepo |
| ✅ CLI-10 | No hay generador para una hoja de `styles` |
| ✅ CLI-11 | No hay `fudic build` (y con él, sin la pila de Vite tras un error del build) |
| ✅ CLI-12 | No hay generador para un middleware ni para una regla |
| ✅ CLI-13 | La ayuda general no lista `generate pipe` ni `check`; `fmt` no nombra los `.fudapi` |
| ✅ CLI-15 | `fudic --version` enseña la ayuda entera |
| ✅ CLI-16 | `g api` sobre un fichero que no existe dice que no es una ruta |
| ✅ CLI-17 | `--force --dry-run` sobre un fichero idéntico enseña un cambio vacío |
| ✅ CLI-18 | `fudic accept --dry-run` dice `(in )` |
| ✅ CLI-19 | `g api` añade `@fudic/http` con versión fija dentro de un workspace, y fuera de orden |
| ✅ CLI-20 | `fudic new` solo configura el MCP para Claude Code: `fudic add agent <agente>` |
| ✅ CLI-21 | `g component` y `g page` no aceptan `--purpose` |
| ✅ CLI-22 | `g error-page --layout` resuelve la ruta de tres formas (el «Created … in », resuelto) |
| ✅ CLI-23 | La guía de `fudic new` trae una fuente de 344 KB y su cursiva de 379 KB |
| ✅ CLI-24 | `g api` y `g page --server` instalan `@fudic/http` sin decirlo |
| ✅ CLI-25 | `g style` deja la hoja en la raíz del proyecto; «Created … in » |
| ✅ CLI-26 | `g form` y `add forms` no añaden `@fudic/http`: los dos la añaden |
| ✅ CLI-27 | `fudic preview` no sirve HTTP/2 ni HTTPS, y se cuelga si la app sirve HTTPS (SDD-90: `--https`) |
| ✅ CLI-28 | El proxy de `fudic dev` y `fudic preview` no aborta la petición cuando el navegador la cancela |
| ✅ CLI-29 | `fudic add i18n` deja el `lang="en"` del layout |
| ✅ CLI-30 | `fudic add i18n` no escribe `site`; reescribe el formato de `fudic.json` (la pila de `FUD1027` pasa al CLI-11) |
| ✅ CLI-31 | `fudic preview` anuncia un puerto que otro proceso tiene en IPv6 |
| ✅ CLI-32 | `fudic g showcase` en una app dice «Showcase of  in» |
| ✅ CLI-33 | La página que crea `fudic new` es un «Home» vacío: página de bienvenida, salvo `--bare` y `g app` |
| ✅ CLI-34 | `fudic test` y `fudic spec` no ejecutan nada en una app con `pnpm-workspace.yaml` |
| ✅ CLI-35 | Once tests de la suite fallan: pares de `diagnostics/fixtures` que faltan o se han quedado atrás, y la instantánea de `fudic new` |
| ✅ CLI-36 | La ayuda de `fudic guide` y de `g guide` no está al día |
| ✅ CLI-37 | `g app` desde `web/apps/site` crea la app en el `apps/` de la raíz del repo |
| ✅ CLI-38 | `fudic new` escribe el Service Worker sin pedirlo: `--sw` y `fudic g sw` (también en el MCP) |
| ✅ CLI-39 | La página de bienvenida dejó en rojo cuatro tests de la suite |
| ✅ CLI-40 | Tres tests fallan si la carpeta se abre como `c:\` |
| ✅ CLI-41 | Los tokens de la marca son una caja negra dentro de `@fudic/guide` (→ `guide`) |
| ✅ CLI-42 | La guía no tiene tamaños fluidos: ningún `clamp()` (→ `guide`) |
| ✅ CLI-43 | No hay forma de ver la guía de un proyecto: `/_guide` en `fudic dev` y `fudic guide show` (→ `vite`) |
| ✅ CLI-44 | `fudic guide eject` no extrae nada en una app con `pnpm-workspace.yaml`, y `g layout` escribe el layout sin la marca |
| ✅ CLI-45 | Lo que escribe `fudic new` no pasa `fudic fmt --check` (→ `formatter`, `api`, `spec`: 133, 134 y 135) |
| ✅ CLI-46 | `fudic fmt` formatea los ficheros de `.fudic/` |
| ✅ CLI-47 | `fudic spec` falla sin decir por qué cuando pnpm no puede instalar antes de ejecutar |
| ✅ CLI-48 | `add i18n` cambia la URL del test pero no su nombre |
| ✅ CLI-49 | El test de `fudic g component` montaba sin props y fallaba en cuanto había una obligatoria: monta con el caso `base` del fixture |
| ✅ 163 | `fudic add i18n` escribe las `meta` de Open Graph y Twitter en `fudic.json` (desde `compiler`) |

### @fudic/mcp (12)

| Nº | Hallazgo |
|---|---|
| ✅ 47 | Diff vacío y ejecuciones parciales (resueltos el `next` y los tokens, con el 118) |
| ✅ 48 | El hash del aspecto no incluye las hojas de la guía ni los tokens |
| ✅ 49 | Solo encuentra el proyecto por la carpeta en la que arranca |
| ✅ 101 | `fudic_generate` acepta un nombre sin el prefijo; un test cambiado en la fase `view` sin aviso |
| ✅ 112 | El ejemplo de `shadowOf` del tema «testing» espera la hoja `base` y el componente no la adopta (faltaba la guía en los tests: 114) |
| ✅ 114 | Doce tests de la suite fallaban (la guía sin instalar, la app de bienvenida, el fixture en inglés, `c:\`) |
| ✅ 118 | `next` retrocede a `red` al documentar; orden de la aprobación; sin foco de pieza; `record` sin estado |
| ✅ 119 | Guías: 43 000 tokens sin secciones, ejemplos que no cuadran, sin tabla de Razor/Blazor |
| ✅ 120 | `mount` sin `$content` (→ `testing`); línea del `fail`; `slotted`; criterio sin captura |
| ✅ 121 | `render` y `preview`: errores sin sobre, lo que el modelo no ve; `status` sin la lista de errores (por reproducir) |
| ✅ 149 | `fudic_render` y `fudic_look` de un componente que inyecta lo que provee un antecesor: parámetro `services` y `FUD1430` |
| ✅ 152 | Sin un `fudic_status` antes, pedía documentar lo documentado; y el `next` del primer `fudic_look` hablaba de un «antes» (y `typecheck`) |

### @fudic/language-server (5)

| Nº | Hallazgo |
|---|---|
| ✅ 33 | El snippet `load` ofrece `isr` |
| ✅ 137 | La bombilla de un slot mal escrito propone primero el que menos se parece (→ `api`: su distancia) |
| ✅ 98 | `FUD1547` no ofrece quitar lo que debilita la política; `FUD1545` sale una vez en el build y dos en el editor |
| ✅ 99 | `FUD1555` no ofrece «Explain» ni «Use textContent» (→ `compiler`: `FUD1140` con `signal(trustedHtml(""))`) |
| ✅ 166 | Tras `@` en la vista, el autocompletado ofrece `t` (desde `compiler`) |

### @fudic/vscode (1)

| Nº | Hallazgo |
|---|---|
| ✅ 34 | Quitar «Toggle Comment» |

### @fudic/cloudflare (1)

| Nº | Hallazgo |
|---|---|
| ✅ 153 | Con `fudic preview` en marcha, preparar el grupo fallaba en Windows con `EBUSY`, y en Linux la preview recargada perdía su `FUDIC_SECRET` |

### @fudic/deploy (1)

| Nº | Hallazgo |
|---|---|
| ✅ 168 | Una app en dos idiomas no cabe en el `_headers` de Cloudflare (`FUD1612`, 526 reglas): el `Link` de cada idioma iba página a página |

### examples/basic (3)

| Nº | Hallazgo |
|---|---|
| ✅ 35 | Los diez tests e2e de `/ciclo` fallan |
| ✅ 36 | Falta el script `spec` |
| ✅ 111 | No compila: `app-card` y `di-owner` tienen encabezados dentro (`FUD1445`) |

### Documentación

Son textos que no cambian lo que hace el código:

| Nº | Qué |
|---|---|
| ✅ 24 | SDD con texto superado y sin la nota «Corregido por…»: 56, 60, 68, 69 y 20 |
| ✅ 22 | Diagnósticos desfasados (FUD0392, FUD0397, FUD0398, FUD1340, FUD1097), comentarios de `@fudic/vite` y de `bootstrap.ts` (`strategy()` ya salió de `@fudic/core`) |
| ✅ 38 | TSDoc que no dice lo que hace el código: `date`, `tracking`, `emit`, `Task.progress`, `Control.dirty`, `Validator`, `token()`, `CookieOptions.secure` |
| ✅ 27 | `/formularios` y el README de `@fudic/forms` |
| ✅ 12 | El orden de los middlewares en `node-server.mjs` y en el README de `@fudic/server` |
| ✅ 46 | El comentario de `terms/given/route.js` y el README de `@fudic/terms` |
| ✅ 20 | `packages/mcp/guide/config.md:53` |
| ✅ 30 | El README de `@fudic/history`, si se decide decir quién apunta las ejecuciones |
| ✅ 43 | El `.md` de FUD1063 |
| ✅ 6 | Los mensajes de FUD0915 y FUD0132, que proponen `style:` mientras no se emita |
| ✅ 117 | Los tutoriales `security-headers` y `workspace` citan la salida de antes de `fudic new` y `fudic g app` |
| ✅ 93 | El mensaje de FUD1548 y el comentario de `sw.headers` que escribe `fudic new`: el service worker se instala, pero no pinta |
| ✅ 94 | Una línea en `FUD0907.md` sobre los globales del navegador |
| ✅ 125 | El README del repo, el índice de `examples/` y la descripción de `@fudic/transport` |
| ✅ 126 | El README de `examples/basic` y su portada |
| ✅ 145 | «Funciones de servidor» decía que el servidor no manda el texto de un `fails`; lo manda tal como lo escribe el contrato |

## Decisiones pendientes

| Nº | Paquete | Qué hay que decidir |
|---|---|---|
| — | — | Ninguna. El 95 (el aviso `FUD1604`) y el CLI-27 (HTTPS y HTTP/2 en el proxy) se deciden el 2026-12-04 y van en el SDD-90 |

## Esfuerzo estimado

Estimado a partir del texto de cada hallazgo, sin haber abierto el código de cada uno.

- **Fáciles** (un cambio pequeño y localizado): 1, 5, 9, 12, 13, 14, 16, 18, 19, 21, 22, 23, 25,
  33, 34, 36, 39, 41, 42, 43, 44, 49, 51, 54, 57, 73, 74, 77, 78, 79, 80, 83, 90, 94, 95, 96,
  98, 99, 100, 103 y toda la documentación. De la CLI: CLI-1, CLI-3, CLI-4, CLI-10, CLI-13,
  CLI-15, CLI-16, CLI-17, CLI-21, CLI-24, CLI-26, CLI-28, CLI-29, CLI-30 y CLI-31.
  - El nombre vacío en la salida (CLI-18, CLI-25, CLI-32 y el «in » del CLI-22): seguramente
    una sola causa.
- **Medianos** (hay que entender bien una pieza):
  - El watcher de `fudic dev` (31, 62, 63, 67, 71, 89): seguramente comparten causa.
  - Diagnósticos propios en vez de errores de TypeScript (58, 59, 64, 65, 66), y diagnósticos
    que solo salen en el emit (85).
  - Bugs del compilador: 3, 7, 8, 11, 56, 61, 82.
  - `visit` y `mount` de `@fudic/testing` (86, 88, 102, 106).
  - La CLI dentro de un monorepo que no creó ella (CLI-2, CLI-5, CLI-6, CLI-8, CLI-19,
    CLI-22): comparten causa, y es lo que más rodeos ha costado en la web (el CLI-6 se repitió
    con cada capítulo y cada categoría de tutoriales).
  - Generadores nuevos: CLI-7, CLI-11, CLI-12, CLI-20.
  - La página de bienvenida de `fudic new`: CLI-33.
  - Otros: 4, 17, 30, 47, 48, 69, 70, 72, 87, 92, 97, 101, 104, CLI-23.
  - Hay que investigar antes de saber cuánto cuestan: 35, 52, 75, 105.
- **Difíciles** (tocan el diseño): 6, 10, 15, 50, 53, 55, 68, 81, 84, 91, 107, 108, CLI-27.

## Por qué los tests al 100 % no los cazaron

La cobertura mide que **cada línea que existe se ejecutó** en algún test. No dice que el
resultado fuera correcto, ni que falte código. Casi todos los hallazgos encajan en alguna de estas
cinco causas.

### 1. No se puede cubrir el código que no existe

Es la causa más frecuente. La cobertura de ramas solo cuenta las ramas que alguien escribió.

- 6: `style:` no se emite. Ninguna línea lo emite, así que no hay nada sin cubrir.
- 73: el import de `summaryEntriesOf` solo se añade en un componente. El caso «ruta» no es una
  rama sin probar: no existe.
- 14: nadie lee `page.ttl`. 82: solo se mira la vista. 62, 63 y 71: el watcher no vigila los
  ficheros nuevos.
- 13: la línea que tira los diagnósticos de `sw.json` se ejecuta en todos los tests. Está cubierta
  precisamente porque los tira.

### 2. Una línea cubierta en un contexto cuenta como cubierta en todos

La cobertura cuenta líneas, no entradas.

- 8, 61, 73 y 82 funcionan en un componente y fallan en una ruta.
- 9: la regla de los booleanos de HTML está probada, pero nadie probó `aria-*`, que pasa por la
  misma línea.
- 56: los argumentos con nombre funcionaban con todo `string`, y el error solo aparece cuando los
  tipos difieren.

### 3. Los tests comprueban lo que hace el código, no lo que debería hacer

Un test escrito mirando la implementación fija lo que hay, esté bien o mal.

- 37: un test fijaba a propósito que la query string se perdía («rendered as it comes»).
- Si el SDD tenía el hueco, el test lo hereda. En el 9, el SDD decía «regla booleana de HTML», el
  código lo cumple y el test lo confirma.
- 24: SDD superados sin nota. 22 y 38: textos y TSDoc que ningún test lee.

### 4. Cada paquete al 100 % por separado, y los fallos están entre paquetes

Los tests unitarios aíslan, y lo que hay al otro lado lo pone un *fake* que codifica una
suposición. Muchos hallazgos viven en esa costura:

- 83: `originRuntime` de vite frente a las cabeceras de config.
- 53: `_error.fud` frente al bundle del cliente.
- 76: el cliente de las funciones frente al middleware `error-pages`.
- 81: la clave de caché del Service Worker frente a la query string.
- 12: el orden de los middlewares.
- 79: el `files` de `package.json`, que no está en `src/` y nunca entra en la cobertura.
- 87: la semilla `fud-di` de `ssr` frente al arranque de `core`, que solo la lee con dueños.
- 92: el id del build de vite frente a lo que hace el Service Worker (`fudic-routes.json`,
  `sw.headers`).

### 5. Condiciones reales que ningún test reproduce

Los tests corren en un proceso nuevo, con ficheros completos y entradas limpias.

- Ficheros escritos a medias: 31 y 67.
- Un `fudic dev` que lleva horas en marcha mientras cambian cosas: 62, 63, 71, 75 y 89.
- Cómo se lanza vite (52), qué hace Chrome (32, 92, 97), no tener red (17), pedir sin
  `Accept: text/html` (80), un proyecto sin la caché de Vite (105), un proxy delante (95).

### Dos agravantes

- **Los paquetes con más hallazgos no están al 100 %.** `compiler` (24) y `vite` (21), junto
  con `transport` (5), son los de la deuda heredada: ramas al 95,6, 83,1 y 83,8. `cli` (35)
  tampoco: tiene el mismo suelo de 80/80/75, con el 100 solo en algunos ficheros, aunque el
  CLAUDE.md no lo cuenta en la deuda heredada.
- **El único consumidor era `examples/basic`**, escrito por el mismo autor y del mismo modo. El 6
  lo dice tal cual: «ningún ejemplo lo usa, así que nadie lo había visto». Y el 87 no se vio
  porque la página `/di` del ejemplo tiene un componente dueño.

La cobertura sirve para lo que promete el CLAUDE.md: es una nota sobre el diseño (no sobran ramas
ni parámetros muertos), no una prueba de que el programa funcione.

## Lo que han aportado los tutoriales

Del 57 al 106 casi todos salieron de los tutoriales: unos cincuenta hallazgos en dos días (25 y
26 de noviembre). Han funcionado por tres motivos:

- **Usan Fudic como lo usaría otra persona.** Parten de un proyecto nuevo con `fudic new`, con
  los paquetes instalados desde los tarballs. Así salió el 79, invisible dentro del monorepo.
- **Recorren combinaciones que nadie había probado.** Ruta frente a componente, `fudic dev` con
  cambios mientras está en marcha, `base`, query string. Son las causas 2, 4 y 5.
- **Cada comando y cada salida salen de una ejecución real.** Si algo no cuadra, no se puede
  disimular en la prosa: o se arregla el tutorial o se apunta el hallazgo.

Los capítulos de la Documentación encontraron otro tipo de error: contrastando el SDD o el TSDoc
con el código (del 13 al 24, y el 38). Las dos cosas se complementan.

**Su límite.** Un tutorial se comprueba una vez, el día que se escribe. Si un arreglo rompe
después la ruta de `summary`, nadie lo notará hasta que alguien vuelva a seguir ese tutorial.

**Propuesta.** Convertir la solución de cada tutorial (`tutorials/<slug>/`) en una prueba
automática: construirla e instalarla desde los tarballs, y comprobar que da lo que dice el
tutorial. Sería la batería de aceptación desde fuera que falta. Además, cada paquete que se
arregle tendría ya escrito el test que demuestra el arreglo. Lo que más ayudaría junto a eso:

- Casos escritos desde la spec y no desde el código, cruzando contextos: ruta y componente, dev y
  build, con `base` y sin él.
- Mutation testing, que dice qué tests ejecutan líneas sin comprobar nada.
