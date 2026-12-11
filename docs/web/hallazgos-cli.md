# Hallazgos de la CLI

La web se crea y crece solo con la CLI (README §6). Cada vez que la CLI no hace lo que debería,
o hay que retocar a mano lo que genera, se anota aquí: qué pasó, cómo se resolvió en la web y qué
debería hacer la CLI. Es la lista de la que saldrán los BUG.

Versión de la CLI: la del repo, publicada en Verdaccio (`pnpm registry`) e instalada global.

## 1. `fudic new` dentro de un repo git existente hace su propio `git init`

- **Qué pasó.** `fudic new web --workspace …` en el worktree creó `web/.git` y un commit
  (`chore: create workspace web`). Un `git add web` lo habría tratado como repo incrustado.
- **Cómo se resolvió.** Se borró `web/` y se regeneró con `--no-git`.
- **Qué debería hacer.** Detectar que ya está dentro de un repo (`git rev-parse`) y no inicializar
  otro, como `create-vite` o `ng new`.
- **Resuelto el 2026-12-03.** `fudic new` (también con `--workspace`) busca un `.git` en la carpeta o
  por encima: si lo hay, no hace `git init` ni commit, y lo dice («Inside the git repository at …:
  no git init, nothing committed»).

## 2. `fudic new --workspace` dentro de un workspace pnpm crea uno anidado

- **Qué pasó.** Generó su propio `pnpm-workspace.yaml`, `pnpm-lock.yaml` y `node_modules`, con
  `@fudic/*` en `0.0.1` desde el registry. pnpm no lee un `pnpm-workspace.yaml` dentro de otro
  workspace.
- **Cómo se resolvió, a mano:**
  - `web`, `web/apps/*` y `web/libs/*` se añadieron al `pnpm-workspace.yaml` de la raíz y se borró
    el de `web/`;
  - las dependencias `@fudic/*` pasaron a `workspace:*`;
  - la raíz de `web/` se quedó solo con `dev` y `preview`. Su `build` (`pnpm -r build`), dentro del
    monorepo, relanzaba el build de todo el repo, y `build`, `test` y `spec` duplicaban el fan-out
    de la raíz.
- **Qué debería hacer.** Detectar el workspace de fuera y sumarse a él: registrar sus carpetas en
  el `pnpm-workspace.yaml` existente y no escribir uno propio.
- **Resuelto el 2026-12-03.** Dentro de un workspace pnpm, `fudic new --workspace` no escribe su
  `pnpm-workspace.yaml`: añade al de fuera la carpeta, `apps/*` y `libs/*` (sin tocar el resto del
  fichero), instala desde la raíz de fuera y lo dice. Su `build` es `fudic build`, y `fudic test`,
  `fudic spec` y `fudic build` lanzados fuera de todo proyecto ejecutan solo los proyectos de esa
  carpeta, no los del workspace entero. Las dependencias `@fudic/*` siguen con su versión: el
  `workspace:*` solo tiene sentido dentro del repo de Fudic.

## 3. Quitar el Service Worker deja restos

- **Qué pasó.** La web no usa Service Worker. Se borró `sw.json`, como dice el README de la app
  («delete it for no Service Worker»). La build lo detectó bien: dejó de emitir `fudic-sw.js` y
  avisó con FUD1554 de que `sw.headers` ya no aplicaba a nada. Pero:
  - el README de la app sigue hablando de `sw.json` y `sw.headers`;
  - el comentario de `page.headers` dice «what the Service Worker paints».
- **Con `--no-sw` pasaría lo mismo.** No genera `sw.json` ni `sw.headers`, pero
  `templates/README.md.tmpl` y la plantilla de `page.headers` (`@fudic/config`,
  `headers/templates.ts`) son fijas y mencionan el Service Worker.
- **Cómo se resolvió.** Se borraron `sw.json` y `sw.headers`, y se quitaron a mano las menciones
  del README y de `page.headers`.
- **Qué debería hacer.** Que las plantillas dependan de si hay Service Worker. El README de la app
  debería decir que se borren los dos ficheros, no solo `sw.json`.
- **Resuelto el 2026-12-03.** El README ya dependía del Service Worker desde el CLI-38. Ahora
  `page.headers` también: sin Service Worker, su primera línea es «The headers of every page, as
  the server sends them.» (`PAGE_HEADERS_WITHOUT_SW` en `@fudic/config`).

## 4. La CLI recomienda `pnpm dev` y no sus propios comandos

- **Qué pasó.** La CLI tiene `fudic dev`, `fudic test` y `fudic spec`, pero su propia salida manda
  a los scripts de pnpm. Lo hacen el «Next» de `fudic new` (`pnpm dev`, `pnpm test`, `pnpm spec`),
  la tabla de `fudic g component` (`pnpm test`, `pnpm spec`) y el README de la app
  (`pnpm run dev`…).
- **Y con `--pm npm` recomienda comandos que no existen.** El «Next» dice `npm dev` y `npm spec`,
  pero npm solo ejecuta así sus scripts integrados (`npm test` sí funciona). Los demás necesitan
  `npm run dev` y `npm run spec`. El README sí lo escribe bien.
- **Cómo se resolvió.** En la documentación de la web se enseñan los comandos de la CLI
  (`npx fudic dev`, `npx fudic test`, `npx fudic spec`). La salida de la CLI que aparece citada se
  deja tal cual la imprime.
- **Qué debería hacer.** Recomendar sus propios comandos (`fudic dev`…), que funcionan igual con
  cualquier gestor de paquetes. Si sigue recomendando scripts, con `npm run` para npm.
- **Resuelto en parte el 2026-12-02.** `g component`, `g layout`, `g snippet`, `g lib` y `g app` recomiendan `fudic test`, `fudic spec` y `fudic dev`, con `--project` en un workspace. Queda lo de `fudic new` (su «Next» y el README).
- **Resuelto el 2026-12-03.** El «Next» de `fudic new` y de `fudic new --workspace`, los README de
  la app, del workspace y de la librería y la página de bienvenida dicen `fudic dev`, `fudic test`,
  `fudic spec`… con cualquier gestor (en un workspace, con `--project <app>`). El `build` de la raíz
  del workspace es `fudic build`.

## 5. `--project ui` escoge el `ui` de otro workspace

- **Qué pasó.** Desde `web/`, `fudic g c code --project ui --dry-run` iba a escribir en
  `examples/workspace/libs/ui/…`. Con `web/` integrado en el monorepo, la CLI sube hasta el
  `pnpm-workspace.yaml` de la raíz, ve todos los proyectos del repo y se queda con el primero que
  se llama `ui`. Sin `--dry-run`, habría escrito en un ejemplo ajeno sin avisar.
- **Cómo se resolvió.** Los generadores se lanzan desde dentro del proyecto (`web/libs/ui`,
  `web/apps/site`) y sin `--project`: la CLI usa el `fudic.json` más cercano, y ahí acierta.
- **Qué debería hacer.** Ante dos proyectos con el mismo nombre, no escoger uno: decir que el
  nombre es ambiguo y listar las rutas. Y preferir el proyecto más cercano al directorio actual. Se
  relaciona con el nº 2: la CLI no sabe vivir dentro de un monorepo que no ha creado ella.
- **Vuelto a comprobar (Herramientas), el 2026-11-23.** Desde `web/apps/site`,
  `fudic dev --project nope` responde con los 23 proyectos del repo, entre ellos fixtures de tests
  como `FUD0744` o `FUD1442`, y `admin` y `ui` repetidos.
- **Vuelto a comprobar (app del MCP), el 2026-11-23, y ahora bloquea.** Desde `web/`,
  `fudic g app mcp --no-sw --dry-run`, sin `--uses`, termina con dos errores de proyectos ajenos:
  `FUD0785` («--uses FUD1442: that is an app») y `FUD0724` («the id "fixes" is declared by more
  than one project: FUD0744, FUD0855, FUD1442»). Son los fixtures de
  `packages/diagnostics/fixtures`, que no están en el `pnpm-workspace.yaml`. Con `--uses ui`,
  `--uses @web/ui` o `--uses libs/ui` tampoco encuentra la librería de la web. Rodeo: se ejecutó
  la CLI sobre una copia de `web/` fuera del monorepo, con su propio `pnpm-workspace.yaml`, y se
  trajo `apps/mcp` al repo. Ahí la CLI creó la app con `--layout @web/ui/layouts/docs.fud` sin
  problema. Después se ajustó a mano lo mismo que en `site` (§6.1 del plan): `@fudic/*` a
  `workspace:*`. Además se quitó `"locales": ["es"]`, que `--locale es` escribe y la web aún no
  usa. **Qué debería hacer, además:** validar solo los proyectos que toca el comando, y no
  tratar como proyecto una carpeta que el `pnpm-workspace.yaml` no incluye.
- **Resuelto el 2026-12-02.** Solo cuentan como proyectos las carpetas que lista el `packages` del `pnpm-workspace.yaml` (los fixtures y los tutoriales ya no). Con dos proyectos del mismo nombre, `--project` toma el más cercano al directorio actual; si ninguno lo es, `FUD0786` lista sus rutas y no elige. `FUD0782` nombra cada proyecto una vez.

## 6. `fudic g page --layout @web/ui/…` revienta, y la alternativa escribe una ruta frágil

- **Qué pasó.** En `web/apps/site`,
  `fudic g page docs/getting-started --layout @web/ui/layouts/docs.fud` termina con
  `error ENOENT: … examples\vista-errores\package.json`. Para resolver el href recorre todos los
  proyectos del `pnpm-workspace.yaml` de la raíz, y `examples/vista-errores` es una carpeta sin
  `package.json` (encaja en `examples/*`). Un proyecto ajeno roto tumba el comando.
- **La alternativa.** Con la ruta relativa (`--layout ../../libs/ui/src/layouts/docs.fud`) sí
  genera la página, pero escribe `<link rel="layout" href="../../../../../libs/ui/src/layouts/docs.fud">`:
  una ruta que cruza de un paquete a otro y se salta los `exports` de la librería.
