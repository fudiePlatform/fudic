# SDD-93 — Lo que carga una página: la librería una vez por versión, precargas que dicen lo mismo y el arranque en idle

> **Estado:** `Hecho` (2026-12-11) — [tareas](./SDD-93-Task.md).
> **Paquetes:** `@fudic/vite` · `@fudic/core` · `@fudic/transport` · `@fudic/compiler` · la web de
> fudic · `examples/workspace` · documentación y tutoriales cuya salida cambia
> **Depende de:** SDD-17 (warm), SDD-34 (hidratación al cargar), SDD-45 (el runtime publicado y su
> caché compartida), SDD-70 (páginas en partes), SDD-73 (el `103`), BUG-53 (el grafo de cada chunk)
> — todas en `Hecho`.
> **Rango de diagnósticos:** ninguno. Nada de lo que cambia puede romper un proyecto (§8.1).
> **Decisiones de gramática:** ninguna.
> **Origen:** conversación con Pedro del 2026-12-10, mirando lo que descarga la portada de
> `/tutorials` y comparando los `dist` de las tres apps de la web (§1.3).
>
> **Qué cambia en una frase.** Una librería de componentes se compila una vez por versión y la
> comparten todas las apps del origen, como el framework. El `103`, el `<head>` y `main.js` precargan
> lo mismo, sin repetir nada. Y el runtime no trabaja hasta que el navegador está en idle: la página
> ya está pintada y lo único que bloquea es el polyfill.

## 1. Contexto y objetivo

### 1.1. Lo que hay hoy

La portada de `/tutorials` solo hidrata un componente, `ui-theme`, y lo hidrata al cargar
(`fud-eager: ["ui-theme"]`). Para eso la página nombra sus ficheros en tres sitios, que escriben
tres partes del build sin mirarse entre sí:

| Dónde | Qué lleva | Quién lo escribe |
|---|---|---|
| `103` (`Link`) | la fuente, `main.js` y lo que `main.js` importa: `core/hydrate`, `core/registry`, `core/warm-preload`, `transport/urls` | `plugin.ts`, al escribir las pistas de cada ruta |
| `<head>` | esos cuatro, más `ui-theme` y sus 10 piezas (`dom/browser`, `dom/template`, `dom/trusted`, `core/effect`, `core/element`, `core/lifecycle`, `core/owner`, `core/signal`, `core/subscribe`, `core/tracking`), todos con `fetchpriority="low"` | el emit (`writeRuntimeTags`) y el token de lo que se hidrata al cargar |
| `main.js` | una tabla `{ "ui-theme": [las mismas 10 piezas] }` para el canal de warm | el coordinador, con el token del grafo |

Y la librería `@web/ui`, de la que sale `ui-theme`, se compila dentro de cada app:

```
/assets/h/ui-theme-c25d9253.js            site
/mcp/assets/h/ui-theme-ef0e1589.js        mcp
/tutorials/assets/h/ui-theme-afe3ad9e.js  tutorials
```

### 1.2. Lo que decidió la conversación

- **El warm es del viewport, no del gesto.** Un componente se precarga cuando su primera instancia
  entra en el viewport, en idle y con `modulepreload`: queda descargado y compilado, sin ejecutar.
  Al tocarlo solo falta ejecutarlo, y de ahí sale un INP ideal. Eso no cambia.
- **Los cuatro problemas son uno** (Pedro): todos responden a qué se publica, con qué nombre y
  quién lo comparte.
- **Un workspace puede tener apps con versiones distintas del framework.** Si dos apps usan la 1 y
  una la 2, salen dos compilaciones del framework y dos de cada librería, no tres. Cada app tiene
  su service worker.
- **El `low` en lo que importa `main` es ruido.** Chrome lo sube a `High` en cuanto `main` pide el
  fichero (comprobado por Pedro en DevTools).
- **Pintar primero y ejecutar en idle** (Pedro). Un módulo no bloquea el pintado: lo que bloquea es
  su ejecución. El runtime trabaja cuando el navegador está en idle, no antes. La página ya está
  pintada por el DSD y el polyfill es el único bloqueo que aceptamos.
- **Usar la parte de servidor de un componente fudic desde Astro, Next o Angular en SSR** queda
  como dirección futura, sin prioridad. Esta SDD no le cierra la puerta (§4.1).

### 1.3. Lo medido

En los `dist` de `web/apps/{site,mcp,tutorials}` del 2026-12-10:

- **El framework sale una vez.** Las tres apps escriben los mismos ficheros en las mismas URLs:
  `diff -r` entre sus `dist/_fudic` no da ninguna diferencia. Las tres carpetas
  (`0.0.1-46404705`, `0.0.1-b30f93a0`, `0.0.1-d11c6430`) son tres paquetes (`dom`, `transport`,
  `core`), no tres compilaciones.
- **La librería sale tres veces.** `ui-theme` tiene el mismo md5 en las tres apps
  (`2ef61add…`) y tres URLs, porque el nombre lleva el id de build de cada app. Igual con
  `ui-code`, `ui-nav` y `ui-toc`. Cada despliegue de una app vuelve a bajar toda la librería aunque
  no haya cambiado.
- **La tabla de `main.js` repite las piezas del runtime.** En la página que tiene `ui-code`,
  `ui-nav`, `ui-theme` y `ui-toc`, la misma lista de piezas sale cuatro veces.
- **La tabla de la portada no sirve para nada.** Solo lleva `ui-theme`, que se hidrata al cargar y
  cuyo fichero ya está en el `<head>`. El canal ve que el `<head>` lo precargó y no lo descarga dos
  veces, pero la tabla, `warm-preload.js` y su precarga en el `103` y el `<head>` sobran.
- **El `103` deja fuera lo que la página hidrata al cargar**: `ui-theme` y sus 10 piezas solo están
  en el `<head>`.
- **El `<head>` precarga `ui-theme` y no su subárbol.** La lista de lo que se hidrata al cargar es
  la de los tags marcados. Pero el runtime levanta el dueño más externo de cada instancia y, con
  él, todo su subárbol: esos chunks se descubren al hidratar.
- **El comentario que justificaba el `low`** (`parts.ts`: primer pintado de 1,37 s a 0,95 s,
  Lighthouse móvil) no se sostiene con lo de arriba. Lo que importa `main` sube a `High` de todos
  modos, y un módulo no bloquea el pintado.
- **El chunk de `ui-theme` se define a sí mismo** (`customElements.define('ui-theme', …)`) e
  importa las piezas por URL absoluta (`/_fudic/0.0.1-d11c6430/core/element.js`). Lo único que lo
  ata a una app es su nombre.

### 1.4. El objetivo

1. Una librería se compila una vez por versión de la librería y del framework, y la comparten las
   apps del origen, con service worker o sin él.
2. El `103`, el `<head>` y `main.js` salen de una sola cuenta: lo que la página necesita al cargar
   va en el `103` y en el `<head>`, y lo que se adelanta por el viewport va en la tabla. Nada sale
   dos veces.
3. El runtime pone sus escuchadores al ejecutarse `main` y hace todo lo demás en idle. Un gesto que
   llega antes no se pierde.

## 2. Dependencias

- **SDD-45 §4.2–§4.9.** El runtime publicado bajo `/_fudic/<versión>-<huella>/<paquete>/`, copiado
  en cada `dist` con los mismos bytes. `runtimePieces`, `runtimeLinkage`, `linkedPieces`,
  `loadedPieces`, `piecesToCopy`, `FUD0805` (dos piezas en una URL). La caché `fudic-runtime-<versión>`
  del origen, con una marca por app (`sweepRuntimeCaches`). El service worker sirve `/_fudic/**`
  desde ella, primero la caché.
- **SDD-17 §4.7 y BUG-53 §4.1–§4.3.** El observador de warm (`startWarmObserver`, viewport + idle +
  cierre de `fud-tree` y `fud-bus`). El canal sin worker (`createPreloadWarmChannel`, con
  `graph(url)`). `deferredPieces`: las piezas que la hidratación carga la primera vez. El grafo
  por tag del manifiesto (`hydrateDeps`, `hydratePieces`) y el que lleva el coordinador
  (`GRAPH_TOKEN`, `routeWarmTags`). El token de lo que se hidrata al cargar (`eagerToken`,
  `routeEagerTags`).
- **SDD-34 §4.5 y SDD-39 §4.6.** `fud-eager` y `raiseEager`: se levanta el dueño más externo de cada
  instancia y luego la instancia.
