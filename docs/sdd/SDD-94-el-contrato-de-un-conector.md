# SDD-94 — El contrato de un conector: un nombre, una versión, su referencia y un conector de ejemplo

> **Estado:** `Hecho` (2026-12-17) — [tareas](./SDD-94-Task.md).
> **Paquetes:** `@fudic/deploy` · `@fudic/cloudflare` · `@fudic/cli` · `@fudic/mcp` · `@fudic/diagnostics` ·
> `@fudic/vite` · `examples/connector-folder` (nuevo) · la web de fudic (Publicar y la referencia)
> **Depende de:** SDD-92 (publicar en cualquier sitio), en `Listo`: todo lo que esta SDD toca ya está
> hecho; sus tareas 45 y 46, aparcadas hasta el dominio propio, no se cruzan con esta.
> **Rango de diagnósticos:** `FUD1630`–`FUD1639` (usa `FUD1630`–`FUD1631`).
> **Decisiones de gramática:** ninguna.
> **Origen:** conversación con Pedro del 2026-12-17. Una revisión externa del capítulo «Publicar» y
> la lectura de «Escribir un conector» por Pedro: con esa página nadie escribe un conector sin abrir
> el código del de Cloudflare (§1.1).
>
> **Qué cambia en una frase.** El contrato se llama como lo llama la documentación, `Connector`,
> lleva un número de versión que fudic comprueba al cargarlo, y sabe de entornos y de deshacer una
> publicación. Tiene su página en la referencia, y «Escribir un conector» se rehace alrededor de un
> conector de verdad, completo, con sus tests y ejecutado.

## 1. Contexto y objetivo

### 1.1. Lo que hay hoy

- **Dos nombres para una cosa.** La web dice «conector»; el código exporta `adapter`, de tipo
  `Adapter`, y lo carga `adapterFor`. Los mensajes de `FUD0447`, `FUD0725` y `FUD1615` dicen
  «adapter». Nadie fuera de fudic usa el contrato todavía (0.0.1).
- **El contrato no lleva versión.** `adapterFor` importa el paquete y solo mira que `target` sea su
  nombre. La CLI global trae su copia de `@fudic/deploy` y el conector, la suya del proyecto: dos
  copias siempre. Si un día cambia la forma de `DeployUnit` o de `deploy()`, un conector escrito
  para la anterior se rompe a mitad de un `fudic deploy`, con un error de JavaScript.
- **«Escribir un conector» no se puede seguir.** El código no compila: `prepare.ts` usa `copy`,
  `headersFile`, `functionModule` y `join` sin definirlos ni importarlos, y `function.mjs` usa
  `readPage`. `preview`, `deploy` y `scaffold` son dos líneas de texto sin código. No se ve que lo
  que devuelve `prepare` es lo que reciben `preview` y `deploy`, ni cómo se prueba un conector.
- **No hay referencia.** `/docs/reference` tiene `server`, `http`, `forms`… pero no
  `@fudic/deploy`. `DeployIo`, `Prepared`, `ScaffoldPlan`, `RunningPreview`, `assetLayout`,
  `headerPlan`, `headersAt` o `importFromProject` no están en ningún sitio con sus campos.
- **El paquete mezcla dos públicos.** Su entrada exporta lo que usa un conector y lo que solo usa la
  CLI (`deployUnits`, `readBuiltApp`, `checkOptions`, `AVAILABLE_TARGETS`…), sin decir cuál es cuál.
- **Nada sobre confianza.** Un conector es código que corre en la máquina de quien publica, con su
  sesión de la plataforma. La web no lo dice.
- **Ni entornos ni vuelta atrás.** `fudic deploy` publica un grupo en un sitio. No hay staging, y
  nada dice cómo se deshace una publicación mala, aunque Cloudflare guarde cada versión.
- **CI, solo mencionado.** La web nombra `CLOUDFLARE_API_TOKEN` y nada más: ni un workflow, ni cómo
  comprobar que lo publicado responde.