- **Cómo se resolvió.** Se generó con la ruta relativa y se cambió el `href` a mano por
  `@web/ui/layouts/docs.fud`.
- **Qué debería hacer.** Ignorar, o como mucho avisar de, las carpetas del workspace que no son
  proyectos, en vez de abortar. Y cuando el layout es de otro paquete, escribir el enlace por el
  nombre del paquete aunque se le haya dado por ruta.
- **Se repitió** con las ocho páginas del capítulo 2 (`docs/template-syntax/…`): mismo rodeo y
  mismo `href` corregido a mano.
- **Y otra vez** con las cuatro páginas del capítulo 4 (`docs/styles/…`), el 2026-11-19.
- **Y otra vez** con las dieciocho páginas de los capítulos 5, 6 y 7 (`docs/server/…`,
  `docs/routing/…`, `docs/service-worker/…`), el 2026-11-20.
- **Y otra vez** con las siete páginas del capítulo 8 (`docs/forms/…`), el 2026-11-20. Esta vez
  con la ruta relativa no revienta, pero escribe el mismo `href` frágil y el `<title>` «Binding».
- **Y otra vez** con las tres páginas del capítulo Plugin de Vite (`docs/vite/…`), el 2026-11-23:
  mismo `href` frágil, corregido a mano.
- **Y otra vez** con las cuatro páginas del capítulo Editores (`docs/editors/…`), el 2026-11-23.
- **Y otra vez** con las 31 páginas del capítulo Herramientas (`docs/cli/…`, `docs/tools/format`), el
  2026-11-23: mismo `href` frágil, corregido a mano, y títulos como «Error-page».
- **Y otra vez** con la página de diagnósticos de Referencia (`docs/reference/diagnostics`), el
  2026-11-23: sin `--layout` escribe `../../../layouts/_layout.fud`, corregido a mano.
- **Y otra vez** con las otras once páginas de Referencia (`docs/reference`, `docs/reference/…`), el
  2026-11-23: el mismo `href` y títulos como «Fudapi», corregidos a mano.
- **Y otra vez** con la app del MCP, el 2026-11-23: dentro del monorepo,
  `fudic g app mcp --layout @web/ui/layouts/docs.fud` termina con el mismo `ENOENT` sobre
  `examples\vista-errores\package.json`. Fuera del monorepo el mismo comando funciona. El rodeo
  está en el nº 5.
- **Y peor** con las cuatro páginas de Dirigir un modelo (`web/apps/mcp`, el 2026-11-23): como
  la app no tiene layout propio, su layout por defecto es el de `@web/ui`, y `fudic g page roles`
  revienta igual **sin** `--layout`. Con la ruta relativa genera la página, con el `href` frágil
  y títulos como «Roles», corregidos a mano.
- **Y otra vez** con las dos páginas de Conectarlo de la sección MCP (`connect`, `connect/chat`), el
  2026-11-24: revienta con `--layout @web/ui/layouts/docs.fud`; con la ruta relativa, el `href`
  frágil y los títulos «Connect» y «Chat», corregidos a mano.
- **Y otra vez** el 2026-12-02 con `fudic g page docs/styles/brand` y `fudic g page docs/cli/guide`
  en `web/apps/site`, sin `--layout`: el mismo `ENOENT`. Se generaron en una app de prueba fuera
  del monorepo y se trajo el `.test.ts`; el `.fud` se escribió con el esqueleto de la web.
- **Y otra vez** con la app de Tutoriales, el 2026-11-25: dentro del monorepo,
  `fudic g app tutorials --uses ui --layout @web/ui/layouts/docs.fud --no-sw` termina con el mismo
  `ENOENT` sobre `examples\vista-errores\package.json`, incluso con `--dry-run`. Mismo rodeo que
  la del MCP (nº 5): se creó sobre una copia de `web/`, se trajo, `@fudic/*` a `workspace:*` y fuera
  `"locales"`. Su primera página, `fudic g page first-app`, revienta igual con el `href` de la
  librería; con la ruta relativa, el `href` frágil y el título «First-app», corregidos a mano.
- **Y otra vez** con los tutoriales de Sintaxis de plantilla (`fudic g page expressions`, `if-and-foreach`, `props`, `slots`, `snippets`, `attributes-and-classes`, `spread-and-rest`, `ref`, `raw`, `await`, `safe-urls` en
  `web/apps/tutorials`), el 2026-11-25: con la ruta relativa, el `href` frágil y el título
  «Expressions», «If-and-foreach», «Props», «Slots», «Snippets», «Attributes-and-classes», «Spread-and-rest», «Ref», «Raw», «Await» o «Safe-urls», corregidos a mano: los once de la categoría.
- **Y otra vez** con los cuatro tutoriales de Eventos (`events`, `delegation`, `event-bus`,
  `route-events`), el 2026-11-25: con la ruta relativa, el `href` frágil y los títulos «Events»,
  «Delegation», «Event-bus» y «Route-events», corregidos a mano.
- **Y otra vez** con los siete tutoriales de Reactividad (`signals`, `signal-store`, `signal-props`,
  `route-signals`, `lifecycle`, `hydration`, `client-components`), el 2026-11-25: el `href` frágil
  y títulos como «Signal-store» o «Client-components», corregidos a mano.
- **Y otra vez** con los tutoriales de Estilos (`scoped-styles`, `global-styles`, `style-guide`), el
  2026-11-25: el `href` frágil y los títulos «Scoped-styles», «Global-styles» y «Style-guide»,
  corregidos a mano: los tres de la categoría.
- **Y otra vez** con los tutoriales de Formularios (`first-form`, `validation`, `submitting`,
  `file-upload`, `form-events`, `form-control`, `custom-rules`), el 2026-11-25: el `href` frágil y
  los títulos «First-form», «Validation», «Submitting», «File-upload», «Form-events»,
  «Form-control» y «Custom-rules», corregidos a mano: los siete de la categoría.
- **Y otra vez** con los tutoriales de Rutas y layouts (`pages-and-layout`, `dynamic-routes`), el
  2026-11-26: el `href` frágil y los títulos «Pages-and-layout», «Dynamic-routes», «Error-page»,
  «Route-data», «Alternate-layouts», «Slow-pages», «Page-maps» y
  «Early-hints», corregidos a mano: los ocho de la categoría.
- **Y otra vez** con los tutoriales de Servidor (`server-functions`, `task`, `json-api`,
  `server-types`, `middlewares`, `pipes`, `session`, `live-search`, `production-server`), el
  2026-11-26: el `href` frágil y los títulos «Server-functions», «Task», «Json-api»,
  «Server-types», «Middlewares», «Pipes», «Session», «Live-search» y «Production-server»,
  corregidos a mano: los nueve de la categoría.
- **Y otra vez** con los tutoriales de Inyección de dependencias (`services`, `providers`,
  `server-di`), el 2026-11-26: el `href` frágil y los títulos «Services», «Providers» y
  «Server-di», corregidos a mano: los tres de la categoría.
- **Y otra vez** con los tutoriales de Internacionalización (`two-languages`, `localized-urls`,
  `plurals-and-formats`), el 2026-11-26: el `href` frágil y los títulos «Two-languages»,
  «Localized-urls» y «Plurals-and-formats», corregidos a mano: los tres de la categoría.
- **Y otra vez** con los tutoriales de Service worker (`service-worker`, `offline`, `isomorphic`), el
  2026-11-26: el `href` frágil y los títulos «Service-worker», «Offline» e «Isomorphic», corregidos a
  mano: los tres de la categoría.
- **Y otra vez** con las cinco páginas de Vienes de otro framework (`docs/coming-from`,
  `docs/coming-from/react`, `angular`, `vue` y `web-components`), el 2026-11-26: sin `--layout`
  revienta con el mismo `ENOENT`; con la ruta relativa, el `href` frágil y títulos como
  «Web-components», corregidos a mano.
- **Y otra vez** con los tutoriales de Seguridad (`security-headers`, `observatory`, `csp`,
  `trusted-types`), el 2026-11-26: el `href` frágil y los títulos «Security-headers»,
  «Observatory», «Csp» y «Trusted-types», corregidos a mano: los cuatro de la categoría.
- **Y otra vez** con los tutoriales de Rendimiento (`caching`, `lighthouse`), el 2026-11-26: el
  `href` frágil y los títulos «Caching» y «Lighthouse», corregidos a mano: los dos de la categoría.
- **Y otra vez** con los tutoriales de Proyecto y build (`baseline`, `workspace`), el 2026-11-26: el `href`
  frágil y los títulos «Baseline» y «Workspace», corregidos a mano: los dos de la categoría.
- **Y otra vez** con el tutorial de Agentes (`mcp`), el 2026-11-26: el `href` frágil y el título
  «Mcp», corregidos a mano.
- **Y otra vez** con los tutoriales de Tests, el 2026-11-26: el `href` frágil y el título de cada
  página, corregidos a mano.
- **De paso.** El `<title>` y el `<h1>` generados dicen «Getting-started»: la CLI pone en mayúscula
  la primera letra del segmento, pero deja el guion.
- **Resuelto el 2026-12-02.** Una carpeta del workspace sin `package.json` ya no tumba el comando: se nombra por su carpeta. Un layout de otro paquete dado por ruta se enlaza por el `href` de la librería (`@web/ui/layouts/docs.fud`) cuando sus `exports` lo publican, y el título de «getting-started» es «Getting started».

## 7. No hay generador para la hoja de estilos de un layout

- **Qué pasó.** El light DOM de un layout (cabecera, columnas, pie) se estiliza con una hoja que el
  layout enlaza (`<link rel="stylesheet" href="../styles/docs.css">`). `fudic g style` no sirve
  para eso: escribe una hoja de `globalStyles`, que se adopta dentro de los shadow roots.
- **Cómo se resolvió.** `web/libs/ui/src/styles/docs.css` se escribió a mano, y el enlace también.
- **Qué debería hacer.** Que `fudic g layout` cree su hoja y la enlace, o que `fudic g style`
  tenga una opción para una hoja de página.