- **SDD-70 §4.4.** Una página en partes: `maps.absorb` por parte, y la ruta espera a la última.
- **SDD-73.** `routeHints(sheets, modules)` escribe los `Link` de cada ruta en `fudic-routes.json`.
- **`@fudic/transport` `urls.ts`.** `createUrlResolver(base, build)`, con `hydrateUrl(name)` →
  `<base>assets/h/<name>-<build>.js` y `depUrl(name)` → `<base>sw/c/<name>-<build>.js`.
  `hydrateNameOf`, su inversa.
- **`coordinatorFor(facts, params)`** (`@fudic/vite` `coordinator.ts`): un coordinador por
  combinación de piezas, con nombre por contenido.

## 3. Interfaz pública

### 3.1. La publicación de una librería

Toda librería (`kind: "lib"`) de la cadena de una app que tenga componentes con parte de cliente
se publica en el build:

```
/_fudic/<versión>-<huella>/<corto>/h/<tag>.js          hidratación (ESM)
/_fudic/<versión>-<huella>/<corto>/h/<locale>/<tag>.js con idiomas
/_fudic/<versión>-<huella>/<corto>/r/<tag>.js          render del service worker
/_fudic/<versión>-<huella>/<corto>/m/<ruta>.js         módulo de navegador que exporta la librería
/_fudic/<versión>-<huella>/<corto>/c/<nombre>-<hash>.js chunk compartido dentro de la librería
```

- **`<versión>`** es la de su `package.json`, o `0.0.0` si no tiene.
- **`<corto>`** es el nombre del paquete sin scope (`@web/ui` → `ui`), con la misma regla que las
  piezas del framework.
- **`<huella>`** son 8 hex del SHA-256 de todos los ficheros publicados de la librería, en orden de
  ruta. Esto la hace **direccionada por contenido**. Si dos apps la compilan con el mismo
  framework y salen los mismos bytes, comparten URL. Si algo cambia los bytes (otra versión del
  framework, otros idiomas, otra configuración), cambia la huella y cada app tiene la suya. Nunca
  hay dos contenidos en una URL.
- La publicación se copia en el `dist` de cada app, como el runtime: cada `dist` se despliega solo.

No hay opción nueva en `fudic.json` ni en el plugin.

### 3.2. Cómo una app nombra un componente de librería

El coordinador lleva una tabla de prefijos de las librerías que la ruta usa:

```js
const $libs = { "ui": "/_fudic/0.0.0-3f2a91c0/ui/" };
```

Para resolver un tag, `resolveChunk` busca su prefijo (`ui-theme` → `ui`). Si es de una librería,
la URL es `<dir>h/[<locale>/]<tag>.js`; si no, la de hoy. El mismo criterio sirve para
`depUrl` en el service worker y para `hydrateNameOf` en sentido inverso. Una app que no usa
librerías no lleva la tabla.

### 3.3. La tabla de `main.js`

```js
const $graphs = JSON.parse('{"*":[piezas del runtime],"ui-nav":[…],"ui-toc":[…]}');
```

- **Solo los tags que se adelantan por el viewport.** Los que se levantan al cargar (§4.3) no
  están: sus ficheros van en el `103` y en el `<head>`.
- **Las piezas del runtime una vez**, bajo la clave `"*"`. El canal las añade al grafo de cualquier
  tag. Ninguna entrada repite una URL de `"*"`.
- **Sin tags que adelantar, no hay tabla.** El coordinador no importa `warm-preload` ni
  `hydrateNameOf`, y `install` recibe el canal nulo. Esto pasa cuando la página solo tiene
  componentes que se levantan al cargar, como la portada de `/tutorials`.

El manifiesto (`fudic-routes.json`) aplica la misma regla a su grafo: `hydrateRuntime` con las
piezas una vez, y `hydratePieces[tag]` sin repetirlas. El canal del service worker las suma igual.

### 3.4. El `103` y el `<head>`

Salen de una sola cuenta, partida por la prioridad (Pedro, 2026-12-10: «solo el capturador de
eventos en high; el resto, en low»):

1. **Lo que arranca el capturador**, el cierre estático de `main`, sin atributo: en el `103` y en
   el `<head>`, en el mismo orden.
2. **El resto del runtime y lo que se levanta al cargar** (§4.3), cada chunk con su grafo y las
   piezas del runtime, con `fetchpriority="low"` en el `<head>` y `; fetchpriority=low` en el
   `103`.

El `103` y el `<head>` llevan la misma lista, en el mismo orden (Pedro, 2026-12-10). Ninguna URL
sale dos veces. `main` va el primero, sin `integrity` (§8.2). En `fudic-routes.json`, el `Link` de cada ruta lleva la lista ya
calculada. Un backend que no es Node envía lo mismo sin ejecutar fudic.