### 1.2. Lo que decidió la conversación

- **Conector en todas partes.** El tipo, la exportación, las funciones y los mensajes.
- **Se hace bien de una vez.** La referencia del paquete, la página rehecha con código que compila y
  se ejecuta, y lo que faltaba (versión, entornos, deshacer, confianza, CI), en una SDD cerrada.

### 1.3. El objetivo

Que alguien que no ha visto el código de fudic escriba, pruebe y publique un conector leyendo solo
la web; que un conector escrito para otra versión del contrato dé un diagnóstico claro y no un
error de JavaScript; y que un equipo sepa publicar en staging, deshacer una publicación y publicar
desde CI.

## 2. Dependencias

- **SDD-92**: el contrato (`@fudic/deploy`), el conector de Cloudflare, `fudic deploy`, `add`,
  `new --target`, `build` y `preview` con conector, y los conectores de cualquiera (`FUD1622`,
  `FUD1623`, SDD-92 §8.2). Esta SDD cambia sus nombres y amplía el contrato; no cambia lo que
  publica.

## 3. Interfaz pública

### 3.1. `@fudic/deploy`: lo que usa un conector

La entrada principal es el contrato y las ayudas para escribir un conector, y nada más:

```ts
/** The contract version this copy of @fudic/deploy speaks. A breaking change raises it. */
export const CONTRACT = 1;

/** A deploy connector: its package exports one as `connector`. */
export interface Connector {
  /** Its package's name; fudic's own use their short name (`cloudflare`). */
  readonly target: string;
  /** The `CONTRACT` it was written against: `import { CONTRACT } from '@fudic/deploy'`. */
  readonly contract: number;
  readonly schema: JsonSchema;
  external(id: string): boolean;
  devAliases(root: string): Promise<Readonly<Record<string, string>>>;
  prepare(unit: DeployUnit, io: DeployIo): Promise<Prepared>;
  preview(prepared: Prepared, port: number, io: DeployIo): RunningPreview;
  deploy(prepared: Prepared, io: DeployIo, options: DeployOptions): Promise<DeployResult>;
  scaffold(project: ScaffoldInput): ScaffoldPlan;
}

export interface DeployOptions {
  /** Say what would be published, publish nothing. */
  readonly dryRun: boolean;
  /** `fudic deploy --env <name>`: where to publish instead of the default. */
  readonly env?: string;
}

export interface DeployResult {
  readonly urls: readonly string[];
  /** The platform's id of what was published, when it has one. */
  readonly version?: string;
  /** The command that puts back what was there before, as the person would type it. */
  readonly undo?: string;
  readonly diagnostics: readonly FudDiagnostic[];
}

// The rest of the types, as today: BuiltApp, BuiltPage, DeployUnit, FileKind, LaidFile, HeaderRule,
// HeaderPlan, JsonSchema, CommandResult, DeployIo, RunningCommand, Prepared, RunningPreview,
// ScaffoldInput, ScaffoldPlan.

export function assetLayout(unit: DeployUnit): readonly LaidFile[];
export function headerPlan(unit: DeployUnit): HeaderPlan;
export function headersAt(plan: HeaderPlan, path: string): Readonly<Record<string, string>>;
export function importFromProject(from: string, name: string): Promise<unknown>;
export function packageDir(from: string, name: string): string | undefined;
export function parseJsonc(text: string): unknown;
export function stripJsonc(text: string): string;
export function shownPath(root: string, file: string): string;
```

`Adapter`, `adapter`, `adapterFor`, `adapterPackage` y `AdapterLookup` desaparecen, sin alias: no
hay nadie a quien no romper.

### 3.2. `@fudic/deploy/host`: lo que usa fudic

Lo que solo usan la CLI, el plugin de Vite y el MCP pasa a una entrada aparte, que la referencia
no documenta y un conector no importa:

```ts
export function connectorFor(target: string, projectRoot: string): Promise<ConnectorLookup>; // FUD0447, FUD1615, FUD1630
export type ConnectorLookup =
  | { readonly connector: Connector; readonly package: { readonly name: string; readonly version: string } }
  | { readonly diagnostic: ProjectDiagnostic };
export function connectorPackage(target: string): string;
export const KNOWN_TARGETS: readonly string[];
export const AVAILABLE_TARGETS: readonly string[];
export function installCommand(target: string): string;
export function deployUnits(apps: readonly BuiltApp[]): DeployUnits;
export function appName(app: BuiltApp): string;
export function readBuiltApp(root: string): BuiltApp | undefined;
export function checkOptions(/* as today */): readonly ProjectDiagnostic[];
export function schemaProblem(/* as today */): string | undefined;
```

### 3.3. La CLI

```text
fudic deploy [--project <name>] [--env <name>] [--dry-run] [--json]
```

- **`--env <name>`** pasa a `deploy()` como `options.env`. Qué es un entorno lo decide el
  conector; uno que no los tiene responde con `FUD1622` y su mensaje.
- **`--json`** escribe en la salida, y solo eso, un objeto por grupo:
  `{ "groups": [{ "group", "target", "connector": { "name", "version" }, "env"?, "urls", "version"?, "undo"?, "diagnostics" }] }`.
  El código de salida es el de hoy.
- **Lo que se carga, dicho.** `fudic build`, `fudic preview` y `fudic deploy` nombran el paquete
  y la versión del conector de cada grupo: `▸ tienda  publishing to cloudflare (@fudic/cloudflare 0.0.1)`.
  Tras publicar, si el conector dio `version` y `undo`, los dos van debajo de las URLs:
  `version 3f2a…  ·  to undo: npx wrangler rollback --name tienda`.
- **Un conector que no es de fudic**, al añadirlo, lo dice en una línea de `fudic add`:
  `@acme/fudic-host 1.2.0 is not part of fudic: it runs on this machine with your session of its platform.`
  Informa; no pregunta ni bloquea.

### 3.4. `@fudic/cloudflare`

- **Exporta `connector`** con `contract: CONTRACT`.
- **Entornos.** `fudic deploy --env staging` publica el grupo en el Worker `<group>-staging`, con
  su secreto propio (creado en su primera publicación, como el de producción) y, si alguna app
  recibe ficheros, su bucket `<bucket>-staging`. Lo que el desarrollador escribe en
  `env.staging` de su fichero de Wrangler (`vars`, rutas, bindings) vale para ese entorno; lo que es
  de fudic lo pone fudic también ahí. Un entorno que el fichero de Wrangler no declara es
  `FUD1631`. `fudic preview` sirve siempre el de por defecto.
- **Deshacer.** `deploy` devuelve en `version` el id de versión que imprime Wrangler y en `undo`
  `npx wrangler rollback --name <worker>`, que vuelve a la versión anterior, con sus ficheros.

### 3.5. Diagnósticos

| Código | Cuándo | Dónde |
|---|---|---|
| `FUD1630` | El conector no habla el contrato de esta fudic: su `contract` es otro, o no tiene `contract`, o exporta `adapter` en vez de `connector`. Dice el paquete y su versión, los dos números, y qué actualizar: el conector si su número es menor, fudic si es mayor | CLI, build |
| `FUD1631` | `fudic deploy --env <name>` con un entorno que el fichero de Wrangler del grupo no declara en `env`; dice el entorno, el fichero y los que declara | CLI |

`FUD0447`, `FUD0725` y `FUD1615` cambian «adapter» por «connector» en su mensaje y en su `.md`.

### 3.6. `examples/connector-folder`: un conector de verdad

Un paquete del workspace, `fudic-connector-folder`, privado, que publica en una carpeta de la misma
máquina y la sirve con Node. Es el que enseña «Escribir un conector», y cumple el contrato entero:

```jsonc
// fudic.json of an app that uses it
"deploy": {
  "target": "fudic-connector-folder",
  "fudic-connector-folder": { "to": "../published" }   // where it publishes; required
}
```