- **Vuelto a comprobar (portada), el 2026-11-24.** `fudic g layout home --project ui` crea el
  layout sin hoja; `web/libs/ui/src/styles/home.css` y su enlace se escribieron a mano.
- **Resuelto el 2026-12-02.** `fudic g layout <n>` crea `src/styles/<n>.css` (la de `_layout` es `layout.css`) y la enlaza en el `<head>`, antes del marcador `fudic:css`; `--no-style` la omite.

## 8. `fudic preview` en una app sirve todas las del monorepo — Resuelto el 2026-11-27

- **Qué pasó.** Su ayuda dice «In an app, that app alone». Desde `web/apps/site`, `fudic preview`
  intentó servir todas las apps del `pnpm-workspace.yaml` de la raíz y terminó con un
  `FUD0454` por cada una sin compilar (`project`, `render-project`, `vista-errores`…).
- **Cómo se resolvió.** `fudic preview --project site`. Funciona porque solo hay un proyecto
  `site` en todo el repo (ver el nº 5).
- **Qué debería hacer.** Lo que dice su ayuda: dentro de una app, solo esa app. Es la misma causa
  que el nº 2 y el nº 5.
- **Vuelto a comprobar (capítulo 13, Pruebas), el 2026-11-23.** `fudic dev` hace lo mismo: desde
  `web/apps/site` arrancó las 18 apps del repo («fudic dev — 18 apps on one port»), y la web no
  respondía en `/docs/…`. Con `--project site`, una sola.
- **Vuelto a comprobar (Tutoriales), el 2026-11-25.** Un proyecto de `fudic new` metido un momento
  en `examples/` para instalarlo con el workspace: `fudic dev` arrancó las 21 apps del repo. Para
  copiar en el tutorial la salida que ve un usuario («fudic dev — 1 app on one port»), se ejecutó
  fuera del repo, con su `node_modules` enlazado.
- **Resuelto el 2026-11-27.** En un workspace, `fudic dev` y `fudic preview` sirven la app en la
  que se ejecutan, o todas las que hay bajo la carpeta (`appsToServe`, en
  `packages/cli/src/serve/apps.ts`). `web/package.json` tiene ahora `build`
  (`pnpm --filter "./apps/*" build`), así que desde `web/` o `web/apps`, `pnpm build` construye
  las tres apps (3 de 46 proyectos) y `pnpm preview` las sirve en un solo puerto: `site` en `/`,
  `mcp` en `/mcp/` y `tutorials` en `/tutorials/`, comprobado con las tres respondiendo `200`.

## 9. `fudic new` escribe un `assets.headers` que deja sin caché lo que emite Fudic

- **Qué pasó.** La plantilla solo da caché larga a `/assets/**`; el runtime (`/_fudic/**`) y el
  coordinador de cada ruta (`/fudic-main-*.js`) salen con `no-cache`. Detalle completo, con los
  problemas del formato y un falso `FUD1552`, en el nº 5 de
  [hallazgos-fudic.md](hallazgos-fudic.md).
- **Cómo se resolvió.** Tres bloques a mano en `web/apps/site/assets.headers`.
- **Qué debería hacer.** Que la app nazca con esos tres patrones en la plantilla, o que Fudic se
  encargue de la caché de sus propios ficheros y la plantilla no tenga que nombrarlos.
- **Vuelto a comprobar (tutorial `caching`), el 2026-11-26.** Sigue igual en una app recién
  creada: con `curl -sI` sobre `fudic preview`, `/assets/guide-…css` sale con `immutable` y
  `/fudic-boot-321ca934.js`, con hash, con `no-cache`. El tutorial añade a mano el bloque de
  `/fudic-boot-*.js`, y deja fuera `/_fudic/**` por el falso `FUD1552`.
- **Resuelto el 2026-12-01.** Con el 5: la plantilla nace con los cuatro patrones en un solo bloque, y además con `nosniff` en `/**` (nº 95 de hallazgos-fudic).

## 10. No hay generador para una hoja que los componentes eligen (`styles`)

- **Qué pasó.** Al documentar las hojas compartidas (capítulo 4). `fudic g style <n>` crea la hoja
  y la añade a `globalStyles`, que adoptan **todos** los componentes. Para una hoja de `styles`,
  la que cada componente elige en `shadowrootadoptedstylesheets` (como `panel` en
  `examples/basic`), no hay comando: hay que crear el fichero y escribir la entrada de
  `fudic.json` a mano.
- **Cómo se resolvió.** La documentación enseña `fudic g style` solo para `globalStyles`; `styles`,
  editando `fudic.json`.
- **Qué debería hacer.** Una opción de `fudic g style` (`--chosen`, o similar) que la declare en
  `styles`. Junto con el nº 7 (la hoja de un layout), que un solo comando cubra los tres sitios
  donde puede ir una hoja.
- **Resuelto el 2026-12-02.** `fudic g style <n> --chosen` escribe la hoja y la declara en `styles`; el informe dice cómo la adopta un componente (`shadowrootadoptedstylesheets="<n>"`). Un nombre que ya está en `globalStyles` o en `styles` es `FUD0456`.


## 11. No hay `fudic build`

- **Qué pasó.** Al documentar el servidor (capítulo 5). La CLI tiene `fudic dev`, `fudic preview`,
  `fudic test` y `fudic spec`, pero no `build`. La ayuda de `preview` dice «Build first with pnpm
  build», y lo que corre es el `vite build` de cada app.
- **Cómo se resolvió en la web.** «El servidor» dice que el build lo hace Vite, con el script
  `build` de la app.
- **Qué debería hacer.** Un `fudic build` que construya las apps del workspace, o de una con
  `--project`, igual que `dev` y `preview` las sirven. Así el ciclo entero se hace con la CLI.
- **Vuelto a comprobar el 2026-12-02.** Además de construir con la CLI, un `fudic build` es lo que quita la pila de Rolldown y Vite que sigue a un error del build (el «de paso» del 95 y el `FUD1027` del CLI-30): `vite build` la imprime siempre, y el plugin no puede evitarlo.
- **Resuelto el 2026-12-02.** Decidido con Pedro: hay `fudic build`. Construye la app en la que estás, la que nombra `--project` o, desde la raíz, todas las del workspace, una detrás de otra, como `fudic test`. Con el `vite build` de serie lo hace por la API de Vite: el mismo `dist` y el mismo servidor, y tras un error solo el diagnóstico, sin la pila. Una librería no tiene nada que construir y lo dice.

## 12. No hay generador para un middleware ni para una regla

- **Qué pasó.** Al documentar el `.fudapi` (capítulo 5). Existen `fudic g api`, `g form` y
  `g pipe`. Un middleware (su `.fudapi` y sus dos mitades, en `src/server` y `src/browser`) y una
  regla (su `.fudapi` y su `check` en la carpeta que toca según `runs`) se escriben a mano.
- **Cómo se resolvió en la web.** La documentación lo dice: se escriben a mano.
- **Qué debería hacer.** `fudic g middleware <n> [--client] [--server]` y
  `fudic g rule <n> --runs both|server|remote`, que escriban la declaración y su implementación
  vacía en su sitio, como `g pipe`.
- **Vuelto a comprobar (tutorial `custom-rules`), el 2026-11-25.** Sigue igual: el tutorial crea a
  mano `src/rules/aliases.fudapi` y `src/server/rules.ts`.
- **Resuelto el 2026-12-02.** `fudic g middleware <n> [--client] [--server]` escribe `src/middlewares/<n>.fudapi` y cada mitad en `src/server/middlewares/` o `src/browser/middlewares/` (sin opciones, la de servidor). `fudic g rule <n> [--runs both|server|remote]` escribe `src/rules/<n>.fudapi` y su `check` en `src/browser/rules/` (`both`) o en `src/server/rules/`. Los dos añaden el módulo que necesitan; en una librería responden `FUD1241`, como `g api`.

## 13. La ayuda general no lista `generate pipe` ni `check`

- **Qué pasó.** `generate pipe` está en `packages/cli/src/help/commands.ts:248`, pero no en la ayuda
  general (`help/general.ts`). `run.ts:306` tiene un comando `check` que ninguna ayuda menciona.
- **Qué debería hacer.** Que la ayuda general liste todos los comandos que existen.
- **Vuelto a comprobar (Herramientas), el 2026-11-23.** Sigue sin `generate pipe`. Además, la línea
  de `fmt` dice «format .fud and .fudspec files», y `fudic fmt` formatea también los `.fudapi`
  (su propia ayuda sí lo dice).
- **Resuelto el 2026-12-02.** La ayuda general lista `generate pipe`, y `fmt` nombra los `.fudapi`. El `check` de `run.ts` no es un comando: es el plan de `fudic test` y `fudic spec`.

## 14. Los diagnósticos enlazan a `http://localhost:8080/diagnostic`

- **Qué pasó.** Al documentar la CLI. Cada error de la CLI, y cada aviso del build, termina con un
  enlace como `http://localhost:8080/diagnostic#FUD0443`. La dirección sale de `fudic.docs` en el
  `package.json` de `@fudic/diagnostics` (`packages/diagnostics/src/docs.ts`), y la versión
  publicada lleva la de desarrollo.
- **Cómo se resolvió en la web.** Las salidas citadas en la documentación no copian esa línea.
- **Qué debería hacer.** Publicar con la dirección pública del catálogo de diagnósticos, o no
  imprimir el enlace mientras no exista.
- **Resuelto (Referencia), el 2026-11-23.** `fudic.docs` es `https://fudic.dev/docs/reference/diagnostics`
  y `docsUrl()` pone el código en la ruta (`…/diagnostics/FUD0443`): la página se pinta en el
  servidor y un ancla no le llegaría.

## 15. `fudic --version` enseña la ayuda entera

- **Qué pasó.** No hay `--version` ni `-v`: `fudic --version` imprime la ayuda general, con la
  versión en la primera línea, y sale con 0.
- **Cómo se resolvió en la web.** La documentación no lo menciona.
- **Qué debería hacer.** `fudic --version` y `fudic -v` imprimen solo la versión, como cualquier CLI.
- **Resuelto el 2026-12-02.** `fudic --version` y `fudic -v` escriben solo la versión y salen con 0; la ayuda general lo dice en su última línea.