### 3.5. El arranque en dos tiempos

`install(options)` de `@fudic/core/hydrate` no cambia de firma:

- **Al ejecutarse `main`:** solo pone los escuchadores de los gestos en `root` y, en una página en
  partes, el receptor de partes en modo cola. No lee bloques, no levanta nada y no observa nada.
- **En idle** (`requestIdleCallback` sin timeout; `setTimeout(…, 0)` donde no existe): lee los
  bloques del documento, absorbe las partes en cola, levanta lo que se hidrata al cargar y arranca
  el observador del viewport.
- **Un gesto que llega antes del idle** adelanta ese segundo tiempo y se resuelve después, por el
  mismo camino que hoy un gesto sobre un componente sin hidratar: se captura, se espera y se
  repite.

## 4. Comportamiento

### 4.1. La librería, compilada aparte

El build de una app hace una pasada por cada librería de su cadena, antes de la pasada de cliente
de la app:

- **Entradas, que no dependen de la app:** la parte de cliente de **todos** los componentes de la
  librería, y todo módulo JS/TS de su `exports` que el navegador pueda importar (`./pipes/*`
  expandido a sus ficheros). Se compilan todos los componentes, no solo los que la app usa: si
  dependiera de qué usa cada app, dos apps sacarían bytes distintos y la librería saldría dos
  veces.
- **Las piezas del framework son externas**, por URL, como en la pasada de la app.
- **Una librería que importa otra** la importa por la URL de su publicación. Por eso las librerías
  se compilan en orden de dependencia.
- **Configuración:** la de la propia librería (`fudic.json`, `baseline`, prefijo) y los idiomas de
  la app que la compila. Si dos apps tienen idiomas distintos, sus huellas difieren y cada una
  tiene su copia. Es correcto, porque los bytes son otros.
- **La pasada de la app** trata cualquier import de la librería desde el navegador como externo y
  lo reescribe a su URL publicada, con el mismo mecanismo que las piezas del framework. Así un
  módulo de la librería existe una sola vez en el navegador: la app y la librería ven la misma
  instancia de un store.
- **El servidor no cambia.** El render de servidor de la librería sigue entrando en el
  `server.mjs` de cada app. Lo publicado es solo lo que va al navegador y al service worker. Es lo
  que deja abierta la dirección futura de §1.2, porque la parte de servidor sigue siendo un módulo
  del paquete.

En `dev` no hay publicación. El servidor de desarrollo sirve los componentes de la librería desde
el código fuente, como hoy.

### 4.2. El service worker

- La publicación vive bajo `/_fudic/`, así que el service worker la sirve desde
  `fudic-runtime-<versión>`, la caché del origen, primero la caché. Se guarda al pedirla, como las
  piezas del framework. Dos apps con su propio worker comparten las entradas porque comparten URL.
- La marca de cada app (`/_fudic/marker/<app>`) también defiende la librería. Una app que pasa a
  otra versión del framework deja de marcar la vieja, y la librería compilada para ella se va con
  esa caché cuando ninguna app la marca.
- El render en el worker (`r/<tag>.js`) se resuelve con la tabla de prefijos del manifiesto (§3.2).
  Ya no se precachea en `shell-<app>-<build>`, igual que los chunks `h/`.

### 4.3. Lo que se levanta al cargar

Es lo que `raiseEager` levanta, calculado en el build con el mismo árbol que recorre el runtime:

- para cada tag de `fud-eager`, su dueño más externo en el árbol estático de la ruta;
- de cada uno, el cierre por `fud-tree` y `fud-bus`;
- y la ruta, si está en la lista.

Una sola función del build devuelve este conjunto. La usan el `103`, el `<head>` y la tabla de
`main.js`, para que los tres no puedan discrepar.

### 4.4. Prioridades

- Lo que importa `main` se precarga **sin atributo**: es el capturador, y un gesto puede llegar en
  cualquier momento.
- Lo que se levanta al cargar va en **`low`**: hace falta en idle (§3.5), no antes del pintado.
- El warm del viewport sigue en `low`: es red de fondo y no debe competir.
- El comentario de `writeRuntimeTags` sobre el `low` se sustituye por esta regla.

### 4.5. El arranque, paso a paso