- **`prepare`** deja en `.fudic/folder/<group>/` los ficheros de `assetLayout` (`public/` y, los
  `dynamic-page`, `pages/`), `headers.json` con el `headerPlan` y `function.mjs`, que monta el
  servidor de la app. Comprueba un límite propio, `maxFiles` en sus opciones, con `FUD1622`.
- **`preview`** arranca su servidor con `io.start` sobre lo preparado: los ficheros, con las
  cabeceras de `headersAt`, `ETag` y `304`; lo demás, por `function.mjs`.
- **`deploy`** copia lo preparado a `<to>/releases/<n>/` y apunta `<to>/current` a ella; con
  `--env`, a `<to>/<env>/`. Crea el secreto una vez y no lo toca después. Devuelve `version: "<n>"`
  y `undo` con el comando que vuelve `current` a la anterior. Con `dryRun`, dice qué copiaría.
- **`scaffold`** añade a `.gitignore` la carpeta preparada.
- **`external` y `devAliases`**: la carpeta no da módulos propios; los dos devuelven lo vacío, y la
  página explica para qué sirven con los de Cloudflare.
- **Sus tests** usan un `DeployIo` falso que anota lo que se pidió, con umbrales al 100 % y
  `coverage.include: ['src/**/*.ts']`. Una app de prueba dentro del ejemplo lo usa de punta a punta.

## 4. Comportamiento

### 4.1. Cargar un conector

`connectorFor` busca el paquete en el `node_modules` del proyecto como hoy, lee su `package.json`
para el nombre y la versión, y lo importa. Por orden:

1. Sin paquete: `FUD1615` (de fudic) o `FUD0447` (otro), como hoy.
2. Sin exportación `connector`: si exporta `adapter`, `FUD1630` (escrito para el contrato sin
   número); si no, `FUD0447`.
3. `connector.contract !== CONTRACT`, o ausente: `FUD1630`.
4. `connector.target` distinto del destino: `FUD0447`, como hoy.

El número sube solo con un cambio que rompe: quitar o cambiar un campo de un tipo que el conector
recibe o devuelve. Un campo opcional nuevo no lo sube; un conector que no lo conoce lo ignora.

### 4.2. `fudic deploy --env`

La CLI no sabe de entornos: pasa el nombre al conector y escribe el resultado como cualquier otro.
`--dry-run` con `--env` dice qué publicaría en ese entorno. Con `--json`, el objeto del grupo lleva
`env`.

### 4.3. Cloudflare, por entornos

`prepare` sigue escribiendo un `wrangler.json`; por cada entorno de `env` del fichero del
desarrollador, añade ese bloque con lo suyo y con lo que es de fudic (nombre, `main`, `assets`,
`compatibility_flags`, el binding de subidas con su bucket), de modo que no depende de qué hereda
Wrangler. `deploy` con `env` llama a `wrangler deploy --env <name>`, y lista y crea el secreto y el
bucket del Worker de ese entorno. `FUD1611` mira también las claves de fudic dentro de cada `env`.

### 4.4. La documentación

- **`/docs/reference/deploy`** (nueva): cada exportación de la entrada principal de
  `@fudic/deploy`, cada tipo con todos sus campos y lo que significan, y cada función con sus
  parámetros, lo que devuelve y un ejemplo. Un test de la web comprueba que la página nombra todas
  las exportaciones del paquete y ninguna que no exista.
- **«Escribir un conector»** (rehecha): el conector de `examples/connector-folder`, fichero a
  fichero, con el código que está en el repo; cómo se prueba con su `DeployIo` falso; y la app de
  prueba con `fudic add`, `build`, `preview` (con `curl` y el `304`), `deploy`, `--env`, deshacer y
  `--dry-run`, cada comando con la salida de una ejecución real. Una sección «Versiones del
  contrato» (§4.1) y una «Lo que un conector puede hacer» (§4.5).