## 16. `fudic g api` sobre un fichero que no existe dice que no es una ruta

- **Qué pasó.** `fudic g api src/routes/about.fud` con `about.fud` sin crear responde
  `FUD1240: src/routes/about.fud is not a route or a component: only they have a server`. Lo es; lo
  que pasa es que no existe.
- **Cómo se resolvió en la web.** El ejemplo se ejecutó con la página ya creada.
- **Qué debería hacer.** Decir que el fichero no existe, y cómo crearlo (`fudic g page about`).
- **Resuelto el 2026-12-02.** Sobre un fichero que no existe, `FUD1240` dice que no existe y el comando que lo crea («create it first with fudic g page about»).

## 17. `--force --dry-run` sobre un fichero idéntico enseña un cambio vacío

- **Qué pasó.** `fudic g page about --force --dry-run` con la página recién generada lista
  `modify src/routes/about.fud` y `modify src/routes/about.test.ts`, cada uno con una cabecera de
  diff (`@@ line 9 @@`) y ninguna línea debajo.
- **Vuelto a comprobar** el 2026-12-02 con `fudic guide eject input --force --dry-run` sobre una
  pieza ya copiada e idéntica: `modify src/guide/input.css` con `@@ line 47 @@` y nada debajo.
- **Qué debería hacer.** No listar como cambio un fichero que queda igual.
- **Resuelto el 2026-12-02.** Un fichero que quedaría igual sale del plan: `--force --dry-run` no lo lista ni enseña su diff.

## 18. `fudic accept --dry-run` dice `(in )`

- **Qué pasó.** Desde la raíz del proyecto, dentro de un repo git, la línea de la etiqueta sale como
  `run git tag accepted/shop-cart/2026-11-23 (in )`: la carpeta vacía. El resto de comandos dicen
  `(in .)`.
- **Cómo se resolvió en la web.** La página de `fudic accept` no cita la salida; lo dice en prosa.
- **Qué debería hacer.** `(in .)`, como los demás.
- **Resuelto el 2026-12-02.** La carpeta del proyecto en el que estás es `.`: `(in .)`, como los demás.

## 19. `fudic g api` añade `@fudic/http` con versión fija dentro de un workspace

- **Qué pasó.** En `web/apps/site`, `fudic g api src/routes/docs/reference/diagnostics.fud`
  (2026-11-23) añadió `"@fudic/http": "0.0.1"` al `package.json`, al principio de
  `dependencies` y no en orden. El resto de dependencias `@fudic/*` del proyecto son
  `workspace:*`: con `0.0.1` pnpm la busca en el registry, la misma situación del hallazgo 2.
- **Cómo se resolvió.** Se cambió a mano por `workspace:*`, en su sitio por orden alfabético.
- **Qué debería hacer.** Escribir la dependencia como las demás `@fudic/*` del proyecto
  (`workspace:*` dentro de un workspace) y en orden.
- **Resuelto el 2026-12-02.** Un módulo de Fudic se añade con la versión que el proyecto da a sus otros `@fudic/*` (`workspace:*` dentro de un workspace) y en su sitio por orden alfabético.

## 20. `fudic new` solo configura el MCP para Claude Code, y `AGENTS.md` habla del túnel

- **Qué pasó.** Al escribir «Desde un agente» de la sección MCP (2026-11-24), con un proyecto
  recién creado con `fudic new tienda`. La CLI deja `.mcp.json` (`mcpServers`), que lee Claude
  Code y, con un ajuste experimental, Copilot en VS Code. Cursor (`.cursor/mcp.json`), Antigravity
  (`.agents/mcp_config.json`), Windsurf (`.devin/mcp_config.json`), Codex (`.codex/config.toml`) y
  Gemini CLI (`.gemini/settings.json`) leen otro fichero, y el agente no encuentra el servidor.
  Además, `AGENTS.md` (`packages/cli/templates/agent/AGENTS.md.tmpl`) dice «To use it from a chat,
  run `pnpm exec fudic-mcp --http --tunnel`»: es lo que leen todos los agentes, y les cuenta cómo
  abrir el proyecto a internet.
- **Cómo se resolvió en la web.** La página da el fichero de cada entorno, comprobado contra su
  documentación oficial, y no menciona la línea del túnel.
- **Qué debería hacer.** Una opción de `fudic new` (o un `fudic add agent <entorno>`) que escriba
  el fichero del agente que se usa. Y quitar de `AGENTS.md` la línea del chat: lo hace quien
  conecta el chat, no el agente.
- **Resuelto en parte (Lo que genera la CLI), el 2026-11-24.** Pedro decidió quitar la línea del
  chat: `AGENTS.md.tmpl` tiene dos líneas, y con él el snapshot de `new-compat` y el `AGENTS.md`
  de `web/`. `docs/sdd/SDD-77-mcp-desde-el-chat.md` §3.7 conserva las tres líneas, como registro
  de lo que se especificó. Sigue pendiente el fichero de cada agente.
- **Resuelto el 2026-12-03.** Pedro eligió el comando: `fudic add agent <agente>` escribe el fichero
  del MCP de `claude`, `vscode`, `cursor`, `windsurf`, `antigravity`, `gemini` o `codex` junto al
  `AGENTS.md`, conserva los demás servidores del fichero y pone en `AGENTS.md` los ficheros donde
  está configurado. Avisa de los agentes ya configurados (Claude Code, el de `fudic new`), y con
  `--only` quita el servidor de sus ficheros, y el `CLAUDE.md` de `fudic new`. Un agente que no
  conoce es `FUD0790`. La web lo cuenta en `cli/add`, en «Desde un agente» y en «El proyecto».

## 21. `fudic g component` no acepta el propósito que el MCP exige

- **Qué pasó.** Al crear `ui-nav` en `web/libs/ui` (2026-11-24), `fudic g c nav --purpose "…"`
  responde `unknown flag --purpose`. Desde el MCP, `fudic_generate` exige `purpose` en un
  componente y en una página, y lo apunta en la línea `started` del `.fudlog`. La CLI no tiene
  forma de darlo, así que una pieza creada a mano empieza su historial sin él.
- **Cómo se resolvió.** Se creó sin propósito: `fudic g c nav --slot`.
- **Qué debería hacer.** Aceptar `--purpose` en `g component` y `g page`, igual que el MCP.
- **Resuelto el 2026-12-02.** `g component` y `g page` aceptan `--purpose "<text>"`: el `.fudlog` de la pieza empieza con su línea `started`, con la persona de git, como la escribe el MCP. La salida dice dónde empieza su historia.

## 22. `g error-page --layout` resuelve la ruta de tres formas distintas

- **Qué pasó.** En `web/libs/ui` (2026-11-24), para crear la página de error compartida.
  Sin `--layout` responde `FUD1582` (busca `src/layouts/_layout.fud`). Con
  `--layout ./layouts/docs.fud` responde `FUD0449` «is not a layout (no doctype + @RenderBody())»,
  cuando lo que pasa es que el fichero no existe en esa ruta. Con `--layout layouts/docs.fud` lo
  toma por un paquete y revienta con el `ENOENT` del hallazgo 6. Solo
  `--layout src/layouts/docs.fud`, relativo a la carpeta de la librería, funciona, y el fichero
  generado escribe `./layouts/docs.fud`, relativo a `src/_error.fud`.
- **De paso.** Al terminar dice «Created src/_error.fud in » con el nombre del proyecto vacío, como
  el `(in )` del hallazgo 18.
- **Cómo se resolvió.** `fudic g error-page --layout src/layouts/docs.fud`.
- **Qué debería hacer.** Resolver `--layout` siempre igual y decirlo en la ayuda; ante un fichero
  que no existe, decir que no existe y no que no es un layout.
- **Vuelto a comprobar** en una app, con el tutorial `error-page` (2026-11-26): sin `--layout`
  funciona, pero sigue diciendo «Created src/routes/_error.fud in » con el hueco vacío, y su salida
  no tiene la forma `create  …` de los demás generadores.
- **Resuelto en parte el 2026-12-02.** «Created src/routes/_error.fud in my-app»: nombra el proyecto. Queda resolver `--layout` siempre igual.
- **Resuelto el 2026-12-02.** `--layout` se lee siempre desde la carpeta donde se ejecuta el comando, y la ayuda de `g page` y `g error-page` lo dice. Si no hay fichero en esa ruta ni librería que publique ese `href`, `FUD0449` dice «no such file» en vez de «is not a layout».

## 23. La guía de `fudic new` trae una fuente de 344 KB, y su cursiva de 379 KB — Resuelto el 2026-12-02

- **Qué pasó.** Lo vio Pedro al medir con Lighthouse (2026-11-25): la guía que crea la CLI
  (`packages/cli/templates/guide/`) carga `InterVariable.woff2`, de 352.240 bytes, y
  `InterVariable-Italic.woff2`, de 387.976, desde `tokens.css`. Con una fuente así, ninguna app
  recién creada saca 100 en rendimiento móvil: en esta web, cuatro fuentes que sumaban 192 KB ya
  dejaban la página en 92 (hallazgo 4 del framework, `notas-lanzamiento.md` §4).
- **Por qué.** Son las fuentes variables completas de Inter, con todos los pesos y todos los
  alfabetos, sin recortar.
- **Cómo se resolvió en la web.** La guía de la web usa una sola fuente, Inter Tight, recortada a
  pesos 400–600 y a Latin-1 (23 KB), y precargada; el manual se cambió para usar esa fuente web.
- **Qué debería hacer.** Que la plantilla traiga la fuente ya recortada (pesos y `unicode-range`)
  y sin la cursiva, o directamente la fuente del sistema, y que el recorte con fontTools que
  documenta `packages/guide/README.md` sea parte de la CLI.