1. `main` se ejecuta: `install` pone los escuchadores de los gestos y, si la página va en partes,
   la cola de partes. Vuelve.
2. Se programa el idle.
3. En idle: se leen los bloques del documento (`fud-*`), se absorbe la cola, se barren las celdas,
   se levanta lo de §4.3 y arranca el observador del viewport. El observador ya pide en idle cada
   tag que entra en el viewport.
4. Si antes del paso 3 llega un gesto, el capturador ejecuta el paso 3 en ese momento, espera a que
   termine la lectura de bloques y sigue con el gesto como hoy.
5. Las partes que llegan después del paso 3 se absorben al llegar, como hoy.

## 5. Criterios de aceptación

**La librería, una vez**

1. Tras `pnpm build` de la web, ninguna app tiene `assets/h/ui-*.js` ni `sw/c/ui-*.js`. Las tres
   tienen `_fudic/0.0.0-<huella>/ui/` con la misma huella, y `diff -r` entre sus `dist/_fudic` no
   da diferencias.
2. Cambiar un byte de un componente de `@web/ui` cambia la huella de la librería y no la del
   framework. Reconstruir una app sin cambios en la librería deja su carpeta igual, byte a byte.
3. Un workspace de prueba con dos versiones del framework (una app con cada una y una librería
   común) saca dos carpetas de la librería, con huellas distintas. Cada app importa la suya.
4. Un módulo de `./pipes/*` importado por la app y por un componente de la librería se descarga una
   vez y es la misma instancia (test con un store compartido).
5. Con idiomas: `h/en/<tag>.js` y `h/es/<tag>.js` dentro de la publicación, y el runtime pide el del
   idioma de la página.
6. En `dev`, nada cambia: los componentes de la librería se sirven desde el código fuente y el
   cambio en caliente sigue funcionando.

**El service worker**

7. `examples/workspace` con `sw.json` en dos apps del mismo origen: tras visitar la primera, la
   segunda carga `ui-*` desde `fudic-runtime-<versión>` sin pedirlo a la red (comprobado en Chrome
   con CDP). Su render en el worker (`r/`) se resuelve y la página se pinta.
8. Una app que pasa a otra versión del framework deja de marcar la vieja, y la caché vieja, con su
   librería, se borra al caducar todas sus marcas (test con el reloj inyectado).

**Lo que carga la página**

9. La portada de `/tutorials`: el `103` y el `<head>` precargan, en el mismo orden y sin
   atributo, el cierre de `main` (`hydrate`, `registry`, `urls`). El `<head>` precarga además
   `ui-theme` y sus piezas con `fetchpriority="low"`, y el `103` no. Ninguna URL sale dos veces.
10. El `main.js` de esa portada no importa `warm-preload` ni `hydrateNameOf`, y no lleva tabla.
11. El `main.js` de una página de `/docs` con `ui-code`, `ui-nav`, `ui-theme` y `ui-toc`: la clave
    `"*"` lleva las piezas una vez, y ninguna entrada repite una URL de `"*"`.
12. Un componente que se hidrata al cargar con un hijo hidratable: el chunk del hijo está en el
    `<head>`, en `low`, y no en la tabla.
13. `fudic-routes.json` lleva en el `Link` de cada ruta las mismas precargas que el `<head>` de su
    página sin atributo, y su grafo con `hydrateRuntime` sin repeticiones.
14. El warm del viewport sigue igual: un componente debajo del pliegue no se descarga hasta que
    entra en el viewport, y entonces va en `low`.

**El arranque**

15. Con un planificador inyectado que no llega al idle: tras ejecutarse `main` no se ha leído
    ningún bloque, no se ha pedido ningún chunk y no hay observador.
16. Un clic sobre un componente sin hidratar antes del idle: el componente se hidrata y el clic se
    repite una vez.
17. Una página en partes con una parte que llega antes del idle: se absorbe en el idle y sus
    componentes se levantan con las mismas reglas.
18. Un control de formulario marcado para hidratarse al cargar: en idle queda definido y entra en
    el `FormData`. Un envío antes del idle espera a que lo esté.
19. En Chrome, Edge y Firefox, la portada de `/tutorials` y una página de `/docs`: se pintan, el
    tema cambia al primer clic y la consola no muestra avisos de precargas sin usar. Lo prueba
    Pedro.

**Cierre**

20. `pnpm typecheck`, `pnpm test` y `pnpm build` en verde. Los e2e de `examples/basic` y de
    `examples/workspace` pasan.