- **«Conectores»**: lo que un conector puede hacer (§4.5), `--env`, deshacer y `--json`.
- **«Cloudflare»**: entornos, deshacer con `wrangler rollback` y un workflow de GitHub Actions
  completo: instalar, `fudic deploy --json` con `CLOUDFLARE_API_TOKEN`, y comprobar con `curl` que
  cada URL responde `200`.
- **`cli/deploy`**: `--env` y `--json`. **La guía del MCP** (en y es) y `tools/add|new|status`:
  «connector» donde decía «adapter».

### 4.5. Lo que un conector puede hacer

La página lo dice tal cual: un conector es un paquete de npm que corre en la máquina de quien
construye y publica, con sus permisos y con la sesión de su plataforma. Puede leer y escribir
ficheros y lanzar comandos como cualquier dependencia. fudic no lo aísla: le pide que todo comando
vaya por `io`, que es lo que lo hace probable, no una barrera. Se instala, como cualquier
dependencia, uno de quien se confía, a versión exacta.

## 5. Criterios de aceptación

1. `@fudic/deploy` exporta `Connector`, `CONTRACT`, `DeployOptions` y lo de §3.1, y nada de
   §3.2; `@fudic/deploy/host`, lo de §3.2. Ningún fichero del repo nombra `Adapter`, `adapter`,
   `adapterFor` ni `adapterPackage` (salvo SDD y hallazgos, que son historia).
2. Un conector sin `contract`, con otro número, o que exporta `adapter`, da `FUD1630` en
   `fudic build`, `preview` y `deploy`, con el paquete, su versión, los dos números y qué
   actualizar. Uno correcto carga como hoy (tests con paquetes de prueba en `node_modules`).
3. `fudic build`, `preview` y `deploy` nombran el conector y su versión; `fudic add` de uno que no
   es de fudic escribe la línea de §3.3 y uno de fudic no.
4. `fudic deploy --json` escribe solo JSON con la forma de §3.3, también con `--dry-run` y con un
   error; el código de salida no cambia.
5. `fudic deploy --env staging --dry-run` con Cloudflare dice que publicaría el Worker
   `<group>-staging`; sin `env.staging` en el fichero de Wrangler, `FUD1631`. El `wrangler.json`
   preparado lleva el bloque `env.staging` completo y Wrangler lo empaqueta (`--dry-run --outdir`).
6. Publicado con la cuenta de Pedro: la web de fudic en un entorno `staging` sale en su propio
   Worker con su secreto, y la de por defecto no cambia; tras publicar, la CLI enseña `version` y
   `undo`, y ejecutar `undo` vuelve a la versión anterior, con sus ficheros.
7. `examples/connector-folder`: sus tests al 100 % en las cuatro métricas; con su app de prueba,
   `fudic add`, `build`, `preview` (página `200` con su `ETag`, `304` con `If-None-Match`, una ruta
   de servidor que responde), `deploy` dos veces, `--env`, `undo` y `--dry-run` funcionan, en un
   test que corre en el workflow `close`.
8. `/docs/reference/deploy` existe, está en el índice de la referencia, y su test falla si el
   paquete exporta algo que la página no nombra o al revés.
9. «Escribir un conector» enseña código que es el del ejemplo (un test compara cada bloque con su
   fichero) y salidas de ejecuciones reales; no queda ninguna función sin definir.
10. El workflow de CI de «Cloudflare» es uno que ha corrido de verdad: el que publica la web de
    fudic desde GitHub Actions (`.github/workflows/deploy-web.yml`, a mano), con el token de Pedro,
    y comprueba cada URL con `curl`.
11. Lighthouse 100 en las páginas nuevas y rehechas; las páginas de §4.4 en inglés y en español
    donde la web las tenga en los dos.

## 6. Cobertura

`@fudic/deploy`, `@fudic/cloudflare` y `examples/connector-folder` al 100 % en las cuatro métricas.
En `@fudic/cli`, `@fudic/mcp` y `@fudic/vite`, lo nuevo al 100 % y el resto sin bajar.

## 7. Fuera de alcance