- **Vuelto a comprobar (tutorial `lighthouse`), el 2026-11-26**, con la CLI de Lighthouse 12.8.2
  sobre `fudic preview`. La app recién creada, con solo su `<h1>`, saca 100 en rendimiento móvil (de
  cinco pasadas, alguna da 89–91); con una imagen y un párrafo, 90 en todas, con el primer pintado en
  2,8 s. Quitando los dos `@font-face`, `"Inter"` y `fonts/`, 100 en todas (0,9 s). La frase de
  arriba, «ninguna app recién creada saca 100», vale en cuanto la página tiene texto.
- **Resuelto el 2026-12-02.** `@fudic/guide` ya no trae la fuente: `fudic new` escribe la marca en `src/brand/` con Inter Tight recortada (unos 23 KB, sin cursiva) y su licencia, y el layout la enlaza. Quitarla es borrar `fonts.css`, `fonts/` y sus dos líneas (SDD-89).

## 24. `fudic g api` instala una dependencia sin decirlo

- **Qué pasó.** Escribiendo el tutorial `await` (2026-11-25), en una app recién creada,
  `fudic g api src/routes/index.fud` escribe `modify  package.json` (añade `"@fudic/http":
  "0.0.1"`) y termina. No dice que falta `pnpm install`, y el manejador que se escribe después
  importa de `@fudic/http`.
- **Cómo se resolvió.** El tutorial pone `pnpm install` justo después de `fudic g api`.
- **Qué debería hacer.** Instalarla, como hace `fudic new` salvo con `--no-install`, o al menos
  terminar con un `Next  pnpm install`.
- **Y otra vez** con `fudic g page blog/:slug --server`, en el tutorial `dynamic-routes`
  (2026-11-26), con una diferencia: aquí la CLI **sí instala** `@fudic/http` (aparece en
  `node_modules` sin hacer nada más), pero su salida acaba en `modify  package.json` y no lo
  dice. La página de la Documentación (`/docs/cli/generate/page`) enseña la línea
  `run     pnpm install (in .)`, que la CLI no escribe. El tutorial no pide `pnpm install`.
  Queda por comprobar si `g api` también instala en silencio.
- **Comprobado (tutoriales de Servidor), el 2026-11-26: `g api` también instala en silencio.**
  En una app recién creada, tras `fudic g api src/routes/index.fud`, `@fudic/http` ya está en
  `node_modules` (antes no). Es el comando `installFor` de `plans/api.ts`, que corre sin imprimir
  nada. Lo de arriba de este hallazgo («no dice que falta `pnpm install`») era una lectura
  equivocada: sí instala, solo que no lo dice. El tutorial `await` (`await.fud:70` y `:78`) pide
  un `pnpm install` que sobra, y dice que lo instala él; `server-functions` ya no lo pide.
  **Qué debería hacer:** escribir la línea `run     pnpm install (in .)` que enseña la
  Documentación.
- **Resuelto el 2026-12-02.** Cuando un comando instala, su salida termina con `run     pnpm install (in .)`, como enseña la Documentación.

## 25. `fudic g style` deja la hoja en la raíz del proyecto

- **Qué pasó.** Escribiendo el tutorial `global-styles` (2026-11-25), en una app recién creada,
  `fudic g style theme` escribe `theme.css` junto a `package.json`, y en `fudic.json`
  `"theme": "theme.css"`. El resto del CSS de la app vive en `src/` (la guía, en `src/guide/`), y
  la Documentación pone las hojas compartidas en `src/styles/`. Termina con «Created theme.css in »,
  con el nombre del proyecto vacío, como el `(in )` del nº 18 y el nº 22.
- **Cómo se resolvió.** El tutorial deja `theme.css` donde la pone la CLI.
- **Qué debería hacer.** Crearla en `src/styles/` (o junto a la guía), y nombrar el proyecto en el
  mensaje.
- **Resuelto el 2026-12-02.** La hoja va a `src/styles/<name>.css` y el mensaje nombra el proyecto («Created src/styles/theme.css in my-app»). En una librería que ya publica `src`, `files` no cambia.

## 26. `fudic g form` no añade `@fudic/http`, y el formulario revienta en `fudic dev`

- **Qué pasó.** Escribiendo el tutorial `first-form` (2026-11-25), en una app recién creada,
  `fudic g form contact` añade `@fudic/forms` («Added @fudic/forms 0.0.1 to my-app»). En cuanto
  una página enlaza el `.fudapi` del formulario, el módulo que genera Fudic para el navegador
  importa `@fudic/http/contract`, y `fudic dev` responde `500`: «Failed to resolve import
  "@fudic/http/contract" from "fudic-root.browser.js"». La página se ve, pero no se hidrata y el
  formulario no valida. `fudic add forms` añade lo mismo y falla igual.
- **Cómo se resolvió.** El tutorial pide `pnpm add @fudic/http@0.0.1` justo después de
  `fudic g form`. `fudic add http` también lo instala, pero crea además `src/http.fudapi`, una
  cadena que el tutorial no necesita.
- **Qué debería hacer.** Que `g form` y `add forms` añadan también `@fudic/http`, o que
  `@fudic/forms` la declare como dependencia.
- **Y otra vez** con el tutorial `form-tests`, el 2026-11-26, y peor: nada más ejecutar
  `fudic g form signup`, sin ninguna página que lo use, `fudic test` falla en todos los ficheros del
  proyecto con «Cannot find package '@fudic/http/contract' imported from fudic-root.server.js». El
  tutorial pide `pnpm add @fudic/http@0.0.1` justo después, como `first-form`.
- **Decidido el 2026-12-01.** `g form` y `add forms` añaden también `@fudic/http`. Que `@fudic/forms` la declare no vale: `@fudic/http` ya depende de `@fudic/forms` y sería un ciclo.
- **Resuelto el 2026-12-02.** `g form` y `add forms` añaden `@fudic/forms` y `@fudic/http` en una sola edición del `package.json`, y lo dicen.

## 27. `fudic preview` no puede enseñar las early hints, y se cuelga si la app sirve HTTPS

- **Qué pasó.** Escribiendo el tutorial `early-hints` (2026-11-26). El `103` solo sale por HTTP/2
  (`wantsEarlyHints` de `@fudic/server`), y el puerto único de `fudic preview` es un proxy de
  `node:http` (`packages/cli/src/serve/proxy.ts`), HTTP/1.1. Con `@vitejs/plugin-basic-ssl` en
  `vite.config.ts`, la preview de Vite que hay detrás arranca en HTTPS (en un puerto como 61488) y
  `fudic preview` se queda en «my-app   starting» sin abrir el 4173 ni decir nada, hasta Ctrl+C.
- **Cómo se resolvió en el tutorial.** `pnpm preview` (`vite preview`, que con HTTPS sirve HTTP/2)
  para el paso del `103`; `fudic preview` solo para la cabecera `Link`.
- **Qué debería hacer.** Que `fudic preview` (y `fudic dev`) acepten HTTPS y sirvan HTTP/2 en su
  puerto, con `--https` o leyendo `preview.https` de Vite; o, como mínimo, que detecte un backend en
  HTTPS y lo diga en vez de quedarse esperando.
- **Resuelto el 2026-12-09 (SDD-90).** `fudic dev --https` y `fudic preview --https` sirven en HTTPS y HTTP/2 con el certificado de `fudic cert`, que se crea una vez por usuario y se hace de confianza con `fudic cert --trust`. Las apps de detrás siguen en HTTP, saben que el navegador va por HTTPS y por HTTP/2, y mandan HSTS y el `103`, que el proxy pasa al navegador. Comprobado en `web/apps` con Chrome, Firefox y Edge en Windows, y en Docker con Chromium, Firefox y `curl` en Linux.
- **Vuelto a comprobar (tutorial `early-hints` rehecho), el 2026-12-09.** `fudic preview --https`
  crea el certificado si no hay (con `FUD1601` si no es de confianza) y `curl --http2` con
  `sec-fetch-mode: navigate` recibe el `103` a los 4 ms y el `200` a los dos segundos. El tutorial
  ya no instala `@vitejs/plugin-basic-ssl` ni usa `pnpm preview`. Sin respaldo automático:
  `verify:tutorials` sirve sin `--https`.

## 28. `fudic dev` y `fudic preview` no pasan al servidor que el navegador canceló una llamada

- **Qué pasó.** Escribiendo el tutorial `live-search` (2026-11-26). Una tarea con fuente cancela la
  búsqueda anterior a cada tecla: el navegador aborta la petición (`net::ERR_ABORTED`). Un handler
  que escucha `ctx.signal.addEventListener('abort', …)` lo ve con `pnpm preview` (la preview de
  Vite: «cancelled "t"», «cancelled "te"»), pero no con `fudic dev` ni con `fudic preview`: el
  handler sigue hasta el final. `@fudic/server` aborta el signal cuando se cierra la respuesta
  (`toRequest` en `node/index.ts`); el proxy del puerto único (`packages/cli/src/serve/proxy.ts`)
  no cierra la petición de dentro cuando se va el navegador.
- **Cómo se resolvió en el tutorial.** El paso de la cancelación en el servidor usa `pnpm build` y
  `pnpm preview`.
- **Qué debería hacer.** Que el proxy aborte la petición al backend cuando el cliente cierra la
  suya, para que `ctx.signal` funcione igual que en producción.
- **Resuelto el 2026-12-02.** Cuando el navegador cierra la petición antes de recibir la respuesta entera, el proxy corta la suya con la app, y el `ctx.signal` del handler se aborta como en producción.

## 29. `fudic add i18n` deja el `lang="en"` del layout

- **Qué pasó.** Escribiendo el tutorial `two-languages` (2026-11-26): `fudic new my-app` escribe
  `<html lang="en">` en `src/layouts/_layout.fud`, y `fudic add i18n --locales en,es` no lo toca.
  Como lo que escribe el layout manda («Idiomas y URLs», `/docs/i18n/urls#lang`), `/es/` sale con
  el texto en español y `<html lang="en">`: el lector de pantalla lo lee con la voz inglesa.
- **Cómo se resolvió en el tutorial.** Un paso quita el `lang` del layout y enseña el antes y el
  después.
- **Qué debería hacer.** Que `fudic add i18n` quite el `lang` del layout de la app (o avise de que
  lo hay), igual que añade los idiomas a `fudic.json`.