21. Los tutoriales cuya salida enseña el `<head>`, el `103` o `main.js` (`early-hints`,
    `hydration`, `lifecycle`, `route-signals`, `page-maps`) se rehacen con la salida real, y el
    capítulo de hidratación de `/docs` cuenta el arranque en idle y la librería publicada.

## 6. Cobertura

No nace ningún paquete. El código nuevo de `@fudic/core`, `@fudic/transport` y `@fudic/vite` va al
100 % en las cuatro métricas, y ningún paquete baja de su umbral.

## 7. Fuera de alcance

Nada.

## 8. Decisiones

### 8.1. Tomadas al redactar

- **Direccionada por contenido, no por versión** (§3.1). La versión del `package.json` sola no
  basta: en un workspace casi nunca se sube, y dos compilaciones distintas con la misma versión
  pisarían una URL. Con la huella, compartir es automático cuando los bytes coinciden y separarse
  también cuando no.
- **Una huella por librería, no por componente.** Es la regla de las piezas del framework (una por
  paquete) y permite resolver un tag con un prefijo, sin tabla por tag. Cambiar un componente
  invalida la librería entera, igual que pasa con un paquete del framework.
- **Todos los componentes de la librería, siempre** (§4.1). Si la app eligiera cuáles compilar, los
  bytes dependerían de la app y desaparecería lo que se comparte.
- **Los idiomas de la app entran en la huella.** Publicar todos los idiomas de la librería para
  cualquier app añadiría ficheros que nadie pide. Dos apps con idiomas distintos, dos copias, y es
  correcto.
- **Las dos mitades de navegador se publican** (`h/` y `r/`). El render del service worker también
  se repetía en cada app (`sw/c/<tag>-<build>.js`), y Pedro pidió mirar el worker.
- **El servidor no se publica.** Va en el `server.mjs` de cada app, que es Node o un Worker, y no
  tiene caché que compartir. Es además lo que en el futuro importarán otros frameworks (§1.2).
- **Sin opción para no publicar.** No hay nada que proteger: una librería que solo usa una app sale
  igual, una vez, y en otra URL. «Fudic no es padre»: el día que haya una razón, se añade.
- **Sin versión, `0.0.0`.** La huella ya distingue el contenido; un diagnóstico por eso no evitaría
  ningún fallo.
- **Sin diagnósticos nuevos.** Una URL con dos contenidos ya es `FUD0805`, y con la huella no puede
  pasar.
- **La clave `"*"` en la tabla y `hydrateRuntime` en el manifiesto.** Son las piezas que
  `deferredPieces` ya calcula, nombradas una vez donde antes salían en cada tag.
- **Solo el capturador va sin `low`** (Pedro, 2026-12-10, al implementar; sustituye a «ningún
  `low` en lo que se necesita al cargar»). Lo que importa `main` va con la prioridad normal; lo
  que se levanta al cargar, en `low`, «y así ha funcionado hasta ahora». El `low` del warm se queda.
- **El `103` lleva lo mismo que el `<head>`, prioridad incluida** (Pedro, 2026-12-10; sustituye a «el `103` solo con el capturador»). Lo que va en `low` sale con `; fetchpriority=low`.
- **Lo que se levanta al cargar incluye el dueño y el subárbol** (§4.3). Es lo que el runtime hace
  de verdad; la lista de antes solo tenía los tags marcados.
- **`requestIdleCallback` sin timeout para el arranque** (Pedro: «no antes»). El tope de 800 ms del
  warm se queda en el warm. Lo que no puede esperar es un gesto, y un gesto adelanta el arranque
  (§4.5).
- **`setTimeout(…, 0)` donde no hay `requestIdleCallback`**, no los 200 ms del warm. El arranque no
  debe retrasarse más de lo que la tarea en curso tarda en acabar.
- **Los escuchadores, al ejecutarse `main`.** Esperar también para ellos dejaría sin recoger los
  gestos de ese hueco. Unos `addEventListener` no se notan.

### 8.2. Tomadas al implementar

- **Bajo una ruta reactiva, la ruta es el dueño de todo** (§4.3). La ruta reclama el `<body>`, y
  el runtime sube hasta el `[data-fud-id]` más externo. Si hay algo que levantar al cargar, la
  ruta se levanta con lo que ella pasa a sus hijos, y después cada tag marcado con su subárbol.
  Sin ruta reactiva, el dueño es la raíz de cada cadena en `fud-tree`. Un ancestro que solo
  envuelve en light DOM no cuenta: el árbol estático no lo ve, y si existe, su chunk se pide al
  hidratar.