- **`fudic rollback` o una comprobación tras publicar dentro de la CLI.** Deshacer es de la
  plataforma, y el conector dice cómo (`undo`); comprobar lo publicado es del CI del usuario, y la
  web enseña cómo (§8.1).
- **`fudic preview --env`.** La preview sirve el entorno por defecto.
- **Aislar un conector** (permisos, sandbox): §4.5 y §8.1.
- **Un tutorial de conectores.** «Escribir un conector» ya es paso a paso con ejecuciones reales.
- **Las tareas 45 y 46 de SDD-92**, que siguen esperando al dominio propio.

## 8. Decisiones

### 8.1. Tomadas al redactar

- **«Conector», no «adaptador».** Es la palabra de la web y la que usa quien escribe uno. Se
  cambia ahora, a 0.0.1, sin alias; SDD-92 se queda como está, porque es historia.
- **Un número de contrato y no `peerDependencies`.** La CLI global y el proyecto tienen siempre dos
  copias de `@fudic/deploy`, así que un rango de npm no garantiza que hablen lo mismo. El número lo
  pone el conector importando `CONTRACT` de su propia copia: el que compila contra una versión
  lleva la suya sin pensarlo. Empieza en 1: el contrato sin número es el 0.
- **Dos entradas en `@fudic/deploy`.** Lo que la referencia documenta es lo que un conector puede
  usar; lo de la CLI no se documenta porque no es contrato y puede cambiar sin subir el número.
- **Entornos como opción de `deploy`, no del build.** El build es el mismo; lo que cambia es dónde
  se publica y con qué variables, y eso lo da la plataforma. En Cloudflare, los `env` de Wrangler,
  escritos enteros por fudic para no depender de su herencia.
- **`undo` como texto, no como método.** Cada plataforma deshace a su manera y ya tiene su
  comando; un método `rollback` en el contrato obligaría a cada conector a envolverlo. La CLI lo
  enseña tras publicar.
- **La comprobación tras publicar, en el CI y no en la CLI.** Qué es «responde bien» depende de la
  app; `--json` da las URLs y el workflow de ejemplo hace el `curl`.
- **Confianza: decirlo, no bloquear.** fudic no es padre: la línea de `fudic add` y §4.5 bastan.
- **Un conector de ejemplo que publica en una carpeta.** Se ejecuta sin cuenta en cualquier
  máquina y en el workflow `close`, y aun así tiene todo lo que tiene una plataforma: ficheros con
  cabeceras, una función, secreto, versiones, entornos y deshacer.

### 8.2. Tomadas al implementar

- **`adapter` queda en un sitio del código**: `connectorFor` mira si el paquete exporta `adapter`
  para dar `FUD1630` en vez de `FUD0447` (§4.1). Es la única mención, y es a propósito.
- **Cómo se nombra el conector.** `cloudflare (@fudic/cloudflare 0.0.1)` cuando el destino es un
  nombre corto; `@acme/x 1.2.0` cuando es el propio paquete, sin repetirlo. El build y la preview lo
  dicen en su línea `prepared <grupo> with …`; `fudic deploy`, en la de `▸`.
- **`fudic add` con un conector del proyecto para otro contrato** da `FUD1630` y no cae al que
  trae la CLI: lo instalado manda, y cambiarlo sin decirlo escondería el problema. La CLI lo sabe
  por `otherContract` en lo que devuelve `connectorFor`, no comparando el código.
- **`--json` y lo que no es JSON.** Con `--json`, todo lo que la CLI dice va a stderr, también la
  salida de cada build (su stdout se lleva al stderr del proceso). Si para antes de publicar
  (nada que publicar, un build o una preparación que falla), escribe `{ "groups": [] }` y el error
  por stderr, con el código de salida de siempre. Los diagnósticos de cada grupo van como
  `{ code, severity, message }`.
- **El bucket de un entorno** es `<group>-uploads-<env>`, el de por defecto con el entorno detrás.
  La lista de buckets se lee por palabras: `tienda-uploads` ya no se da por creado porque exista
  `tienda-uploads-staging`.