- **Resuelto el 2026-12-02.** `add i18n --locales` quita el `lang` del `<html>` de los layouts de la app y lo dice; el build escribe el idioma de cada página.

## 30. `fudic add i18n` no escribe `site`, y el build falla después

- **Qué pasó.** Mismo tutorial. `fudic add i18n --locales en,es` escribe `"locales"` en
  `fudic.json`, pero no `"site"`, ni lo pide ni avisa de que falta. `fudic dev` funciona (toma el
  origen de cada petición), y el primer `pnpm build` se para con `FUD1027`, seguido de unas veinte
  líneas de pila de Vite y Rolldown que no aportan nada al mensaje.
- **Cómo se resolvió en el tutorial.** El último paso enseña el error y añade
  `"site": "https://example.com"` a mano.
- **Qué debería hacer.** Que `fudic add i18n` acepte `--site <url>`, o escriba
  `"site": "https://example.com"` y lo diga en su salida, para que la app construya desde el
  primer momento.
- **De paso.** `fudic add i18n` reescribe todo `fudic.json` con su propio formato: los objetos que
  `fudic new` deja en una línea (`"globalStyles": { "base": … }`, `"guide"`) pasan a ocupar cuatro.
- **La pila de `FUD1027`, 2026-12-02.** Es la de `vite build` (ver el «de paso» del 95 en `hallazgos-fudic.md`): el plugin no la puede quitar. Pasa al CLI-11, con un `fudic build` que diga el error sin pila. Queda aquí la parte de la CLI.
- **Resuelto el 2026-12-02.** `add i18n` acepta `--site <url>`; sin ella, si la app no tiene `site`, escribe `https://example.com` y avisa de cambiarlo. `fudic.json` conserva en una línea lo que estaba en una línea, y las listas nuevas van en una. La pila de `FUD1027` sigue en el CLI-11.

## 31. `fudic preview` anuncia un puerto que otro proceso ya tiene en IPv6

- **Qué pasó.** Escribiendo el tutorial `workspace` (2026-11-26), con una `vite preview` de otro
  proyecto escuchando en `[::1]:4173`: `fudic preview` arranca sin quejarse, escucha en `:::4173`
  y anuncia `http://localhost:4173/`. `localhost` resuelve antes a `::1`, así que `curl` y el
  navegador reciben la otra app. Por `127.0.0.1:4173` sí responde el workspace.
- **Cómo se resolvió en el tutorial.** Nada que cambiar: se comprobó por `127.0.0.1` y la otra
  preview no se tocó.
- **Qué debería hacer.** Comprobar el puerto en `localhost` como lo resolverá el navegador (IPv4 e
  IPv6), y pasar al siguiente libre o fallar con un mensaje, como hace Vite con `strictPort`.
- **Resuelto el 2026-12-02.** Antes de escuchar, comprueba el puerto en `::1` y en `127.0.0.1`. Si otro servidor lo tiene, sirve en el siguiente libre y lo dice («port 4173 is in use by another server: serving on 4174»), y el banner anuncia ese.
- **Vuelto a comprobar (tutoriales `hydration` y `page-maps` rehechos), el 2026-12-11: falla
  otra vez, con otro servidor escuchando en todas las direcciones.** Con un `fudic preview --https`
  de otra terminal en `0.0.0.0:4173` y `[::]:4173`, `fudic preview` dice `my-app   started in
  3.0 s` y termina con `error listen EADDRINUSE: address already in use :::4173`, sin pasar al
  4174 ni explicar qué ocupa el puerto. En Windows, la sonda de `inUse`
  (`packages/cli/src/serve/workspace.ts`) escucha en `::1` y en `127.0.0.1` con `exclusive: true`
  y no choca con quien escucha en el comodín, así que da el puerto por libre; el `listen` de
  verdad, en `::`, sí choca. `fudic dev` sí pasó al 5174 con un servidor de Vitest en el 5173.
- **Cómo se resolvió en los tutoriales.** No sale en ellos: es del montaje. Se sirvió con
  `--port 4183` y las páginas citan el 4173.
- **Qué debería hacer.** Probar también el comodín (`::` y `0.0.0.0`), o capturar el
  `EADDRINUSE` del `listen` y pasar al siguiente puerto, como promete el arreglo.
- **Resuelto otra vez el 2026-12-11.** El `listen` de verdad es la última palabra: si da
  `EADDRINUSE`, prueba el siguiente puerto. Con dos `fudic preview --port 4300`, el segundo dice
  «port 4300 is in use by another server: serving on 4301».

## 32. `fudic g showcase` en una app dice «Showcase of  in»

- **Qué pasó.** Escribiendo el tutorial `showcase` (2026-11-26), en una app de `fudic new`,
  `fudic g showcase` imprime `Showcase of  in src/routes/showcase/`, con el nombre vacío
  (`packages/cli/src/plans/showcase.ts:214`, `source.name`). En un workspace, el nombre es el de la
  librería; en una app sola no hay ninguno.
- **De paso.** La página de `/docs/cli/generate/showcase` decía «El comando se vuelve a ejecutar cada
  vez que cambia un fixture», que se lee como que lo hace solo. Con `fudic dev` en marcha, añadir un
  caso al fixture no cambia el showcase hasta ejecutar otra vez `fudic g showcase`. Corregida.
- **Qué debería hacer.** Escribir el nombre de la app, o quitar «of» cuando no hay librería.
- **Resuelto el 2026-12-02.** Nombra la app («Showcase of my-app in src/routes/showcase/»).

## 33. La página que crea `fudic new` es un «Home» vacío

- **Qué pasó.** Lo señaló Pedro (2026-11-27). La primera página de una app recién creada
  (`packages/cli/templates/route.fud`, desde `plans/scaffold.ts:230`) es un `<title>Home</title>`
  y un `<h1>Home</h1>`, sin nada más. Las CLI de los otros frameworks montan una página de
  bienvenida cuidada, con enlaces a la documentación y a los siguientes pasos. Lo primero que ve
  quien prueba Fudic es una página en blanco con una palabra, y la primera impresión es de
  inmadurez.
- **Cómo se resolvió en la web.** No aplica: la web reemplaza esa página.
- **Qué debería hacer.** Una página de bienvenida que enseñe lo que es Fudic y que mantenga el
  100 en las cuatro categorías de Lighthouse en móvil. Es la primera página que alguien medirá.
- **Resuelto el 2026-12-02.** `fudic new` escribe una página de bienvenida en inglés, con la marca
  de la web: el componente frente al HTML que llega, un contador `<prefijo>-counter` que se activa
  al primer clic, los siguientes pasos y los ficheros del proyecto. Solo la primera app (`fudic new`
  y `new --workspace --app`); `fudic g app` sigue con el `<h1>`, y `fudic new --bare` también.
  Lighthouse en móvil: 100 en las cuatro.

## 34. `fudic test` y `fudic spec` no ejecutan nada en una app con `pnpm-workspace.yaml`

- **Qué pasó.** Preparando el ejemplo de los arreglos del runtime (2026-12-01): una app sola, con
  un `pnpm-workspace.yaml` que solo trae `overrides`, y su script `"test": "vitest run"`.
  `npx fudic test` en su raíz dice «no project here has a "test" script — nothing to run», y
  `npx vitest run` pasa sus tres tests.
- **Por qué.** `planCheck` (`packages/cli/src/plans/check.ts:65`) trata la carpeta del
  `pnpm-workspace.yaml` como raíz de un monorepo y se salta el proyecto que vive en ella, porque
  da por hecho que su `test` es el propio `fudic test`. pnpm 11 guarda en ese fichero sus ajustes
  (`overrides`, `allowBuilds`, `catalog`…), así que una app sola lo puede tener sin ser un
  workspace con proyectos.
- **Qué debería hacer.** Saltarse la raíz solo cuando su script es el mismo `fudic test` (o
  `fudic spec`), o cuando el fichero declara `packages`; si no, ejecutarla como cualquier
  proyecto.
- **Resuelto el 2026-12-02.** Desde la raíz, un proyecto se salta solo si su script es el mismo `fudic test` (o `fudic spec`). Una app sola con un `pnpm-workspace.yaml` de ajustes ejecuta su `vitest run`.

## 35. Once tests de la suite de `@fudic/cli` fallan sin que nadie los haya tocado

- **Qué pasó.** Cerrando `testing` (2026-12-01), `pnpm --filter @fudic/cli coverage`: 16 fallos, de
  los que 11 fallan también solos (los otros cinco, `FUD0890`, `FUD0855`, `FUD0904`, `FUD0909` y
  `node-deps`, pasan solos: fallaban por la carga de otra suite a la vez). Ninguno toca lo que se
  cambió ese día:
  - `test/fixes-*.test.ts`, los pares roto/arreglado de cada código: no hay par en
    `packages/diagnostics/fixtures/` para `FUD0058`, `FUD0295`, `FUD1154`, `FUD1155`, `FUD1156` ni
    `FUD1445`; el arreglado de `FUD0096` y `FUD0097` da el aviso `FUD0295` («no component emits
    "cart-changed"»), y el de `FUD0991` da `FUD1445` (un `<h2>` en `app-card.fud`); el roto de
    `FUD0161` ya no da `FUD0161`.
  - `test/workspace/new-compat.test.ts`: la instantánea de `fudic new` no tiene lo que
    `fudic-globals.d.ts` ganó con los `emits` del bus (`FudicEmits`, `$onChild`…) ni el tipo nuevo
    de `$sty`.
- **Qué debería hacer.** Un par en `diagnostics/fixtures` por cada código nuevo, los pares de
  `FUD0096`, `FUD0097`, `FUD0991` y `FUD0161` al día con los avisos de ahora, y la instantánea
  regenerada después de mirar el diff.