- **`"*"` de `main.js` y `hydrateRuntime` del manifiesto no son la misma lista.** En `main.js`,
  `"*"` es la unión de las piezas de los tags que la ruta adelanta: así ninguna pieza sale dos
  veces en la tabla. En el manifiesto, `hydrateRuntime` son las piezas que `deferredPieces` ya
  calcula, las que carga toda hidratación (§8.1), y cada tag conserva las suyas propias. El
  manifiesto es de toda la app, y unir todas sus piezas en una lista haría precargar al worker
  piezas que un tag no usa.
- **Sin tags que adelantar, `install` no recibe canal.** «El canal nulo» de §3.3 es no pasar
  `warm`: sin canal no hay observador, y no se importa ninguna pieza de warm.
- **`core/hydrate` es solo el arranque; el resto es `core/start`** (Pedro, 2026-12-10: «el
  hydrate en high tendría que ser ridículo»). `hydrate` pone los escuchadores, encola las partes y
  programa el idle. Pasa de 9,4 KB a 2,2 KB. `start` lleva el capturador, los mapas, la cascada y
  el observador: se pide con `import()` en idle o en el primer gesto, y el `<head>` lo precarga en
  `low` con lo que importa (`registry`). Un gesto anterior se retiene y se repite cuando `start`
  llega, y entonces el capturador lo trata como cualquier gesto sobre un componente frío.
  `withhold` y `replayer` viven en el arranque y se le prestan a `start`, para que ningún módulo
  esté en dos piezas. `install` devuelve `started`, una promesa con las celdas.
- **Con service worker, ni el `<head>` ni el `103` precargan módulos.** Lo que sirve el worker y
  lo que precarga una pista son dos descargas del mismo fichero. El `<head>` ya no los precargaba,
  pero el `103` sí, y con `main` en la lista el `<head>` también: ahora los dos dicen lo mismo.
- **`main` va el primero en el `103` y en el `<head>`** (sustituye a «el `103` no lleva los dos
  scripts de entrada»). Mientras el `<script>` llevaba `integrity`, el navegador descargaba `main`
  dos veces. Sin `integrity` (ver la entrada del cargador inline), la precarga y el script
  comparten la descarga. `boot` no se precarga: registra el worker y no es del capturador.
- **La tabla de `main.js` no nombra nada que el `<head>` precargue** (Pedro, 2026-12-10, al ver la
  portada de `/docs`). Ni lo que el runtime pide en idle (`start` y lo que importa) ni los
  ficheros de lo que se levanta al cargar. En la primera versión, `"*"` repetía once piezas del
  `<head>`. La tabla va por el nombre del tag que se pide al canal, y el canal la consulta él
  mismo. `main.js` ya no importa `hydrateNameOf` ni lleva la función que traducía URLs. Si a
  ningún tag le queda nada, la tabla sale vacía y el canal solo precarga el chunk del tag.
- **La lista de un chunk de librería sale de su código.** El bundler da como imports todas las
  piezas que el shim podría ofrecer, no las que el chunk usa. Por eso la portada precargaba casi
  todo el runtime, y las piezas que ninguna página enlaza no se copiaban: eran los 404.
- **El planificador del idle es la opción `idle` de `install`.** `@fudic/testing` pasa uno que
  arranca al momento: un test monta y actúa, y lo que se levanta al cargar ya tiene que estar en
  marcha, como en una página que el navegador ya ha asentado.
- **El envío que espera al control** (criterio 18) es un escuchador de `submit` en `root`,
  puesto al ejecutarse `main`. Si queda algo de lo que se levanta al cargar por subir, cancela el
  envío, espera a que termine y lo repite con `requestSubmit(submitter)`. Solo oye los formularios
  del documento: el `submit` no cruza el shadow DOM. Un formulario dentro de un componente lo
  envía un gesto, y ese gesto ya levanta antes a su dueño.
- **`fud:ready` sale al terminar el segundo tiempo**, cuando los bloques están leídos, y no al
  ejecutarse `main`.