- **Criterio 5, comprobado con Wrangler 4.124.0**: el `wrangler.json` con `env.staging` escrito por
  fudic, empaquetado con `--dry-run --outdir --env staging` en `examples/basic`, da el bucket
  `basic-uploads-staging`, las `vars` del entorno y los ficheros. La versión sale de la línea
  `Current Version ID:` de Wrangler, y `undo` es `npx wrangler rollback --name <worker>`, que sin
  id vuelve a la versión anterior.
- **El conector de ejemplo, como quedó.** En vez de `headers.json` con el plan, `prepare` escribe
  `files.json`: cada URL que se sirve como fichero, con su fichero y sus cabeceras, ya resueltas con
  `headersAt`. Así el servidor de la carpeta (`serve.mjs`, en `runtime/` del paquete) no importa
  nada de fudic para los ficheros. `function.mjs` importa `@fudic/server` y el `server.mjs` de cada
  app por su URL de fichero en el proyecto: la carpeta publicada sirve en la máquina que la publicó,
  y así lo dice la página. `deploy` deja en la carpeta `start.mjs` (sirve la versión de `current`)
  y `undo.mjs` (vuelve a la anterior), y no da URLs: no hay ninguna hasta que alguien arranca
  `start.mjs`. La app de prueba es `examples/connector-folder/demo`, en el workspace, y publica en
  su propia carpeta `published/`, ignorada por git. Probado a mano con la CLI del repo: `add` (con
  la línea de conector de terceros), `build`, `preview` (`200` con `ETag`, `304`, la página de cada
  petición con nonce, `404`), `deploy --dry-run`, dos `deploy` (el secreto solo en el primero),
  `--json`, `--env staging`, `undo.mjs` y `start.mjs` sirviendo la carpeta.
- **La documentación.** «Escribir un conector» copia cada fichero del ejemplo entero; los dos
  trozos de sus tests (el `DeployIo` falso y el test de la primera publicación) llevan
  `data-excerpt` en su `<ui-code>`, y su test comprueba que aparecen dentro del fichero en vez de
  ser iguales a él. En `/docs/reference/deploy` cada export tiene un `<h3>` con su nombre en
  kebab-case como `id` (`header-plan` es la función y `header-plan-type` el tipo). Las salidas de
  publicar en Cloudflare con versión (`version 3f2a9c1e-…`, en «Conectores» y «Cloudflare») son
  de muestra hasta la fase 5, que las cambia por las de la publicación real; las de `--dry-run`,
  `--env`, `FUD1631` y `--json` de la página de `fudic deploy` son de una ejecución real. Sin la
  ronda de notas previa de la skill `capitulo-web`: Pedro pidió no pararse, y lo que lleva cada
  página ya lo fija §4.4.
- **Criterio 6, publicado (2026-12-17).** La web, dos veces con `--env staging`: el Worker
  `fudic-staging`, el secreto creado en la primera y no en la segunda, las versiones `ee131ee2` y
  `5d0efe03`; `wrangler rollback --name fudic-staging` dejó activa `ee131ee2`. Producción, sin
  tocar. Sus salidas sustituyen a las de muestra en «Conectores» y «Cloudflare».
- **El mapa del Worker, solo con `build.sourcemap` (hallazgo 154).** Publicando salió que cada
  `fudic deploy` subía 1,9 MB de `worker.js.map` aunque la app no pidiera mapas: el conector
  fijaba `upload_source_maps: true`. `BuiltApp` gana `sourcemap` (campo opcional nuevo: no sube
  `CONTRACT`), el build lo escribe con el `build.sourcemap` de la app, y Cloudflare pone
  `upload_source_maps` a `true` solo si alguna app del grupo lo pide; otro valor en el fichero de
  Wrangler es `FUD1611`. Los mapas del build de servidor siguen en `.fudic/edge`, en local, para los
  errores en Node. La lentitud de fondo era la subida de esta conexión, unos 10 KB/s a cualquier
  servidor.