- **Resuelto el 2026-12-02.** Pares nuevos para `FUD0058`, `FUD0295`, `FUD1154`, `FUD1155`,
  `FUD1156` y `FUD1445`. En los de `FUD0096` y `FUD0097`, el componente emite el evento que escucha;
  la tarjeta de `FUD0991` ya no lleva un `<h2>`, y el roto de `FUD0161` es un componente, porque un
  layout ya puede ejecutar un `<script>` en línea. La instantánea de `fudic new` ya estaba al día.
  Se arreglaron además dos tests que habían quedado atrás: el de `serve`, por el CLI-5 (el workspace
  tiene que listar `web/apps/*`), y el de `verify:generated`, que no tenía `g middleware` ni
  `g rule`. La suite de la CLI pasa entera, con su cobertura.

## 36. La ayuda de `fudic guide` y de `g guide` no está al día — Resuelto el 2026-12-02

- **Qué pasó.** Escribiendo la página de `fudic guide` (2026-12-02):
  - `fudic --help` lista `generate guide [name]  a copy of @fudic/guide, the style guide, to make your own`,
    pero `fudic g guide brand` responde que el comando no admite nombre, y ya no es una copia del
    paquete: es `fudic guide eject --all`.
  - `fudic guide --help` no lista `--force`, aunque `eject` lo acepta y el error de colisión
    (`FUD0443`) lo pide.
  - `FUD1444.md` dice que `fudic g guide` escribe una guía en una app suelta; hoy salta cuando el
    proyecto declara `guide.sheet`.
- **Cómo se resolvió en la web.** Las páginas cuentan lo que hace el código: `g guide` sin nombre y
  `--force` en la tabla de opciones de `fudic guide`.
- **Qué debería hacer.** `generate guide` sin `[name]` y con «every file of the guide, to change»;
  `--force` en la ayuda de `guide`; el texto de `FUD1444` al día.
- **Resuelto el 2026-12-02.** `fudic --help` dice `generate guide` sin nombre, como alias de `guide eject --all`; `fudic guide --help` lista `--force`; `FUD1444.md` explica que salta en un proyecto con `guide.sheet`.

## 37. `fudic g app` desde `web/apps/site` crea la app en el `apps/` de la raíz del repo

- **Qué pasó.** Arreglando el CLI-11 (2026-12-02): en este repo el workspace de pnpm es la raíz, y
  la web tiene sus apps y sus librerías más abajo (`web/apps/*`, `web/libs/*`), con su
  `tsconfig.base.json` y su scope `@web`. `fudic g app zz --dry-run` desde `web/apps/site` creaba
  `../../../apps/zz`: un `apps/` nuevo en la raíz, con el scope de la raíz (`@fudic/zz`) y un
  `tsconfig.json` que extendía el de la raíz. Lo mismo `g lib`.
- **Qué debería hacer.** Crear la app junto a las de la web.
- **Resuelto el 2026-12-02.** `g app` y `g lib` cuelgan la carpeta (`apps/`, `libs/` o la de
  `--dir`) de la más cercana a donde se ejecutan que ya la tiene, y toman de ahí el scope y el
  `tsconfig.base.json`; si no hay ninguna, de la raíz, como antes. El `pnpm install` sigue en la
  raíz del workspace.

## 38. `fudic new` escribe el Service Worker sin que nadie lo pida

- **Qué pasó.** Lo apunta Pedro el 2026-12-03, aunque ya lo tenía pensado: `fudic new` y
  `fudic g app` escriben `sw.json` y `sw.headers` salvo con `--no-sw`. El Service Worker es algo
  que se elige, no lo que trae toda app; y quien empieza sin él no tiene un comando para añadirlo,
  tiene que copiar los dos ficheros de otra app.
- **Qué debería hacer.** Al revés: sin Service Worker por defecto, y `--sw` para pedirlo. Para
  añadirlo después, `fudic generate sw`, que escribe `sw.json` y `sw.headers`. Si la app ya los
  tiene, un diagnóstico propio que lo diga, no el «el fichero ya existe» de siempre.
- **Dónde aparece.** `args.ts` (`--no-sw` en `new` y `g app`), `plans/scaffold.ts`, la ayuda, el
  `README.md` que escribe `fudic new`, el `noSw` de `fudic_new` y `fudic_generate` en el MCP, su
  guía (`overview`, `config`, `pages`), y en la web `cli/new`, `cli/generate/app`,
  `service-worker`, `configuration/sw-json`, `service-worker/headers` y los tutoriales
  `service-worker`, `offline` y `caching`.
- **Resuelto el 2026-12-03.** Una app nueva nace sin Service Worker; `--sw` en `fudic new` y en
  `fudic g app` lo pide. `fudic g sw` escribe `sw.json` y `sw.headers` con las mismas plantillas;
  si la app ya tiene los dos responde `FUD0789` (con `--force` los reescribe), si tiene uno escribe
  el otro, y en una librería `FUD0788`. El MCP pasa de `noSw` a `sw` y acepta `kind: "sw"`; la
  guía del MCP, la ayuda, el README generado y las páginas de la web lo cuentan así.

## 39. La página de bienvenida dejó en rojo cuatro tests de `@fudic/cli`

- **Qué pasó.** Al pasar la suite entera por el CLI-38 (2026-12-03): desde el CLI-33, la home de
  `fudic new` es la página de bienvenida, y la suite no lo sabía. `new-build.test.ts` y
  `workspace/e2e.test.ts` construyen la app sin `@fudic/core` en su `node_modules`, y el contador
  lo importa (`TS2307`); `new-build` seguía esperando `<title>Home</title>`; las dos plantillas
  traían comentarios de varias líneas, que `projects-that-test.test.ts` prohíbe en lo generado; y
  `error-page-render.test.ts` comparaba el `<head>` de la página de error con el de la home, que
  ahora trae su `<style>`.
- **Resuelto el 2026-12-03.** Los dos builds enlazan `@fudic/core` como haría `pnpm install`;
  `new-build` comprueba la página de bienvenida; cada comentario de las plantillas cabe en una
  línea; `error-page-render` crea la app con `--bare`.

## 40. Tres tests de `@fudic/cli` fallan si la carpeta se abre como `c:\`

- **Qué pasó.** VS Code abre el repo como `c:\…` y un terminal como `C:\…`. Desde `c:`,
  `bin.test.ts` falla porque Vitest carga `run.js` con un id y su `vi.mock` con otro; y
  `history.test.ts` y `discover.test.ts` comparan con `MemoryFs.realPath`, que escribe la unidad
  en mayúscula, rutas que el código deja como llegan.
- **Resuelto el 2026-12-03.** La raíz de Vitest es la ruta real de la carpeta
  (`realpathSync.native`); `RecordingRunner` anota la carpeta con la unidad en mayúscula, como
  `realPath`, y `discover.test.ts` compara las dos rutas como rutas reales.

## 41. Los tokens de la marca son una caja negra dentro de `@fudic/guide`

- **Qué pasó.** Lo apunta Pedro el 2026-12-03. Antes de empezar una app se fijan sus colores, su
  fuente y sus radios, y hoy no hay dónde verlos: viven en el `tokens.css` de `@fudic/guide`,
  dentro de `node_modules`. La única salida es `fudic guide eject tokens`, que copia el fichero
  entero y corta las mejoras: un token que la guía añada después ya no llega.
- **Qué debería hacer.** `fudic new` escribe `tokens.css` en la marca (`src/brand/`, o
  `libs/brand/src/` en un workspace) con las decisiones de marca y nada más: paleta, fuentes,
  radios y sombras, cada una con un comentario de dónde se usa y qué contraste tiene que cumplir.
  El layout lo enlaza detrás de `fonts.css`; como la guía va antes que las hojas del layout, pisa
  solo lo que nombra, y el resto sigue llegando de la guía.
- **Dónde aparece.** `templates/brand/`, `plans/brand.ts` (`brandHead`, los `exports` y el README
  de `libs/brand`), el `README.md` de `@fudic/guide`, y en la web las páginas de la guía de estilos
  y de `fudic new`.
- **Resuelto el 2026-12-03.** `fudic new` escribe `src/brand/tokens.css` (en un workspace,
  `libs/brand/src/tokens.css`, exportado) con la paleta, las fuentes, los radios y las sombras, con
  los valores de la guía y, al lado de cada uno, dónde se usa y qué contraste pide. El layout lo
  enlaza detrás de `fonts.css`, y en la hoja de la página va detrás de la guía: pisa solo lo que
  nombra. Lo cuentan el README de `@fudic/guide` y las páginas de la marca, la guía, `fudic new`,
  `g layout` y cómo llega el CSS.

## 42. La guía no tiene tamaños fluidos: ningún `clamp()`

- **Qué pasó.** Lo apunta Pedro el 2026-12-03: la escala de `tokens.css` es fija, y el `h1`
  mide 2,5rem igual en un móvil de 360 px que en una pantalla de 1440. No hay un `clamp()` ni en
  la guía ni en la web.
- **Qué debería hacer.** Los tamaños grandes (`--guide-text-xl`, `-2xl` y `-3xl`) crecen con el
  ancho entre un mínimo y el valor de hoy, con `rem` + `vw` para que el zoom siga funcionando, y
  un máximo que no pase de 2,5 veces el mínimo (WCAG 1.4.4). El texto de lectura se queda en
  1rem.
- **Dónde aparece.** `packages/guide/tokens.css`, y lo hereda todo lo que use la guía, la web
  incluida.
- **Resuelto el 2026-12-03.** `xl`, `2xl` y `3xl` son `clamp()` de `rem` + `vw`: 20, 24 y 32 px en
  un móvil de 360 px, y los 22, 28 y 40 px de antes desde 1200 px. Ninguno pasa de 1,25 veces su
  mínimo; el texto de lectura sigue en 1rem.

## 43. No hay forma de ver la guía de estilos de un proyecto

- **Qué pasó.** Lo apunta Pedro el 2026-12-03. Fuentes, favicon, colores y piezas están
  repartidos entre `@fudic/guide` y la marca, y nadie recuerda cómo queda el conjunto sin verlo.
  Cada equipo pone sus colores y su fuente antes de empezar, y lo ajusta mirando una página.