- **La librería se compila con lo que la app da a cualquier compilación**: sus estilos, sus
  idiomas, su `target` y sus ficheros enlazados. Si algo de eso cambia un byte, la huella cambia y
  esa app tiene su propia carpeta. Es lo que §3.1 promete con «nunca dos contenidos en una URL».
  Una app con otro `base` que enlace un fichero desde un componente de la librería sale con otra
  carpeta, y es correcto: la URL de ese fichero está dentro del chunk.
- **Sin source maps en la publicación.** Un map nombra los ficheros de los que sale, y esas rutas
  son de la máquina que compila. Con ellos, dos máquinas sacarían dos huellas.
- **La forma de la carpeta**: `h/<tag>.js` y `h/<tag>.ioc.js` para el navegador, `m/<subruta>.js`
  para los módulos de `exports`, `c/` para lo que comparten, y `r/<tag>.js` con `r/c/` para el
  render del service worker, en el formato del enlazador. Lo que no es un script, los tests, las
  fixtures y `server/` no son módulos de navegador.
- **La app importa por URL solo lo que nombra con el paquete de la librería** (`@web/ui/pipes/x`).
  Un import relativo que entre en una librería se compila como hoy.
- **El render de un componente de librería se pide por su URL.** El `deps` de una ruta en el
  manifiesto lo lleva entero (`/_fudic/…/ui/r/ui-theme.js`), detrás de lo que esa URL requiere
  primero, y `depUrl` devuelve tal cual un nombre que empieza por `/`. El enlazador del service
  worker resuelve un `require` que empieza por `/` contra la URL de quien lo pide, como uno
  relativo.
- **El framework de una librería es el de la app** (criterio 3). Al buscar las piezas, la app
  encuentra su copia de cada paquete del framework y también la que ve cada librería desde su
  carpeta. Si son dos versiones, cada nombre lo ofrecen dos URLs, el shim no responde ninguno y el
  framework acababa dentro de la librería. Gana la primera copia que encuentra la búsqueda, que es
  la de la app porque se recorre antes que sus librerías.
- **Los módulos de la librería no se compilan por idioma**, como cualquier módulo de un paquete.
  Sus componentes sí, uno por idioma.
- **El `diff -r` de `dist/_fudic` del criterio 1 compara lo común.** Una app copia las piezas que
  enlaza, y una app en la que ninguna página adelanta nada por el viewport no lleva
  `warm-preload.js`, por el criterio 10. Medido en la web: `site` lo lleva, y `mcp` y `tutorials`
  no. En el resto, las tres carpetas son iguales byte a byte, la de `ui` incluida
  (`0.0.0-a792d884`). Desplegar las tres en un origen junta los ficheros sin pisar ninguno.
- **Sin cargador inline y sin `'strict-dynamic'`** (Pedro, 2026-12-11; sustituye a «el cargador
  se queda»). Todos los scripts de fudic son del propio origen, así que la plantilla de la CSP pasa
  a `script-src 'self' 'nonce-{nonce}'`. `'self'` deja entrar `main`, `boot` y todo lo que
  importan, en todos los navegadores. El nonce (o el hash en una página prerenderizada) sigue
  aprobando los scripts inline. Sin `'strict-dynamic'`, que haría al navegador ignorar `'self'`.
  - La página prerenderizada sale con su `<script type="module" src>` tal cual, sin el atributo
    `nonce`: los mismos bytes en cada visita y `304`. Con una CSP que aún lleva
    `'strict-dynamic'`, la página sale con nonce como antes, sin `304`.
  - Un `<script src>` de otro origen en una página prerenderizada solo pierde el nonce si la CSP
    ya nombra ese origen (su host, su esquema o `*`). Si no, la página sale con nonce, sin `304`,
    y el script entra. Sin esto, el navegador lo bloqueaba y nadie lo decía.
  - Sin `integrity`: solo probaba la entrada y no lo que importa, todo es del origen y con hash
    en el nombre, y un `Link` no puede llevarla. Con eso `main` entra el primero en el `103`, en
    el `Link` y en el `<head>`, sin atributo de prioridad.
  - La política `fudic` vive en una variable de `dom/trusted` y no en `globalThis`: nadie más en
    la página puede usarla ni suplantarla. Hay una sola copia del módulo porque `boot` y el
    runtime importan la misma pieza. `createScriptURL` solo firma URLs del origen. Si la CSP no
    admite la política, se dice en la consola qué falta.
  - El análisis de Pedro hablaba de una errata en la CSP del `103` (`https` sin los dos puntos).
    No existe: medido en el preview, el `103` y el `200` llevaban `https:` igual.