- **Qué debería hacer.** `fudic dev` sirve `/_guide`: una página de Fudic con el CSS real del
  proyecto que enseña cada color en claro y en oscuro con su contraste y si pasa AA, la escala
  tipográfica a tres anchos (el `clamp()` del CLI-42), espacios, radios, sombras, la fuente, el
  favicon a 16, 32 y 180 px, y cada pieza pintada con su origen (la guía, la marca o una copia
  extraída). Se recarga al guardar. La página es del paquete, no del proyecto: el usuario no la
  edita, y `fudic build` no la publica. `fudic guide show` arranca el servidor y abre `/_guide`.
- **Dónde aparece.** `@fudic/vite` (la ruta en dev), `@fudic/cli` (`fudic guide show`, la
  ayuda), y en la web las páginas de la guía de estilos y de `fudic guide`.
- **Resuelto el 2026-12-03.** En `fudic dev`, el plugin escribe la página en `.fudic/guide/` cada
  vez que lee las rutas y le da `/_guide`: la marca, sacada de los `<link>` del layout de la
  ruta raíz (vale en una app, en un workspace y con un layout de una librería); los tokens como
  los recibe la página, cada uno con su fichero; el contraste AA de cada pareja en los dos modos;
  la escala a 360, 768 y 1200 px; y cada pieza pintada con su origen. No lleva JavaScript. El
  build no la ve, y en dev tampoco el manifiesto ni el link pass. `fudic guide show` arranca
  `fudic dev` con el banner en `/_guide`, con `--project` y `--port`.

## 44. `fudic guide eject` no extrae nada en una app con `pnpm-workspace.yaml`

- **Qué pasó.** Al preparar el ejemplo del CLI-43 (2026-12-03): una app suelta con un
  `pnpm-workspace.yaml` que solo trae sus `overrides` (lo que pnpm 10 pide para ellos) se toma
  por un workspace, y `fudic guide eject button` responde `FUD1594`, «no library of this
  workspace declares "guide": { "pieces" }». Con `--project ej` extrae, y `fudic guide list`
  sin él lee la app bien. Es el mismo error que el CLI-34 con `fudic test` y `fudic spec`.
- **Qué debería hacer.** Un `pnpm-workspace.yaml` sin `packages` no hace un workspace: `eject`
  extrae en la app, como `list` la lee.
- **Dónde aparece.** `plans/guide-pieces.ts` (dónde extrae `eject`), y `plans/brand.ts`: por la
  misma razón, `fudic g layout` en esa app escribe un layout sin la marca, porque la busca en una
  librería del workspace y no en `src/brand/`.
- **Resuelto el 2026-12-03.** `workspaceOf` da la raíz de un workspace solo cuando su
  `pnpm-workspace.yaml` declara `packages`. Con él, `eject` extrae en la app y `g layout` enlaza
  `src/brand/`; un workspace de verdad sin librería de marca sigue pidiendo `--project`.

## 45. Lo que escribe `fudic new` no pasa `fudic fmt --check`

- **Qué pasó.** Rehaciendo el tutorial `editor` (2026-12-09). En una app recién creada con
  `fudic new my-app --bare`, desordenar `src/routes/index.fud` y ejecutar `fudic fmt` cambia
  también `src/layouts/_layout.fud`, que nadie ha tocado: parte en seis líneas el
  `<link rel="preload" … crossorigin>` de la fuente, que pasa de 100 columnas, y quita la línea en
  blanco antes de `<main>`. Sin tocar nada, `fudic fmt --check` falla en una app de `fudic new`
  (`would format  src/layouts/_layout.fud` y `src/routes/index.fud`, la bienvenida) y en un
  workspace de `fudic new --workspace --app shop` (los mismos dos de `apps/shop`). Quien ponga
  `fudic fmt --check` en su integración continua la tiene en rojo desde el primer commit.
- **Cómo se resolvió en el tutorial.** El paso 5 enseña las dos líneas `modify` y dice que el
  layout cambia porque `fudic new` lo escribe más largo de lo que admite el formateador.
- **Qué debería hacer.** Que las plantillas de `fudic new` (y de `g app`, `g layout`, `g page`…)
  salgan ya formateadas, y un test que pase `fudic fmt --check` sobre cada proyecto recién
  generado.
- **Resuelto el 2026-12-09.** Las plantillas salen como las deja el formateador: el
  `<link rel="preload">` de la fuente con un atributo por línea, sin la línea en blanco tras
  `<body>`, la página de error con `} else {` y la bienvenida con sus líneas largas ya partidas y
  la descripción de cada fichero en su propia línea, así que no dependen del largo del nombre.
  `test/generated-formatted.test.ts` ejecuta en memoria cada paso de `verify:generated` (salvo
  `g showcase`, que necesita la workbench instalada) y pide que `fudic fmt` no cambie nada en el
  workspace ni en la app. Al hacerlo salieron tres fallos de los formateadores, el 133, el 134 y el
  135. Como el preload ya ocupa varias líneas, quitar la fuente es borrar «sus dos enlaces» (el
  preload y el stylesheet), no «sus dos líneas»: lo dicen `fonts.css`, el README de la marca y
  «Marca» de la documentación.

## 46. `fudic fmt` formatea los ficheros de `.fudic/`

- **Qué pasó.** Mismo tutorial, con `fudic dev` arrancado antes: `fudic fmt` lista además
  `modify  .fudic/guide/_guide.fud` y `modify  .fudic/guide/_layout.fud`, la página `/_guide` que
  escribe el plugin (CLI-43). `.fudic/` es de Fudic y está en el `.gitignore` de la app; `node_modules`
  sí se lo salta.
- **Cómo se resolvió en el tutorial.** No sale: el tutorial no arranca `fudic dev`.
- **Qué debería hacer.** Saltarse `.fudic/`, como `node_modules`, o lo que ignore el
  `.gitignore`.
- **Resuelto el 2026-12-09.** `.fudic` está entre las carpetas en las que no entra ningún
  recorrido del proyecto (`SKIPPED`), así que tampoco cuenta para los tags ya usados ni para los
  layouts que se ofrecen a una página nueva.

## 47. `fudic spec` falla sin decir por qué cuando pnpm no puede instalar antes de ejecutar

- **Qué pasó.** Rehaciendo el tutorial `lifecycle` (2026-12-09). `fudic spec` lanza
  `pnpm --silent run spec`, y pnpm 11 comprueba antes las dependencias (`verifyDepsBeforeRun`):
  si el `pnpm-lock.yaml` no casa con el `package.json`, reinstala. Esa vez el registro de
  `@fudic` no respondía (`ECONNREFUSED`), y tras dos reintentos, unos 70 s, la reinstalación
  falló y dejó `node_modules` sin ningún `@fudic/*`. Lo único que dijo `fudic spec` fue
  `my-app  FAILED in 71.8 s`, el resumen y una línea de Windows, «No se ha encontrado el archivo
  por lotes». El error de pnpm (`GET … ECONNREFUSED`, `fetch failed`) no sale porque `--silent`
  lo calla. Lanzado a mano, `pnpm run spec` sí lo enseña.
- **Cómo se resolvió en el tutorial.** No sale en él: es del montaje (los `overrides` a los
  tarballs se quitan tras instalar). Se ejecutó con `pnpm_config_verify_deps_before_run=false`.
- **Qué debería hacer.** Que un fallo de pnpm antes de llegar al script se vea: sin `--silent`, o
  enseñando su salida de error cuando el script no llegó a arrancar.
- **Dónde aparece.** `plans/check.ts` (`['--silent', 'run', kind]`).
- **Resuelto el 2026-12-09.** `fudic test`, `fudic spec` y `fudic build` lanzan el script con
  `pnpm --silent --config.verify-deps-before-run=false run …`: pnpm ya no instala a escondidas antes
  de ejecutarlo. Si falta una dependencia, el error es el del propio script, entero, y no un
  `FAILED` mudo tras 70 s de reintentos.

## 48. `fudic add i18n` cambia la URL del test pero no su nombre

- **Qué pasó.** Rehaciendo el tutorial `two-languages` (2026-12-10): `fudic new my-app --bare` y
  `fudic add i18n --locales en,es`. El comando lleva el `visit('/')` del test de la portada a
  `visit('/en/')` y lo dice, pero el test se sigue llamando `answers /`. `fudic test` informa de
  que `/` responde, y lo que visita es `/en/`; `/` ya solo redirige. `fudic g page about`, en la
  misma app, escribe su test con nombre y URL de acuerdo (`answers /en/about`).
- **Cómo se resolvió en el tutorial.** No hace falta: el último paso de `two-languages` cambia ese
  test por uno por idioma. En `localized-urls` y `plurals-and-formats`, la solución también lo
  reescribe.
- **Qué debería hacer.** Cambiar la ruta también en el nombre del test cuando es la misma que la
  del `visit` (`answers /` → `answers /en/`).
- **Dónde aparece.** `plans/add.ts:130`, que solo reescribe la llamada `visit(…)`.
- **Resuelto el 2026-12-10.** `add i18n` cambia también la ruta en el nombre de un test que visita
  esa misma ruta: `answers /` pasa a `answers /en/`.

## 49. El test que genera `fudic g component` falla en cuanto el componente tiene una prop obligatoria

- **Qué pasó.** En la pasada final de `verify:tutorials` (2026-12-10), las soluciones de `props` y
  `spread-and-rest` fallan en `fudic test`: `mount(<myapp-alert>) needs the prop "text": pass it in
  props`. El test que escribe `fudic g component` monta el componente sin props, y el tutorial le
  añade después una prop obligatoria. Desde el arreglo del 140, `mount` la exige; antes el test
  pasaba sin darla. El fixture, que la CLI escribe a la vez, sí la tiene: el typecheck obliga a
  rellenar su caso `base`.
- **Qué debería hacer.** Montar con las props del caso `base` del fixture, para que una prop
  obligatoria se rellene en un solo sitio.
- **Resuelto el 2026-12-10.** Con fixture (todo `fudic g component` sin `--skip-spec`), el test
  generado importa el fixture y monta con `{ props: cases.base }`. Sin fixture, como antes. Las
  soluciones de `props` y `spread-and-rest` llevan el test nuevo.
