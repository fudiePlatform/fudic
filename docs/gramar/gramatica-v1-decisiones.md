# Gramática v1 — Decisiones de diseño

Compendio de las decisiones tomadas durante la definición de la sintaxis Razor adaptada a JS/TS para el compilador. Sirve como referencia de implementación del parser. Numeración 1-62 (v1) + 63-66 (`@code`; 63-65 **retiradas**, ver sección 8) + 75-80 + 81-90 (layouts, sección 12) y siguientes hasta 155; el índice del final es la lista completa. Las 67-74 y 142-153 son de props y viven en [props-spec.md](../sdd/props-spec.md).

Convenciones de notación EBNF extendida usadas a lo largo del documento:

- `MAYÚSCULAS` → tokens terminales o clases de caracteres.
- `minúsculas` → no-terminales.
- `?` `*` `+` como de costumbre.
- `[...]` → clase de caracteres.
- `&(...)` → lookahead positivo (no consume).
- `!(...)` → lookahead negativo (no consume).
- `{mode: ...}` → modo del parser (html, js, svg, etc.).

---

## Sección 1-5. Reglas de transición del `@`

En modo HTML, el parser distingue cinco casos mirando el siguiente carácter tras `@`:

```
at_construct
  : AT AT                             // escape literal: emite "@"
  | AT STAR comment_body STAR AT      // comentario @* ... *@
  | AT LBRACE js_block RBRACE         // bloque de código inline @{ ... }
  | AT keyword_control ...            // @if, @foreach, @for, @switch, @code...
  | AT explicit_expression            // @(expr)
  | AT implicit_expression            // @foo.bar  (solo camino de propiedades)
  ;

implicit_expression
  : identifier ("." identifier)*      // sin ?., sin llamadas, sin índices, sin ! ni genéricos
  ;
```

### Decisiones

**1.** `@@` → `@` literal (escape doble-arroba). Se cumple en las **dos** posiciones desde
BUG-14: en un valor de atributo lo resuelve el parser (`AttributeValuePart` no tiene nodo de
escape); en contenido, el `AtEscapeNode` se queda en el AST con su span —lo leen el LSP y el
formateador— y es el emit quien lo convierte en el carácter al construir el run de texto.
En el cuerpo de un `<style>` sale verbatim, y es lo correcto: ahí `@@` es CSS (BUG-08 §4).

**2.** Punto final de frase no pertenece a expresión implícita si no le sigue identificador. `@foo.` emite `@foo` + `.`.

**3.** La expresión implícita es **solo un camino de propiedades**: `identifier ('.' identifier)*`.
Todo lo demás —optional chaining `?.`, llamadas, índices `[...]`, non-null `!` y genéricos— exige
expresión explícita `@(...)`. `@user?.name` se lee como implícita `user` seguida del texto
literal `?.name`; la forma correcta es `@(user?.name)`. (Cerrado en SDD-04, opción A.)

**4.** Non-null assertion TS `!` **no** soportado en expresión implícita. Si se necesita, usar explícita: `@(user!.name)`.

**5.** (Consecuencia, no decisión.) Genéricos TS en llamadas (`foo<T>(x)`) obligan a expresión explícita por el conflicto con `<` de HTML.

**6.** Delegación a Oxc en explícita: estrategia (a) — balanceador propio cuenta delimitadores (strings, templates, regex literals, comentarios) hasta el `)` de cierre, luego pasa el substring a Oxc para validar. Migración futura a (b) si Oxc expone modo de parsing de expresión con delimitador.

**7.** Heurística de email mantenida: si el `@` está precedido inmediatamente por carácter identificador (forma palabra con lo anterior), se trata como literal. Permite `user@dominio.com` en texto sin escape.

**Regla de precedencia entre 1 y 7.** El escape `@@` (decisión 1) se evalúa **antes** que el
lookbehind de email (decisión 7). Es decir: al encontrar un `@`, el parser mira primero si el
carácter siguiente es otro `@`; si lo es, consume la pareja y emite el literal `@`, sin consultar
el carácter anterior. Sólo si no hay `@@` se aplica el lookbehind de email. Consecuencia
normativa: `a@@b` produce el literal `a@b` (nunca `a@` + interpolación de `b`).

**8.** Atributos con `@` exigen comillas. `href=@url` es error; `href="@url"` correcto.

---

## Sección 6. Construcciones de control de flujo

Patrón general: keyword tras `@`, cabecera JS entre paréntesis cuando aplica, cuerpo entre llaves en modo HTML. El parser mantiene una pila de modos que alterna HTML ↔ JS en cada transición.

### Decisiones

**9.** `@else` y `else` ambas válidas. El parser acepta la forma sin `@` porque el contexto lo
permite. Esta doble forma es **exclusiva de `else`**: `case` y `default` van **siempre sin `@`**.
`@case` / `@default` no existen — un `@case` resolvería como expresión implícita `case` seguida de
texto (`case` no está en el conjunto cerrado de keywords de SDD-04) y produciría un error críptico.

**10.** Entre `}` del `if` y `else` se permiten whitespace y comentarios `@* *@`.

**11.** `@foreach` separado de `@for`. Iteración declarativa (`for...of`) usa `@foreach`; iteración con índice usa `@for`.

**12.** `for...in` rechazado, pero **como regla semántica, no sintáctica** (matizado en SDD-06).
La cabecera de `@foreach` es JS **opaco** para el parser Razor: el balanceador localiza el `)` de
cierre y delega el substring a Oxc. Distinguir `for...of` de `for...in` exige el AST JS, así que
el rechazo lo emite la fase semántica (SDD-11/12), no el parser. Si se necesita `for...in`, usarlo
dentro de `@{ ... }` con iteración manual.

**13.** Sin `@break` / `@continue` en sintaxis Razor. Si se necesita, dentro de `@{ ... }`.

**14.** `@switch` sin fall-through. Cada `case` es implícitamente independiente (semántica tipo Rust/C# moderno).

**15.** Expresiones arbitrarias permitidas en `case` (cualquier `js_expression`).

**16.** `@{ ... }` solo JS, sin HTML anidado en v1. Para emitir markup condicional, usar `@if`.

**17.** Variables declaradas en `@{ ... }` tienen scope léxico del bloque contenedor.

**116.** **`@{ ... }` corre en su sitio, en toda pasada de render, y lo que asigna es del scope
de fuera.** Dos mitades de la misma regla, cerradas en [BUG-28](../sdd/bugs/BUG-28-bloque-en-linea-nunca-emitido.md):

*(a)* Las sentencias se ejecutan **en el punto del template donde están escritas**, en orden de
documento, en las **dos** ramas y en las **tres** pasadas del cliente —crear, hidratar y
actualizar—. Hidratar las ejecuta aunque no pinten ningún nodo: dejan el scope de alrededor en
el estado que lee el resto del recorrido, y una instancia hidratada tiene que acabar con las
mismas variables que una creada. Actualizar las ejecuta porque una actualización también es un
render.

*(b)* Un nombre que el cuerpo de un bloque **asigna** es estado compartido con el scope
contenedor —la 17 leída del derecho—, así que se lee y se escribe por la closure y **no** se
pasa por parámetro al bloque. Un parámetro es para lo que la actualización puede volver a
traer; una escritura sobre un parámetro se pierde al terminar la llamada.

Es la regla de la que depende el `@while` canónico de la 91: su cursor vive fuera del bucle, el
cuerpo lo avanza con un `@{ cur = cur.next; }` y el template lo resiembra con otro por delante,
porque un `@while` termina consumiendo estado y la pasada siguiente lo encuentra gastado.

> Las decisiones **79** y **80** cierran también reglas de control de flujo (cerradas en SDD-06),
> pero llevan numeración al final de la serie para no romper la existente. Se enuncian aquí:

**79.** **El `}` crudo siempre cierra el bloque.** Dentro del cuerpo en modo HTML de una estructura
de control, un `}` literal en el texto termina el bloque sin excepción: no hay escape con barra
invertida ni heurística de "llave desbalanceada". Para emitir una llave literal en markup se usa
la **entidad HTML** `&#123;` / `&#125;` (decisión 49, que desde BUG-14 la **decodifica** en
compilación en vez de dejarla pasar: el nodo lleva la llave, no la entidad, y por eso el
cliente pinta lo mismo que el servidor).
Ejemplo: `@if (a) { <p>&#123;x&#125;</p> }` emite el texto `{x}` y el `}` final cierra el bloque.

**80.** **Corte del test de un `case`.** El test de un `case` se extiende hasta el **primer `:` a
profundidad 0** — profundidad 0 tanto de delimitadores (`()`, `[]`, `{}`, strings, templates,
regex, comentarios) **como de ternario** (`?` … `:`). Un `:` que cierra un ternario abierto no
termina la etiqueta. Ejemplo: en `case cond ? 'a' : 'b':` el primer `:` pertenece al ternario y el
segundo es el que corta el test.

**91.** **`key (…)` es obligatoria en todo bucle.** `@foreach`, `@for` y `@while`
llevan, **tras el paréntesis de la cabecera y antes del cuerpo**, una cláusula `key (expr)` cuya
expresión identifica la iteración. Sin ella el compilador para (`FUD0540`). No hay default
—ni el índice, ni la identidad de objeto—: un default aquí es una reconciliación incorrecta que
nadie ve hasta que la lista se reordena, y entonces aparece como estado pegado a la fila
equivocada. La expresión se evalúa en el scope del cuerpo, así que ve lo que declara la cabecera.

```razor
@foreach (const { id, name } of rows) key (id) { … }
@for (let i = 0; i < n; i++)          key (i)  { … }
@while (cur !== null)                 key (cur.id) { … }
```

> El `@while` es el único de los tres cuya cabecera no declara nada, así que su cursor vive
> fuera del bucle: el cuerpo lo avanza y el template lo resiembra por delante, los dos con un
> `@{ ... }`. Lo cierra la **decisión 116**.

**92.** **La key va en la cabecera, no en un elemento.** La vía de React —`key` como atributo del
elemento raíz del bloque— exige que el bloque **tenga** un raíz único, y un cuerpo con dos
elementos hermanos, o con solo texto, no lo tiene. En la cabecera el cuerpo puede ser cualquier
cosa.

**93.** **La key va FUERA del paréntesis, no dentro.** La cabecera se manda a Oxc tal cual, y esa
validez JS es lo que hace que el header no necesite tratamiento propio. La vía de Angular
(`; track expr` dentro del paréntesis) obligaría a partir el header antes de parsearlo, y en el
`for` clásico (`@for (let i = 0; i < n; i++)`) el `;` ya está tomado: habría que contar
separadores según el constructo. Fuera del paréntesis, `key (…)` es un grupo balanceado más y la
misma forma sirve para los tres bucles.

**94.** **`@if` y `@switch` no llevan key**, y escribirla es error (`FUD0542`). No iteran: su
instancia es una o ninguna, y su identidad es la rama tomada.

**95.** **Una key duplicada no es un error de compilación.** Depende de los datos, que el
compilador no ve. El comportamiento queda fijado y es determinista: gana la primera aparición y
la segunda se trata como una fila nueva. El aviso en desarrollo es del runtime.

### Gramática de referencia

```
if_stmt
  : AT "if" WS* LPAREN js_expression RPAREN WS* html_block
    (else_gap AT? "else" WS+ "if" WS* LPAREN js_expression RPAREN WS* html_block)*
    (else_gap AT? "else" WS* html_block)?
  ;

else_gap                                  // decisión 10
  : ( WS | razor_comment )*
  ;

foreach_stmt                              // decisiones 91-93
  : AT "foreach" WS* LPAREN js_for_of_header RPAREN WS* key_clause WS* html_block
  ;

for_stmt                                  // decisiones 91-93
  : AT "for" WS* LPAREN js_for_header RPAREN WS* key_clause WS* html_block
  ;

while_stmt                                // decisiones 91-93
  : AT "while" WS* LPAREN js_expression RPAREN WS* key_clause WS* html_block
  ;

key_clause                                // OBLIGATORIA en los tres bucles (FUD0540);
  : "key" WS* LPAREN js_expression RPAREN // prohibida en if/switch (FUD0542, decisión 94)
  ;

switch_stmt
  : AT "switch" WS* LPAREN js_expression RPAREN WS*
    LBRACE WS* switch_case* WS* RBRACE
  ;

switch_case                               // `case`/`default` SIEMPRE sin AT (decisión 9)
  : "case" WS+ case_test COLON html_content*
  | "default" WS* COLON html_content*
  ;

case_test                                 // decisión 80
  : js_expression                         // corta en el 1.er ':' a profundidad 0
  ;                                       // de delimitadores Y de ternario

code_inline_block
  : AT LBRACE js_statements RBRACE      {mode: js}
  ;

html_block
  : LBRACE html_content* RBRACE         {mode: html}
  ;
```

---

## Sección 7. Interpolación y bindings en contexto HTML

### Decisiones

**18.** Escape HTML automático por defecto en toda interpolación. Primitiva explícita `@raw(expr)` para optar out, combinada con tipo marcador `TrustedHTML` (detección por compilador). **Precisada por la 154.**

**154.** **`@raw` es el único contenido de su elemento, y solo pinta HTML marcado** (SDD-54). `<div class="post">@raw(html)</div>`: el elemento es dueño de todo su contenido —texto en blanco y comentarios Razor alrededor se descartan—, la hidratación lo adopta sin entrar en él y una actualización reescribe ese contenido y nada más. Junto a otro contenido, directamente en la raíz de la sombra o en el cuerpo de un constructo es `FUD0990`. La marca va en el **valor**, como `trustedUrl`: `trustedHtml(s)`, de `@fudic/dom`, devuelve un `TrustedHTML`; `htmlOf` escribe el HTML de un valor marcado y escapa como texto cualquier otro, y es la misma función en servidor (`SsrDom.setHtml`, verbatim) y navegador (`innerHTML`). La detección por compilador es TypeScript: la proyección pide un `TrustedHTML` y un `string` es `TS2345`, en el editor y en el build. *Por qué no marcadores de comentario para mezclarlo con texto: el navegador puede parsear el HTML en otro número de nodos que el servidor, y la variante de dos comentarios queda para cuando haga falta (Pedro, 2026-10-13).*

**19.** Interpolación solo de primitivas escalares (`string`, `number`, `boolean`, `bigint`). `null` y `undefined` → string vacío. Array y objeto → error (compilación si detectable, runtime si no).

**20.** Atributos: concatenación uniforme de partes. Caso totalmente dinámico y caso parcialmente dinámico tratados igual; el emit optimiza.

**21.** Atributos booleanos HTML estándar (`disabled`, `checked`, `readonly`, etc.): si `expr` es falsy, omitir atributo; si truthy, emitir sin valor.

**22.** `class:foo="@x"` y `style:foo="@x"` como sintaxis condicional dedicada (estilo Svelte). `class=` y `style=` sin magia (string puro). No se soporta sintaxis tipo Vue con array/objeto mágico.

**23.** ~~Property binding exige valor `@...`. `.value="hola"` es error; `.value="@('hola')"` correcto.~~ — **derogada por BUG-16** (2026-08-07). Con el punto como **única** vía de prop sobre un componente (41.c), exigir `@` dejaba fuera el caso más común de todos: `.tone="info"`. El valor de un `property_binding` toma ahora la misma forma que la de un atributo —constante, expresión o nada (`.disabled`, decisión 44)—, y `FUD0090` se retira.

**24.** Property binding sin concatenación. Un único `at_construct` o error (`FUD0091`). **Precisado por BUG-16:** el error ya no degrada el binding a atributo plano. Un prop escondido del editor por tener el valor mal escrito no ayuda a nadie: sigue siendo un prop, y sigue completándose como tal.

**25.** Property binding case-sensitive, tal cual. `.innerHTML`, `.textContent`.

**26.** ~~Handler de evento puede ser referencia (`@click="@handler"`) o lambda (`@click="@(e => ...)"`). Si evalúa a función, se llama con `(event)`; si evalúa a otra cosa, error.~~ — **revisada por la 96** (2026-08-06). La forma *factory* que SDD-15 §4.5 derivó de esta decisión (una `CallExpression` invocada al suscribir, con handler declarado curried) **se retira**: ningún framework la usa como sintaxis de template y obligaba a escribir `const del = (id) => (e) => {…}` para ahorrar un frame por disparo. Ver 96–98.

**96.** **Un event binding es una invocación, y recibe `$event` más los datos que se le escriban.**
Lo que va a la derecha del `=` se **llama en el disparo**, no al suscribir. `$event` es la
variable que el compilador inyecta con el evento nativo; el resto de argumentos son datos del
punto de uso. El handler se declara **plano**:

```razor
@click="@del($event, item.id)"        <!-- function del(ev, id) {…}  -->
@click="@del(item.id)"                <!-- function del(id) {…}      -->
@click="@del($event)"                 <!-- function del(ev) {…}      -->
@click="@del()"                       <!-- function del() {…}        -->
```

Es la forma de Angular y de Vue, y es la que un developer ya trae aprendida. **No hay handler
curried**: si alguien quiere una función que devuelve una función, que la llame como tal — el
compilador no le da un significado especial.

**97.** **`$event` es del compilador, no del usuario.** Encaja en la reserva del prefijo `$`
(SDD-15 §4.7): el usuario no puede declarar identificadores que empiecen por `$`, y `$event` es
exactamente una variable que el compilador inyecta. Solo tiene sentido dentro de la lista de
argumentos de un event binding; fuera es un identificador libre como cualquier otro y no se
sustituye.
*Enmendada por la 178: `$value`, el valor del control que disparó el evento, vive junto a `$event`.*

**98.** **La referencia desnuda sigue valiendo.** `@click="@toggle"` —sin paréntesis— suscribe
`toggle` tal cual, y el DOM lo invoca con el evento nativo. Es la única forma de un solo frame y
no cuesta nada al que la escribe: es el caso «no necesito datos del punto de uso». Con paréntesis
(`@toggle()`) es una invocación y entra en la 96, que es lo mismo que hace Angular.
*Enmendada por la 173: en `@fudic:result`, `@fudic:error` y `bus:`, la referencia recibe el
`detail` del evento.*

**99.** ~~**La expresión implícita admite una llamada, y solo en el valor de un `@evento` o de
un `bus:`.**~~ — **derogada por la 100**, que la absorbe: la cadena admite la llamada en
cualquier posición, así que el caso especial del valor de un evento deja de existir. Se
conserva el texto porque explica por qué la 100 existe.

**99 (texto original).** **La expresión implícita admite una llamada, y solo en el valor de un `@evento` o de
un `bus:`.** La 96 se escribe `@click="@del($event, item.id)"`, y una expresión implícita es
—decisiones 2, 4 y 5— *solo* un camino de propiedades: se corta en el `(`. Sin esta decisión
la 96 no se puede escribir, y la única forma que parseaba era `@click="@(del($event, item.id))"`,
que es ceremonia alrededor del caso normal: lo que uno escribe es `@fn` o `@fn(...)`, no
`@(fn(...))`.

Regla: tras el camino de propiedades, un `(` **adyacente** abre el balanceador (`scanParens`) y
el grupo entra en la expresión. Es la misma adyacencia que ya rige en `@raw(` — `@del (x)` sigue
siendo el camino `del`, porque una expresión implícita no cruza espacios—. Un `)` dentro de una
cadena no cierra: el boundary lo pone el balanceador, no un `indexOf`.

**Solo en esa posición**, y es la 29 aplicada: en contenido, `@total(x)` sigue siendo la
interpolación `total` seguida del texto literal `(x)`, que es lo que hoy significa y lo que la
gente escribe en prosa. En valor de un binding de handler no hay ambigüedad posible: ahí una
llamada es siempre una llamada.

**100.** **La expresión implícita es una cadena, no un camino.** Detrás del identificador
inicial se admiten, repetidos y en cualquier orden: `.nombre`, `?.nombre`, `( … )` balanceado y
`[ … ]` balanceado. Se corta —en silencio, como siempre— ante cualquier otra cosa. Retira la
decisión 99 (el sufijo único al final de un evento) y precisa la 29.

```
@post.author.name        @items[0].title        @del($event, item.id)        @a?.b?.()
```

**101.** **La adyacencia manda.** La cadena nunca cruza un blanco: `@del (x)` es el camino `del`
seguido del texto ` (x)`. Es la regla que `@raw(` ya seguía, y es lo que mantiene viva la prosa:
en contenido, `@total (x)` sigue leyéndose como uno escribe.

**102.** **El `.` colgante se anota, no se consume.** `@data.` sigue siendo la expresión `data`
más un punto literal en la salida (decisión 2 intacta), pero el nodo recuerda dónde estaba ese
punto para que el editor pueda ofrecer los miembros. Un `?.` colgante, igual. Es la única
decisión de esta tanda que existe **solo** para el editor: el instante en que se pide el
completado es exactamente aquel en que el punto está escrito y el nombre no.

**103.** **Un valor de atributo puede ir sin comillas si es una sola expresión `@`.**
`.prop=@name`, `@click=@onClick($event)`, `class:on=@active`. Termina donde termina la cadena
—el `>` cierra el tag donde debe—, y `FUD0056` sigue vivo para todo lo demás: `id=foo` sigue
siendo un error. Es una excepción **a la decisión 8**, no su derogación.

**104.** **`@( … )` es para expresiones que no son cadenas, y para nada más.** Operadores,
`new`, ternarios, plantillas: `@(1 + 1)`, `@(n.toFixed(2))`,
`@(a ? b : c)`, ``@(`Hola ${data.nombre}`)``. Todo lo que sea **acceder a algo que el fichero
declara** —una señal, una prop, una función, un `data`, con sus puntos, sus llamadas y sus
índices— se escribe con el `@` desnudo. Los paréntesis no son una alternativa estilística de la
cadena: son otra cosa. *Enmendada por la 137: fuera `await` —lo asíncrono se resuelve en
`load()` o en `@code`— y el ejemplo de `new Date()`, que da un valor distinto en cada lado.*

**105.** **El valor de una `.prop` admite un literal escalar desnudo.** Tras el `=` de una
`.prop`, sin comillas, valen un `@` (decisión 103) **o** un literal escalar: número —con signo,
decimales y exponente—, `true`, `false`, `null` y `undefined`.

```
<app-input .id=0 .ratio=-1.5 .visible=true .nota=null>
```

Tres fronteras, y las tres importan:

- **Un identificador no es un literal.** `.name=Hello` sigue siendo `FUD0056`. Un nombre desnudo
  es como se leería una variable, y en fudic una variable se lee con `@`; admitirlo aquí haría
  que los mismos caracteres fueran una cadena en un sitio y una lectura en otro.
- **Una expresión tampoco.** `.id=1+1` sigue siendo `FUD0056`: una expresión desnuda terminaría
  en el primer espacio, y para eso está la 104.
- **Solo la `.prop`.** `id=0` sin punto es HTML, donde todo valor es una cadena y las comillas
  son la regla; y `@click=0` tampoco, porque a la derecha de un evento va un listener.

Las comillas no cambian de significado: `.name="Hello"` es la cadena `"Hello"`, como siempre —y
por tanto `.id="0"` es la cadena `"0"`, que en una prop `number` es un error de tipo, no un
número escrito de otra forma.

**27.** Sin modificadores de evento. El handler es función JS normal; `preventDefault`/`stopPropagation` se llaman en código.

**28.** Cualquier nombre de evento aceptado, incluidos custom events (`@my-event`). `@evento` es **siempre listener de host** (nombre literal). Para suscripción a eventos de bus entre componentes desacoplados, ver 28.a–28.d (`bus:`).

**28.a.** *Prefijo `bus:` — suscriptor declarativo.* `bus:carrito="@onCarrito($event)"` (la regla de la 96) registra un listener en el **ancestro común de página (`document`)**, no en el host, con el host como contexto del handler (emisor y suscriptor son hermanos: un evento que burbujea desde el emisor nunca entra en el host del suscriptor). `bus:` es **prefijo de binding reservado**, hermano de `class:`/`style:` (decisión 22); no es atributo con `:` literal (decisión 46).

**28.b.** *Dos formas del nombre bajo `bus:`.* `bus:carrito` (literal, `attr-name`) y `bus:(EVENTOS.carrito)` (expresión explícita para constante importada; el `(` tras `bus:` abre el balanceador, `scanParens`, y el tokenizer emite `explicit-expr`). El parser **solo distingue las dos formas y guarda el span**; la resolubilidad es semántica (28.c → SDD-12).

**28.c.** *(Regla semántica, no sintáctica — SDD-12.)* El nombre de evento —en `bus:X`/`bus:(X)` y en `emit(X, …)`— participa en **hidratación dirigida** solo si `X` resuelve estáticamente a **string literal** (constant folding de una rama: `const`/`as const` local o importado). Si requiere cómputo (`EVENTOS[k]`, template interpolado, retorno de llamada) **no es error**: funciona como listener DOM normal pero **no participa** en hidratación dirigida (permisivo). *Matching* emisor↔suscriptor **por valor de string resuelto** (mecanismo único): `bus:carrito` y `bus:(EVENTOS.carrito)`→`'carrito'` producen la misma entrada; sin identidad de símbolo.

**28.d.** *`@evento` vs `bus:evento` — opuestos, intención declarada no inferida.* `@carrito` = listener de host; `bus:carrito` = listener de `document`. Un mismo componente puede llevar ambos. El compilador **no infiere** cuál se quería por el nombre: la sintaxis lo declara, simétrico al `emit` del emisor.

**29.** (Consecuencia, no decisión.) `@` en posición de nombre de atributo activa event binding de host; en contenido/valor activa interpolación. El parser distingue por posición. El prefijo `bus:` activa el binding de bus.

### Gramática del binding de bus (sección 7)

```
bus_binding
  : bus_name WS* EQ WS* attr_quote AT handler attr_quote
  ;

bus_name
  : "bus:" identifier_with_dashes    // bus:carrito              (28.b) → attr-name
  | "bus:" explicit_expression_naked // bus:(EVENTOS.carrito)    (28.b) → explicit-expr
  ;
```

`explicit_expression_naked` es `(expr)` **sin `@`** (el prefijo `bus:` ya abre el binding, como `class:`); balanceador vía `scanParens`, delegado a Oxc (decisión 6). El tokenizer (SDD-03) emite `attr-name` para la forma literal y `explicit-expr` para la forma expresión; SDD-07 lo clasifica como `BusBinding`. Resolución a literal y matching por valor (28.c) → SDD-12.

**30.** `ref="@var"` acepta solo identificador simple. Expresiones complejas no soportadas en v1.

**31.** `ref` dentro de bucle (`@foreach`, `@for`, `@while`) → error de compilación. Ampliación futura posible con sintaxis dedicada si se necesita.

**155.** **La variable de un `ref` la declara el autor, y el compilador solo le asigna el nodo** (SDD-54). `let campo: HTMLInputElement | null = null;` en `@client`, y `<input ref="@campo">` en la vista. La asignación va en el enganche (`$s`), donde convergen crear e hidratar, así que la variable tiene el nodo por cualquiera de los dos caminos; vuelve a `null` con los desmontajes. Dentro de un `@if`/`@switch` lo hace el bloque con su propio enganche, y un `ref` no es dependencia del bloque: un parámetro por valor se tragaría la escritura. El valor de un `ref` no es una lectura de la vista —el servidor no lo evalúa—, así que una variable de `@client` ahí no es `FUD0907`.

**108.** **`control` es un atributo reservado, con valor de expresión `@`.** Es de la familia
de `ref` (decisión 30), no de `class:`/`bus:` (22, 28.a): esos son **prefijos** porque llevan
un nombre detrás del `:`, y aquí no hay nada que nombrar — el nodo del formulario lo dice la
expresión. `control="title"`, sin `@`, es `FUD0590`; es además la forma que usaba el prototipo
(`control:="title"`), así que el diagnóstico enseña la migración.

```
<input control="@f.title">          <!-- el nodo es @f.title -->
<input control="title">             <!-- FUD0590            -->
```

A diferencia de `ref`, el valor **no** se limita a un identificador simple: `@f.seo.canonical`
es una ruta y ese es su caso normal. Quien comprueba que la ruta existe y es del tipo que el
elemento espera es TypeScript sobre la proyección (SDD-23), no el emit.

**109.** **El elemento decide qué se enlaza**, y son cuatro casos y no más:

| Elemento | Qué se espera | Qué significa |
|---|---|---|
| `<form>` | un `Form<S>` | estado del formulario: tocado, foco, resumen |
| `input` / `textarea` / `select` | un `Control<T>` | el enlace de **esa** forma de elemento |
| un tag de componente | un `Control<T>` o un `Form<S>` | cruza la referencia como prop (112) |
| cualquier otro elemento | un `Form<S>` | un grupo: agrupación de errores |

Un grupo se enlaza a **lo que el autor quiera** —un `<fieldset>`, un `<div>`, una `<section>`—.
No hay elemento privilegiado: lo que el enlace aporta es semántica de agrupación de errores, y
dónde caiga es maquetación. Sobre un `<input>` cuyo `type` no porta valor de usuario
(`submit`, `reset`, `button`, `image`) o no está soportado (`file`) es `FUD0592`.

Un `type` **dinámico** (`type="@t"`) sí se enlaza, y esta decisión lo dice desde
[BUG-25](../sdd/bugs/BUG-25-control-sin-editor.md): la forma se decide en el momento del
enlace con `bindByType`, la séptima función de `@fudic/forms/dom`. No devuelve al bundle la
tabla que la forma estática quita —la importa **el chunk del componente que la escribe**, y una
ruta que nunca escribe un `type` interpolado sigue sin verla—, y es lo que permite que **un**
control-componente envuelva todas las formas de `<input>` en vez de una por forma. Su enlace se
rehace cuando el `type` cambia, igual que cuando cambia el nodo.

**110.** **Un nodo se enlaza a un elemento y solo a uno dentro del mismo componente.** Dos
`control` con la misma expresión en el mismo fichero es `FUD0591`. Dos vistas del mismo valor
no es un caso de formulario: es un caso de interpolación, y para eso está `@f.title()`.

**La única excepción es `<input type="radio">`**, y no es una excepción del compilador sino del
elemento: un grupo de radios son N elementos que expresan **un** valor. Varios `control` con la
misma expresión son legítimos si **todos** son radios; mezclar un radio con cualquier otro
elemento vuelve a ser `FUD0591`.

**111.** **`<template shadowrootmode="open" formassociated>` marca un control-componente.** El
marcador es de compilación: el navegador nunca lo ve —un atributo desconocido en un
`<template>` es inerte— y el compilador lo consume. **No inventa nada del estándar**: `static
formAssociated` lo lee el navegador al *definir* la clase, así que ninguna forma declarativa
puede producirlo hoy; el atributo solo dice de qué clase hereda lo que se emite. Fuera del
`<template shadowrootmode>` raíz de un componente —en un template anidado o en modo página— es
`FUD0593`.

> **Cambio (Pedro, 2026-12-29).** Un control-componente **ya no se levanta al cargar la página**. Sigue el principio
> de Fudic: se descarga al entrar en pantalla y se levanta al tocarlo. Va en `fud-controls`, no en `fud-eager`, y el
> runtime lo levanta también cuando se envía su formulario. Solo sube al cargar el que recibe de fuera su nombre, su
> descripción o su estado (`<label for>`, `aria-*`, `<fieldset>`): la accesibilidad no espera.

**112.** **Sobre un tag de componente, `control` cruza la referencia del nodo como prop.** El
hijo recibe el `Control<T>` y lo enlaza a su `<input>` interno con las mismas reglas de la 109.
Convive con la **decisión 151** —ninguna signal cruza el shadow boundary— y no la deroga: lo que
151 prohíbe es que el emit construya un grafo reactivo **implícito** entre padre e hijo, y aquí
lo que cruza no es estado de render del padre sino el **modelo**, nombrado explícitamente por el
autor en el punto de uso; el hijo se suscribe por su cuenta y no se emite `u` para ese prop.

**113.** **El marcado del error lo emite el compilador; el runtime solo escribe su texto.** Por
cada control enlazado el emit deja en el markup —y por tanto en el HTML que sale de SSR— el
hueco del error con un id estable derivado de la identidad del nodo, y el `aria-describedby`
que lo apunta **siempre**, esté vacío o no. Es la invariante que hace que un formulario tenga la
misma accesibilidad haya hidratado o no.

> **Enmendada por la 130** ([BUG-41](../sdd/bugs/BUG-41-el-error-que-no-se-va.md)). El elemento ya
> no lo fabrica el compilador: lo escribe el autor con `error="@nodo"` donde quiera. Sigue en pie
> lo que importa de la 113: el runtime solo escribe texto, y SSR e hidratación dan el mismo HTML.

**130.** **`error="@nodo"` marca el elemento que habla por un nodo** (`FUD0596`–`FUD0599`).
Atributo reservado de la familia de `control` (108): `control` dice qué elemento EDITA un nodo,
`error` qué elemento DICE su error. El elemento, su etiqueta y su sitio son del autor; el
compilador solo añade atributos —el `id` si no lo trae (derivado del nodo, como en la 113), el
`aria-describedby` del elemento enlazado (o de todos los radios del grupo) apuntándolo, y
`aria-live="polite"` si es el resumen de un `<form>` y el autor no puso uno—. Un marcador de un
control muestra su error cuando está tocado; el de un `<form>` o un grupo, su resumen. **Sin
marcador no se emite nada**: ni elemento ni `aria-describedby`. El marcador y su control viven en
el **mismo bloque** (rama de `@if`, caso de `@switch`, `@section`, `@snippet`), porque la
llamada de enlace nombra a los dos; y dentro de un control-componente, porque
`aria-describedby` no cruza un shadow root.

**114.** **`control` dentro de un bucle (`@foreach`, `@for`, `@while`) es error** (`FUD0594`).
Es la decisión 31 aplicada por la misma razón que a `ref`: la expresión enlazaría N elementos al
mismo nodo. Las colecciones de controles están fuera de v1, y cuando entren traerán su propia
forma de nombrar la fila.

**115.** **Un nodo se enlaza dentro de SU formulario, y en ningún otro sitio** (`FUD0595`).
Un `control` necesita un `<form control="…">` por encima en la misma plantilla. La regla nació
en [BUG-25](../sdd/bugs/BUG-25-control-sin-editor.md), del caso que la 108 no prohibía: un
`<input control="@f.alias">` dentro de un `<form>` que fudic no conoce. Eso no es interop, es
incoherencia —el valor que el usuario teclea vive en `f`, el formulario que el navegador envía
lee el DOM, y los dos solo coinciden porque `setFormValue` copia uno en el otro bajo un `name`
que no usa nadie más del lenguaje—. Con la regla, `name` deja de ser vocabulario.

**La excepción es el control-componente**, y es toda la mitad entre ficheros: un
`<template shadowrootmode formassociated>` enlaza un nodo que no ha nombrado —se lo pasa el
padre con `control="@f.alias"` (112)— y su plantilla no tiene `<form>` cerca. Exigirlo ahí
haría ilegal el patrón sobre el que está construido SDD-34. El sitio del cruce **sí** se
comprueba, en el fichero donde está el `<form>`: una pregunta léxica, hecha dos veces, cubre la
cadena entera.

**117.** **Prefijo `delegate:nombre` — el marcador de delegación.** *(Enmendada por la 176: admite la lista de eventos a los que sirve.)* Atributo **sin valor**,
hermano de `bus:`/`class:`/`style:` (decisiones 22, 28.a), admitido **solo** dentro del cuerpo de
un `@foreach`/`@for`/`@while`, y donde `nombre` es un binding declarado por la cabecera de ese
bucle. Marca que ese elemento entrega la identidad de su fila a un handler de un ancestro.

```
<div @click=@fn($event, $day)>
  @foreach (const day of days) key (day.id) {
    <div class="cell" delegate:day>@day.n</div>
    <button delegate:day>✎</button>
  }
</div>
```

**118.** **`$nombre` es del compilador, igual que `$event`.** *(Enmendada por la 177: la fila se lee sin `$`.)* Vive en la reserva del prefijo `$`
(decisión 97) y solo aparece en la **lista de argumentos** de un event binding. En el dispatch se
resuelve al valor que tenía la fila del marcador que se pulsó — no a un string, no a un índice:
el objeto, con su tipo.

**119.** **La unión es por nombre, no por posición.** `$day` se ata a `delegate:day`, y un
marcador al **ancestro más cercano cuyo handler mencione `$day`**. Ni el orden de los atributos
ni la profundidad del anidamiento deciden nada. Un elemento puede llevar varios marcadores
(`delegate:row delegate:tag`) cuando hay bucles anidados.

**120.** **Un handler que menciona `$nombre` no se invoca fuera de una fila.** Si el evento nace
donde no hay marcador —el padding del contenedor, un título suelto— el handler no se llama. Es lo
que hace que `$day` sea `Day` y nunca `Day | undefined`. Un handler que **no** menciona ningún
`$nombre` es un listener normal y no cambia en nada.

**121.** **`delegate:` no deja rastro en el DOM.** No emite atributo, ni en servidor ni en
cliente. Coherente con las decisiones 91–93: la identidad de una fila es la `key` del autor, no
algo escrito en el HTML. Es la diferencia con el patrón manual `data-*` + `closest()`, donde el
tipo se pierde al serializar y hay que reconstruirlo con un `Number(...)`.

---

## Sección 8. Bloques de código `@code`

Un solo contenedor `@code` a nivel documento, con tres regiones posibles: zona neutra, `@server`, `@client`.

### Decisiones

**32.** `@server` y `@client` como sintaxis Razor genuina dentro de `@code`, no como marcadores léxicos. El parser del framework reconoce la estructura externa; el contenido de cada sub-bloque se delega a Oxc como fragmento JS independiente.

**33.a.** Regiones `@server` y `@client` **no anidables**. Error de compilación si se anidan.
Anidada es la región, no su nombre: un `@server`/`@client` escrito en un comentario, en una cadena,
en una plantilla o en un literal de expresión regular **no es un marcador** y no es error (BUG-30).
Un comentario no puede cambiar el significado de nada — la misma regla que la 35.a sostiene para el
comentario Razor dentro de `@code`.

**33.b.** Máximo un `@server` y un `@client` por `@code`. Cero de cualquiera también válido. Repetir la región es error.

**33.c.** Imports permitidos dentro de regiones. El compilador los eleva al top del bundle correspondiente (SSR o cliente) durante emit. En zona neutra solo imports compartidos (módulos puros sin side effects).

> **Precisión (SDD-38).** Un módulo de servicio tiene exactamente un efecto al cargarse:
> inscribirse en el registro raíz. Eso **no** es lo que 33.c prohíbe —IO, estado global ajeno,
> orden de carga observable—: es determinista, idempotente y acotado a su propia clase, y dos
> cargas del mismo módulo dejan el registro como lo dejó la primera. Un módulo de servicio
> cumple 33.c y es un import legal en zona neutra.

**33.d.** Cero o un `@code` por componente.

**34.** Orden libre entre regiones; convención recomendada `@server` antes que `@client` se aplica en guía de estilo / lint, no en la gramática.

**63-65.** ~~`@client(estrategia)` — parámetro de estrategia de hidratación, whitelist cerrada
`eager|viewport|interaction|idle`, default `interaction`.~~ **Retiradas de v1.**

> **Motivo de la retirada.** Un componente se puede colocar donde el consumidor quiera, y su
> código **no debe declarar cuándo se hidrata**: la hidratación es un hecho **de página**, no de
> componente. Quien conoce la posición, la visibilidad y la prioridad de una instancia es la
> página, no la definición del componente. En consecuencia, la hidratación la gobierna el
> **capturador global** (`docs/sdd/SDD-17-hidratacion.md`), y `@client` no admite paréntesis ni
> parámetro alguno. De las cuatro keywords, `viewport` sobrevive únicamente como estrategia de
> **precarga de red (warm)** —traer el chunk antes de necesitarlo—, nunca como estrategia de
> hidratación. Los números 63-65 quedan **retirados y no reutilizables**, para no romper la
> numeración del resto.

**66.** `@server` **no** admite parámetro. El servidor no se hidrata. `@server(...)` es error de
sintaxis. Con 63-65 retiradas, `@client` tampoco admite parámetro: ambas regiones son ahora
simétricas (`@server { … }` / `@client { … }`) y cualquier paréntesis tras la keyword es error.

**122.** **`inject` y `provide` son legales en las tres zonas de `@code`, y la zona decide dónde
corre la línea.** Neutra en los dos lados, `@server` solo en el servidor, `@client` solo en el
navegador. No hay sintaxis nueva y no hay restricción: es responsabilidad de quien escribe, y la
zona ya dice todo lo que hay que saber. Un `inject` en `@server` alcanza lo que no puede viajar
—la base de datos, un token—; uno en `@client`, lo que solo existe en el navegador. Lo que el
compilador sí comprueba es la contradicción: proveer en un lado e inyectar en el otro
(`FUD0682`), y leer desde la plantilla un nombre que solo el servidor inyectó (`FUD0681`).

**123.** **Escribir un provider no cambia el nivel de un componente.** Solo `inject`, y solo en
la zona neutra o en `@client`, promueve a N3, por las reglas de hidratación que ya existen —un
término más en la disyunción, ni un orden nuevo ni una excepción a la cascada—. Un componente
que declara providers y no inyecta **sigue siendo nivel 1**: no lleva `data-fud-id`, no aparece
en `fud-tree` y no descarga chunk. Su factoría llega al navegador por otro camino (125).

**124.** **La jerarquía de contenedores es código emitido, nunca derivada del árbol de
elementos.** Ninguna resolución consulta el DOM: ni `getRootNode`, ni `.host`, ni `closest`, ni
`parentElement`. Hay dos razones y cada una basta. El ancestro dueño puede ser nivel 1 por la
123, así que trepar el DOM encontraría su elemento y **no** encontraría contenedor —o subiría un
nivel de más y devolvería la instancia global donde debía devolver la suya—. Y la cascada de
hidratación sube por **tag** y en post-orden, no por posición, así que cuando una instancia
despierta ni su padre ni su ancestro dueño tienen por qué estar vivos: se leería un árbol a
medio levantar. El servidor construye la jerarquía léxicamente mientras renderiza, le da
identidad numérica y la publica en `fud-ioc`; el navegador la reconstruye **en memoria** a
partir de ese mapa.

**125.** **El dueño de un token es el primer contenedor de la cadena con registro**; la raíz,
donde viven los `@Service`, es el último eslabón. **La factoría corre en el contenedor dueño**,
no en el que pidió, y de ahí sale gratis el invariante de vida: nadie puede depender de algo que
vive menos que él, porque un servicio de raíz que inyecta lo que declaró un componente no
encuentra registro y falla, en vez de capturar una instancia que morirá antes. Como el dueño
puede ser nivel 1 y no tener chunk, su factoría **no vive dentro de él**: vive en el módulo IoC
de la ruta, que se descarga solo si alguien de esa ruta inyecta.

**126.** **El contenedor raíz es la ruta** —una petición en el servidor, una página en el
navegador— y muere con ella. No hay un nivel «aplicación» por encima: fudic es SSR/SSG y la SPA
está enmascarada bajo el Service Worker, así que cada navegación vuelve a crear el documento y
con él el contenedor.

**127.** **Lo que cruza el cable son valores publicados bajo `token()`, nunca instancias de
servicio.** Es la decisión 151 aplicada al contenedor. Un `inject` en zona neutra corre en los dos
lados y construye **dos** instancias; lo que las hace coincidir es la semilla —`fud-di`— de la
que las dos nacen. Solo cruza lo que se publica explícitamente: un valor sembrado en el servidor
y no publicado se queda ahí, y eso es lo que hace seguro inyectar desde `@server`.

**128.** **`load(ctx)` resuelve por `ctx.inject(…)`.** Es la única función `async` del sistema
—todo el render es un recorrido síncrono dentro de un generador— y por eso no participa del
contenedor ambiente: un ambiente que cruza un `await` no da un error visible, da contaminación
silenciosa entre peticiones concurrentes en dev y en prerender, y no hay `AsyncLocalStorage` en
un Service Worker con el que taparlo solo en un extremo. Escribir `inject(…)` en el `@server` de
una ruta es `FUD0683`. El ambiente existe en **un solo sitio**: dentro de la factoría que el
inyector está ejecutando, entre `try` y `finally`, que es lo que hace legal `log = inject(Logger)`
como campo de una clase de servicio. En el `@code` de un componente el autor nunca lo toca,
porque el compilador reescribe la llamada por offset.

### Gramática de referencia

```
code_block
  : AT "code" WS* LBRACE code_content RBRACE
  ;

code_content
  : ( neutral_js | server_region | client_region )*   // orden libre (decisión 34)
  ;                                                    // "máx. un server/client" (33.b) es regla semántica, no sintáctica

neutral_js
  : js_statements              {mode: js, restricted: no_side_effects}
  ;

server_region
  : AT "server" WS* LBRACE js_statements RBRACE      {mode: js, env: server}
  ;

client_region
  : AT "client" WS* LBRACE js_statements RBRACE      {mode: js, env: client}
  ;
```

Nota: ni `client_region` ni `server_region` admiten paréntesis (decisiones 63-65 retiradas, 66).
Un `(` tras `@client` o `@server` es error de sintaxis. La estrategia de hidratación no se declara
en el componente: la decide el capturador global (SDD-17).

### Distinción conceptual

Los tres bloques no son tres entornos de ejecución paralelos:

- **Zona neutra** → compile-time / ambient. Tipos, constantes puras, funciones puras. Se resuelve o duplica sin efectos.
- **`@server`** → runtime SSR. Side effects permitidos contra recursos del servidor (DB, fs, env, secrets).
- **`@client`** → runtime cliente. Side effects permitidos contra el DOM (signals, listeners, lifecycle).

### Ejemplo canónico

```
@code {
  type User = { id: string; name: string; email: string };
  const MAX_USERS = 100;

  function formatName(u: User): string {
    return u.name.toUpperCase();
  }

  @server {
    import { db } from './db';

    async function loadUsers(): Promise<User[]> {
      return db.query('SELECT * FROM users LIMIT $1', [MAX_USERS]);
    }
  }

  @client {
    import { signal } from '@framework/signals';

    const selected = signal<User | null>(null);

    function onSelect(u: User) {
      selected.set(u);
    }
  }
}
```

---

## Sección 9. Comentarios `@* ... *@`

### Decisiones

**35.** Comentarios Razor **no** permitidos dentro de attr list (`<div @* *@ class="x">` es error). Posible extensión futura.

**35.a.** Comentarios Razor **no** permitidos dentro de `@code` — ni en la zona neutra, ni dentro de `@server`, ni dentro de `@client`: ahí se comenta en JavaScript, con `//` y `/* */` (`FUD0114`, BUG-13). Un comentario Razor sirve para comentar **sin publicar**; en HTML y en CSS eso lo da (decisión 37), pero en JavaScript ya lo hace `//` — el bundler lo tira. Dentro de `@code` no añade ninguna capacidad y sí una sintaxis que hay que arrancar de las manos del parser de JS. Misma línea que la 35, extendida al otro sitio donde el texto no es contenido sino código. El balanceador **sí** lo reconoce ahí como región opaca: sus llaves no cuentan y el bloque cierra en su `}`.

**36.** Comentarios Razor **no anidables**. El primer `*@` cierra siempre (consistente con JS `/* */` y HTML `<!-- -->`).

**37.** Comentarios Razor **no se emiten** en output (ni HTML final ni JS cliente). Distinción frente a `<!-- -->` que sí se emite como comentario DOM.

### Gramática de referencia

```
razor_comment
  : AT STAR comment_body STAR AT
  ;

comment_body
  : (any_char - (STAR AT))*
  ;
```

---

## Sección 10. Gramática HTML de soporte

Subset estricto de HTML5. No se implementa error recovery ni inserciones implícitas. El HTML5 completo lo hace el navegador al renderizar el output.

### Decisiones

**38.** Subset estricto, no HTML5 tolerante. Tags siempre cerrados explícitamente (excepto void elements). Atributos siempre entrecomillados. Sin inserciones implícitas.

**39.** Void elements según lista estándar HTML5: `area`, `base`, `br`, `col`, `embed`, `hr`, `img`, `input`, `link`, `meta`, `source`, `track`, `wbr`. Para estos, no se exige `/` antes de `>`.

**40.** Self-closing permitido en cualquier elemento (regla JSX). `<div/>` equivale a `<div></div>`. El compilador reescribe en emit.

**41.** Tag names: `[a-zA-Z][a-zA-Z0-9-]*`. Cubre HTML estándar, custom elements (con guión obligatorio por spec), y elementos SVG/MathML. Sin distinción sintáctica entre tipos; la validación (custom element debe tener `<link rel="component">` declarado) es semántica.

**41.b.** Detección de `<svg>` y `<math>` como raíz activa modo SVG/MathML en el parser (case-sensitive, self-close permitido estilo XML).

**41.c.** *(BUG-16.)* **Sobre un tag de componente, `property_binding` es la única vía de prop.** La regla `attribute` es plana y no dice sobre qué tag aparece; sobre un tag con guion sí importa, porque ahí las alternativas dejan de ser hermanas:

> `.prop="…"` es una **propiedad del componente** — se serializa como atributo del host y entra en el literal de props con el que se renderiza. `attr="…"` es un **atributo de HTML** y nada más: se comprueba contra el vocabulario global (`id`, `class`, `role`, `data-*`, `aria-*`…) y `tone="info"` sobre un componente es un error de TypeScript, no un prop.

El prefijo dice quién contesta: `.` el contrato del componente, `@` el diccionario de eventos del DOM, `class:` el `<style>` de este fichero, nada el vocabulario de HTML. **Sobre un tag nativo no cambia nada**: ahí un `.prop` sigue siendo propiedad del DOM (enganche de cliente, ausente de SSR) y un atributo sigue siendo un atributo.

**42.** ~~Razor activo dentro de `<style>`. Desambiguación por lista blanca de at-rules CSS.~~ **Revocada por la 136**, con 42.a–c.

**42.a.** Lista blanca de at-rules mantenida en el compilador. Lista inicial: `@charset`, `@import`, `@namespace`, `@media`, `@supports`, `@container`, `@layer`, `@scope`, `@starting-style`, `@keyframes`, `@font-face`, `@font-feature-values`, `@font-palette-values`, `@counter-style`, `@page`, `@property`, `@document` (obsoleto).

**42.b.** Lista cerrada estricta, sin heurística de rescate. Si sale at-rule nueva no listada, se actualiza el compilador. El usuario puede escapar con `@@` si necesita un literal.

**42.c.** Escape `@@` consistente con texto HTML.

**42.d.** Razor permitido tanto en prelude como en cuerpo de at-rules (`@media (min-width: @bp.tablet) { ... }`).

**42.e.** Soporte de nesting CSS nativo. El parser cuenta llaves correctamente en bloques anidados.

**43.** `<script>` raw puro. Sin procesamiento de Razor. Válvula de escape explícita para integraciones de terceros, JSON-LD, feature detection temprano, etc. **Precisada por la [129](#129):** el `<script>` sigue siendo raw y sigue siendo la válvula, y la 129 separa las dos cosas que aquí estaban juntas — el **código** entra por `src`, los **datos** (JSON-LD, import map) siguen entrando en línea, que es como se escribe la mitad de la promesa que de verdad no tiene otra forma.

**43.a.** Atributos de `<script>` (src, type, async, defer, nomodule, crossorigin, integrity, nonce) pasan tal cual. **Intacta**, y `type` pasa a decidir: es lo que la 129 lee para separar datos de código.

**43.b.** Múltiples `<script>` permitidos; se emiten en orden de aparición. **Intacta.**

**43.c.** `<script>` permitido en modo componente y en modo página sin restricción. Responsabilidad del developer asumir consecuencias de duplicación si se usa en componentes reutilizables.

> **Enmendada por la decisión [183](#183) (SDD-88).** No hay modo página: lo que aquí dice
> «modo página» aplica ahora al layout.

<a id="129"></a>
**129.** **Un `<script>` de CÓDIGO no lleva cuerpo; uno de DATOS sí** (`FUD0161`).

*(a)* fudic **no soporta script en línea**. Un `<script>` que el navegador **ejecuta** se
emite con sus atributos y sin su cuerpo, y escribir un cuerpo es error: el código va a un
fichero y el tag lo trae con `src`.

*(b)* Un `<script>` que el navegador **lee** se emite **verbatim**, cuerpo incluido. La lista
es **cerrada** —`application/ld+json` e `importmap`—, del mismo modo que la lista blanca de
at-rules de la 42.b: un tipo nuevo es una línea en el compilador, no una heurística sobre lo
que parece inofensivo. El `type` se compara sin espacios y sin distinguir mayúsculas, como se
compara un MIME; un `type` interpolado no se puede leer al compilar y por tanto es código.

**La línea es código contra datos, y no cuerpo contra ausencia de cuerpo**, porque solo el
código tiene una forma alternativa que sobrevive. Los dos tipos de datos no la tienen, y no
son un adorno:

- **JSON-LD** es cómo una página se explica a un buscador y a una **IA conversacional**. Eso
  hoy no es un extra: es parte de por qué la página se encuentra. Un `.json` servido aparte y
  apuntado con un `<link>` no es el mismo documento para un rastreador.
- Un **import map** es la resolución de módulos de la propia página, y la especificación exige
  que vaya **en línea y antes del primer módulo**. No existe versión de él en otro fichero.

Del import map se sigue una consecuencia de colocación que conviene saber: como el
`@RenderHead()` de una ruta se compone **después** del head del layout, un import map escrito
en el head de una **ruta** llega tarde y el navegador lo ignora. Su sitio es el **layout**,
delante del `<script type="module">` del arranque. Está en la mano del autor, que es quien
escribe las dos líneas.

Lo que la regla corrige es que el cuerpo de un `<script>` **se tiraba entero y en silencio**:
es un `raw-text`, y `raw-text` estaba en la tabla `SERVER_ROLE` del emit como `'none'`, así
que `<script>alert(1)</script>` salía como `<script></script>` sin un solo diagnóstico. Con la
129, el código lo dice y los datos se emiten. Un `<script>` de código vacío o de solo espacios
no pierde nada y no se diagnostica: sangría no es código de autor.

Y el diagnóstico va por **las dos puertas** —la fase semántica para el editor y `registry.ts`
para el build—, porque una regla que solo sirve una de las dos es una regla que la mitad de la
gente no ve nunca: es la grieta que BUG-23 tardó un mes en cerrar para `FUD0291` y SDD-37
volvió a cerrar para `FUD0667`.

**44.** `disabled` y `disabled=""` equivalentes (AST idéntico).

**45.** Atributos duplicados en el mismo elemento → error de compilación.

**46.** `:` permitido en nombre de atributo (`xlink:href`, `xmlns:dc`).

**47.** Orden de atributos preservado desde origen en AST y emit.

**48.** Comentarios HTML `<!-- -->` se emiten tal cual al output.

**49.** ~~Entities HTML pass-through literal (lo que escribe el usuario es lo que va al output). Sin decodificación/re-escape.~~ **Derogada por BUG-14 §3.2.** El pass-through era coherente mientras el compilador solo emitía texto; deja de serlo en cuanto la otra mitad construye DOM: **el cliente no tiene serializador**, y `textContent` no interpreta entidades, así que la misma plantilla pintaba `<html>` por SSR y `&lt;html&gt;` tras hidratar. La regla que sí cumplen las dos salidas:

> El **dato de un nodo** —el texto de un nodo de texto, el valor que recibe `setAttr`— es **texto, no markup**: las entidades del fuente se **decodifican en compilación**, y cada salida lo vuelve a codificar como su medio exige (el serializador escapa; el DOM no lo necesita).

Tres precisiones que la regla no cambia:

- **El AST sigue verbatim.** `TextNode.value` y `AttributeText.value` guardan los bytes del autor —el formateador y el LSP leen ahí—; quien decodifica es el emit.
- **El paso de markup crudo sigue siendo crudo.** Lo que no llega a ser un nodo sino bytes de HTML —los elementos del `<head>`, el interior de un `<title>`, el cuerpo de un `<style>`— pasa tal cual: ya es markup.
- **Subset estricto (decisión 38).** Las cinco de XML (`&lt; &gt; &amp; &quot; &apos;`) más las numéricas (`&#…;`, `&#x…;`). Una referencia bien formada fuera del subset es `FUD0057`, no una tabla de ~2.200 entradas. Una `&` suelta no es una referencia y no se toca.

**50.** CDATA `<![CDATA[...]]>` permitido solo dentro de `<svg>` / `<math>`. Fuera, error.

**51.** Detección automática de modo: fichero que empieza con `<!DOCTYPE` → modo página. Si no → modo componente.

> **Enmendada por la decisión [183](#183) (SDD-88).** El doctype ya no es «modo página», es
> «modo layout»: un fichero que empieza con `<!DOCTYPE` es siempre un layout.

**52.** ~~Fragments permitidos en modo componente. Múltiples elementos raíz sin wrapper.~~
**Sustituida por la decisión 75:** el markup de un componente tiene exactamente un elemento
raíz (el envoltorio host). Los fragments (múltiples raíces) siguen permitidos **dentro** del
`<template>` del componente. A nivel de parser (SDD-05) el top-level sigue admitiendo
múltiples nodos sintácticamente (links, `@code`, `<head>`, envoltorio); la validación
estructural es de SDD-10.

### Gramática de referencia

```
element
  : void_element
  | self_closing_element
  | normal_element
  | raw_text_element
  ;

normal_element
  : LT tag_name attribute* GT content* LT SLASH tag_name GT
  ;

self_closing_element
  : LT tag_name attribute* SLASH GT
  ;

void_element
  : LT void_tag_name attribute* GT
  ;

raw_text_element
  : LT raw_tag_name attribute* GT raw_content LT SLASH raw_tag_name GT
  ;

// Sobre un tag con guion, las alternativas NO son hermanas (decisión 41.c):
// `property_binding` es la única vía de prop y las otras son atributos de HTML.
attribute
  : dynamic_attribute           // attr="@expr" o attr="pre-@expr-post"
  | property_binding            // .prop="valor" | .prop="@expr" | .prop (decisiones 23, 44)
  | event_binding               // @evt="@handler"
  | ref_binding                 // ref="@var"
  | class_conditional           // class:foo="@expr"
  | style_conditional           // style:foo="@expr"
  | static_attribute            // attr="valor literal"
  | boolean_attribute           // attr sin '='
  ;

attr_name
  : [a-zA-Z_] [a-zA-Z0-9_\-:]*
  ;

tag_name
  : [a-zA-Z] [a-zA-Z0-9-]*
  ;
```

---

## Sección 11. Estructura del documento completo

### Decisiones

**53.** Orden top-level estricto en modo componente: `<link rel="component">` → `@code` → markup. Error si se viola.

**54.** Cero o un `@code` por componente (reiteración de 33.d).

**55.** Múltiples `<link rel="component">` permitidos sin restricción numérica.

**56.** Whitespace libre entre top-level nodes; ignorado en emit.

**57.** Solo `<!DOCTYPE html>` aceptado. Otros doctypes (HTML 4.01, XHTML, etc.) → error.

**58.** En modo página: `<head>` y `<body>` ambos obligatorios, `<head>` primero. Error si falta o está desordenado.

**59.** `<link rel="component">` solo en `<head>` en modo página.

**60.** `@code` en modo página dentro de `<head>`. El compilador lo extrae en emit.

**61.** Orden dentro de `<head>` en modo página: recomendado pero no estricto. El compilador eleva y deduplica en emit (cascade del head).

> **Las 58, 59, 60 y 61, enmendadas por la decisión [183](#183) (SDD-88).** No hay modo página:
> lo que dicen de «modo página» aplica ahora al layout.

**62.** `<head>` permitido como fragment top-level en modo componente. Se eleva al `<head>` raíz de la página consumidora con deduplicación. `<link rel="component">` se consume, no sube.

> Las decisiones **63–66** están en la sección de `@code`; las **67–74** viven en los docs de
> runtime (`docs/runtime/style-host-runtime.md`, `docs/runtime/nivel-3-hidratacion-runtime.md`).
> La numeración continúa aquí en 75. Las **79-80** cierran la sección 6 (control de flujo) pero
> llevan número al final de la serie.

**75.** **Identidad del componente por el estándar DSD.** En modo componente, el markup es
**exactamente un** elemento raíz cuyo tag es el **nombre del componente** — un custom element
`prefix-name` (guión obligatorio por la spec) — y cuyo único hijo elemento es un
`<template shadowrootmode="…">` que declara el modo del shadow, tal y como marca el estándar de
Declarative Shadow DOM. El nombre del componente se lee **siempre y solo** de ese tag
envolvente: **no** del nombre del fichero, **no** del `<style>` del head, **no** del consumidor.
Esta sintaxis es **obligatoria**: un componente sin envoltorio host o sin su `<template>` es un
error. Sustituye a la decisión 52. Es la fuente única de la que SDD-12/el resolver "leen el
tag" de un `.fud` enlazado, y del nombre con el que el emit registra el custom element en N3
(`customElements.define`).

**75.a.** Dentro del envoltorio host hay **exactamente un** `<template shadowrootmode>` (además
de whitespace y comentarios, que son transparentes). Cualquier otro hijo → error. `shadowrootmode`
es obligatorio y su valor en v1 es **`open`**. `closed` queda **fuera de v1**: rompe la
invariante 68 (todos los shadows fudic son inspeccionables desde el documento — la cascada de
hidratación desciende por `host.shadowRoot`, SDD-17 §4.4); se revisará vía
`ElementInternals` si un caso lo justifica. Los demás atributos estándar de la template DSD
(`shadowrootdelegatesfocus`, etc.) pasan tal cual.

**76.** El `<head>`-fragment de un componente (decisión 62) admite **a lo sumo un** `<style>`,
y va **sin atributo**: esa hoja es, por definición, la hoja del host y su scope es el tag del
envoltorio (decisión 75). El atributo `host` **no existe en la sintaxis fuente** — escribirlo
es error. **La forma de emisión la decide el compilador**, y es asunto de emit, no de
gramática: v1 emite esa hoja como CSS module script compartido —`<style type="module"
specifier="<tag>">` en el `<head>` de página + `shadowrootadoptedstylesheets="<tag>"` en cada
template, con polyfill— según SDD-18 (SDD-15 §4.8); el specifier es el tag, sin inventos. El
marcador `<style host="tag">` que el emit usaba antes está **retirado**. Más de un `<style>` en
el `<head>` del componente → error.

**77.** Vías de estilo alternativas dentro del `<template>`: un `<style>` normal permanece
**inline** en el shadow root — no se extrae ni se deduplica al head —, y un
`<link rel="stylesheet">` nativo pasa tal cual. El `<style>` del `<head>`-fragment es la
única vía con hoja única compartida/adoptada (decisiones 67–70).

**78.** En modo página no cambia nada: las **instancias** de componentes (`<app-card …>`) se
escriben como hasta ahora; el envoltorio + template DSD del punto 75 es la forma de la
**definición** (el fichero componente), y es el emit quien materializa el DSD en el output.

> **Enmendada por la decisión [183](#183) (SDD-88).** No hay modo página: lo que aquí dice
> «modo página» aplica ahora al layout y a la ruta.

### Gramática de referencia

```
document                         // decisión 183: no hay página autónoma
  : layout_document              // sección 12
  | route_document               // sección 12
  | component_document
  ;

component_document
  : link_component*              // exactamente en este orden (decisión 53)
    code_block?
    head_fragment?               // <head> … (decisión 62; aquí vive el único <style>)
    component_host               // decisión 75: envoltorio obligatorio
  ;

component_host
  : LT component_tag attribute* GT
    whitespace* shadow_template
    whitespace* LT SLASH component_tag GT
  ;

shadow_template
  : LT "template" WS+ "shadowrootmode" EQ DQUOTE "open" DQUOTE   // closed fuera de v1 (75.a)
    (WS+ attribute)* GT
    content*
    LT SLASH "template" GT
  ;

component_tag
  : [a-z] [a-z0-9]* ("-" [a-z0-9]+)+   // custom element: guión obligatorio (spec)
  ;

link_component
  : LT "link" WS+ "rel" EQ DQUOTE "component" DQUOTE
    (WS+ attribute)* GT
  ;

top_level_markup_node
  : element
  | razor_comment
  | html_comment
  | whitespace
  ;

doctype
  : "<!DOCTYPE" WS+ "html" WS* ">"   // case-insensitive
  ;

html_root
  : LT "html" attribute* GT
    whitespace* head_element
    whitespace* body_element
    whitespace* LT SLASH "html" GT
  ;
```

### Ejemplo canónico (modo componente)

```fud
<link rel="component" href="./app-button.fud">
<link rel="component" href="./app-icon.fud">

@code {
  type CardProps = {
    title: string;
    variant: 'default' | 'highlight';
  };

  @client {
    import { signal } from '@framework/signals';
    const expanded = signal(false);
    function toggle() { expanded.set(!expanded.peek()); }
  }
}

<head>
  <style>
    :host { display: block; }
    .card { border: 1px solid #ddd; border-radius: 8px; padding: 1rem; }
    .card.highlight { border-color: gold; }
  </style>
</head>

<app-card>
  <template shadowrootmode="open">
    <article class="card" class:highlight="@(variant === 'highlight')">
      <h2>@title</h2>
      <div class="body">
        <slot></slot>
      </div>
      <app-button @click="@toggle">
        @if (expanded.value) { Cerrar } else { Abrir }
      </app-button>
    </article>
  </template>
</app-card>
```

Nótese que el `<style>` del `<head>` se escribe **sin atributos**: la sintaxis de autor no expone
`host` ni ningún specifier. `<style host="app-card">` es **forma de emisión**, la decide el
compilador al serializar (decisión 76); escribirla en un `.fud` es error.

El envoltorio `<app-card>` + `<template shadowrootmode>` es la **identidad** del componente
(decisión 75): de ahí sale el nombre del tag, el scope del `<style>` del head (decisión 76) y
el nombre de registro en N3.

### Ejemplo canónico (una página: ruta más layout)

Desde la decisión [183](#183) toda página es una ruta que enlaza un layout. El layout pone el
documento:

```fud
@* layouts/_layout.fud *@
<!DOCTYPE html>
<html lang="es">
  <head>
    <meta charset="utf-8">
    @RenderHead()
  </head>
  <body>
    @RenderBody()
  </body>
</html>
```

Y la página es la ruta, sin doctype:

```fud
@* routes/index.fud *@
<link rel="layout" href="../layouts/_layout.fud">
<link rel="component" href="../components/app-card.fud">

@code {
  type PageData = { title: string; items: Item[] };

  @server {
    import { db } from './db';
    async function load(): Promise<PageData> {
      const items = await db.query('SELECT ...');
      return { title: 'Inicio', items };
    }
  }
}

<head>
  <title>Mi página</title>
</head>

<h1>@data.title</h1>
@foreach (const item of data.items) {
  <app-card title="@item.title">@item.description</app-card>
}
```

---

## Sección 12. Layouts y composición del documento

Un **layout** es el documento que posee el shell (`<!DOCTYPE>`, `<html>`, `<head>`, `<body>`) y
declara dónde se inserta una **ruta**, que pasa a ser un fragmento sin shell. Trae de Razor las
directivas `@RenderBody` / `@RenderSection` y el bloque `@section`, y añade `@RenderHead`, que en
Razor no existe porque una vista de .NET no puede escribir en el `<head>`; aquí sí, y hace
innecesario el `ViewBag.Title`. Especificado en `docs/sdd/SDD-21-layout.md`.

### Decisiones

**81.** **La ruta es el tercer rol de documento, y se declara con `<link rel="layout" href>`.**
Un `.fud` sin doctype que declara ese link es una **ruta**: un fragmento de cuerpo, sin envoltorio
host, cuyo shell lo pone el layout. La detección es **sintáctica y local** —basta el fichero,
nunca su ruta en disco— para no romper el LSP-first. `href` estático obligatorio; **a lo sumo uno**
por documento. La decisión 51 no cambia: el parser sigue clasificando por doctype, y el rol se
afina en la pasada de estructura (SDD-10).

**82.** **Un layout se identifica por su forma, no por su nombre de fichero.** Es un documento con
doctype (page-shaped) que contiene **exactamente un** `@RenderBody()`. Un documento con doctype sin
`@RenderBody()` sigue siendo una página autónoma. `_layout.fud` es convención de estilo, no regla.

> **Enmendada por [SDD-48](../sdd/SDD-48-componentes-en-layout.md) §4.4.** Un documento con doctype
> es layout si tiene **cualquier** hueco —`@RenderBody()`, `@RenderHead()` o `@RenderSection()`—, y
> sin ninguno es página. Un layout sin `@RenderBody()` es `FUD0423` en su propio fichero: borrar el
> `@RenderBody()` para reescribirlo ya no convierte el fichero en página a mitad de edición.

> **Enmendada por la decisión [183](#183) (SDD-88).** Desaparece «un documento con doctype sin
> `@RenderBody()` sigue siendo una página autónoma»: un documento con doctype es siempre un layout,
> y sin ningún hueco es `FUD1580`.

**83.** **Orden top-level de una ruta:** `<link rel="layout">` (uno, el primero) →
`<link rel="component">`* → `@code`? → `<head>`-fragment? → markup. El markup de una ruta admite
**múltiples raíces** y **no** lleva envoltorio host (contraste deliberado con la decisión 75, que
gobierna los componentes: un componente es una definición con identidad; una ruta es contenido).

**84.** **Cuatro directivas nuevas, con la ortografía exacta de Razor:** `@RenderBody()`,
`@RenderHead()`, `@RenderSection(name)` en PascalCase (en Razor son invocaciones) y `@section
name { … }` en minúscula (es una keyword de bloque, como `@if`). Entran en el conjunto cerrado de
keywords de la decisión 3/SDD-04: se **resuelven siempre**, en cualquier fichero; su validez
posicional —`Render*` solo en layout, `@section` solo en ruta— es **regla semántica**, no
sintáctica.

**85.** **Forma de las directivas.** `@RenderBody()` y `@RenderHead()` llevan **paréntesis
obligatorios y ningún argumento**: sin paréntesis, `@RenderBody` sería una expresión implícita
válida (decisión 3) y emitiría el texto literal. `@RenderSection` toma un **identificador desnudo**
—`@RenderSection(scripts)`, nunca un string—, resoluble estáticamente por construcción, sin
constant folding (contraste deliberado con la regla permisiva del bus, 28.c: aquí el nombre es
estructura del documento, no dato). Una sección que el layout renderiza y la ruta no declara **no
es error**: no emite nada (el `required: false` de Razor por defecto).

> **Enmendada por la 134 ([SDD-48](../sdd/SDD-48-componentes-en-layout.md)).** `@RenderBody` toma
> un argumento con nombre, `slot: "x"`, y `@RenderSection` dos tras su identificador,
> `required: true|false` y `slot: "x"`. `@RenderHead()` sigue sin argumentos. Con
> `required: true` una sección no declarada **sí** es error (`FUD0440`).

**86.** **Cardinalidad.** Por layout: **exactamente un** `@RenderBody()`, **a lo sumo un**
`@RenderHead()` (y dentro de su `<head>`), y `@RenderSection` con **nombre único**. Por ruta:
`@section` con nombre único. Un layout sin `@RenderHead()` **no es error**: las contribuciones de
la ruta se inyectan al final del `<head>` con un aviso. Una `@section` que nadie consume sí avisa:
su contenido no aparecería en la salida, y eso siempre es un bug del autor.

**87.** ~~**Layouts anidados.** Un layout puede declarar su propio `<link rel="layout">`: la cadena
se compone **de dentro afuera** y es el equivalente jerárquico del `_ViewStart` de Razor. Un ciclo
en la cadena es error de compilación, detectado como ya se detecta en el grafo de componentes.~~

**REVOCADA por [BUG-38](../sdd/bugs/BUG-38-un-layout-dentro-de-otro.md).** **Un layout no puede
declarar `<link rel="layout">`: solo una ruta nombra un layout, y nombra exactamente uno**
(`FUD0439`). La analogía con `_ViewStart` no se sostiene, porque un layout de fudic **es una página
entera** —doctype, `<html>`, `<head>`, `<body>` obligatorios por la decisión 82— y encadenar dos
plantea preguntas que esta decisión nunca contestó: qué doctype sale, qué atributos de `<html>` y
de `<body>` ganan, qué pasa con dos `<title>`. El emit tampoco las contestaba: descartaba el shell
del layout de dentro **en silencio** y se quedaba con dos fragmentos. La decisión 88 sigue vigente
tal cual — regula la cascada del `<head>` entre **la ruta y su layout**, que es la única
composición que queda. Con la cadena se retiran `FUD0422` (ciclo) y `FUD0703` (SDD-40 §4.8).

**88.** **Cascada del `<head>`, con orden determinista.** En el punto del `@RenderHead()` entran,
en este orden: los elementos del `<head>`-fragment de la ruta (verbatim, `<title>` interpolado), el
polyfill de adopción de estilos (SDD-18 §5) una sola vez, y los `<style type="module"
specifier>` de la **unión** de los componentes del layout y de la ruta, deduplicados por tag.
Deduplicación v1 acotada: `<title>` y `<meta name=X>` deduplican y **gana la ruta** (la capa más
interna); el resto concatena en orden. Es la promesa de la decisión 61 limitada a lo que se puede
hacer sin adivinar.

**89.** **En v1 el layout no carga datos.** No exporta `load()`: recibe el `data` de la ruta en
solo lectura. Así la inferencia de modo SSG (SDD-19 §4.2) y la clave de caché no cambian, y no hay
orden de resolución que especificar. Tiene sus propios `<link rel="component">`.

**Su `@code` admite exactamente una cosa: la declaración de sus props** (SDD-40 §3.1, §4.1). El
texto original de esta decisión admitía también zona neutra y `@client`; BUG-23 lo llevó al otro
extremo y prohibió el bloque entero (`FUD0437`), y SDD-40 **retira aquel código** y deja la regla
donde tiene sentido. Un `@server` sería un segundo `load` sin ruta que lo llame; un `@client`,
código que nadie descarga, porque no hay chunk de layout y el de la ruta atraviesa su markup sin
aportar un solo anclaje; lógica suelta en la zona neutra, código que corre en los dos
renderizadores sin que nadie pueda decir cuándo. `FUD0700` sobre lo que sobre, y el layout se
sigue emitiendo. Su `@code` vive dentro del `<head>`, como el de una página (decisión 60): un
layout tiene forma de página.

Lo que se prohíbe es **exportar** `load`: un `load` nombrado en un comentario o en una cadena del
`@server` —la frase que documenta esta misma regla, sin ir más lejos— no es un error (BUG-30).

**90.** **`@section` es exclusivo del par ruta↔layout.** No existe en componentes: ahí la
proyección de contenido es `<slot>`, el mecanismo estándar de DSD, y dos mecanismos compitiendo
sería un error de diseño. Su cuerpo es un `html_block` y no es anidable.

**133.** **El `<body>` de un layout es marcado como cualquier otro**
([SDD-48](../sdd/SDD-48-componentes-en-layout.md) §4.1). Admite componentes, `@render`,
expresiones, `@if`, `@switch` y bucles, y lee las props del layout en cualquier sitio: envolver la
ruta en un componente que reciba lo que cambia es justo para lo que sirve un layout. Solo queda
fuera `@{ }` (`FUD0705`): un layout declara sus props y ninguna lógica propia. Un hueco no vive
dentro de un constructo (`FUD0443`): la ruta saldría cero o varias veces. Revoca la regla del body
de BUG-44 (`FUD0704` retirado).

**134.** **Un hueco nombra el slot del componente que lo rodea, y puede ser obligatorio**
([SDD-48](../sdd/SDD-48-componentes-en-layout.md) §3.1). `@RenderBody(slot: "x")` y
`@RenderSection(nombre, required: true, slot: "x")`: argumentos con nombre, cada uno a lo sumo una
vez, en cualquier orden. Con `slot`, cada raíz que la ruta escribe en ese hueco sale con
`slot="x"`, así que la ruta escribe hermanos sueltos sin un `<div slot>` que los envuelva y sin
saber qué slots tiene el componente. Es la razón por la que se adoptó `@section` de Razor. Con
`required: true`, una ruta que no la declare es error (`FUD0440`), con bombilla. Enmienda la 85.

**135.** **Los argumentos de `@render` se escriben como una prop**
([SDD-48](../sdd/SDD-48-componentes-en-layout.md) §4.7). Un literal —string, número, `true`,
`false`, `null`— va tal cual; lo que lee el scope va con `@`: `@nombre`, `@a.b`, o `@( … )` para
una expresión. Es la regla de `.tone="info"` frente a `.tone=@tono`, por uniformidad. Una
referencia sin `@` es `FUD0444`, con bombilla. Revoca la decisión 13 de SDD-29 («sin `@` en la
cabecera de un `@render`», `FUD0833` retirado).

**136.** **El cuerpo de un `<style>` es CSS plano**
([SDD-49](../sdd/SDD-49-css-por-pagina.md) §4.12). No lleva Razor: ni `@(expr)`, ni `@ident`, ni
comentarios `@* *@`, ni el escape `@@`. **Escribirlo es error** (`FUD0132`): un `@` en un
`<style>` solo es válido delante de una at-rule de la lista cerrada (que se queda, estricta) o de
un prefijo de fabricante (`@-webkit-…`), o dentro de un string o un comentario CSS. Lo dinámico
de un estilo se escribe en el markup (`style=`, `style:`, `class:`), que sigue siendo Razor. El
motivo es doble: no aporta nada que el markup no dé, y un nombre de token interpolado
(`var(--x-@y)`) es invisible para la poda de tokens de SDD-49. Revoca la 42 y sus 42.a–c.
*Precisada por la 141: un `style=` dinámico es `FUD0915`; lo dinámico va en `style:prop`.*

**137.** *(Enmendada por la 162.)* **Lo que una expresión de la vista puede ser, y los nombres que puede leer**
([SDD-51](../sdd/SDD-51-expresiones-de-la-vista.md) §3.2, §3.4). La vista es una función del
estado: corre en el servidor y en las tres pasadas del cliente, y nada de lo que escribe puede
salirse de la pasada. Por **lista blanca**: identificadores, literales, plantillas, miembros,
llamadas y `new`, unarios salvo `delete`, binarios, lógicos, ternarios, arrays y objetos con
spread, flechas de cuerpo expresión y lo que TypeScript borra. Lo demás es error: escribir
(`FUD0900`), asincronía (`FUD0902`), módulos (`FUD0903`), contexto implícito (`FUD0904`),
definir código (`FUD0905`), la coma (`FUD0906`). Un nombre libre resuelve al template, al
`@code`, a `data` o a una lista corta de globales iguales en los dos lados (`FUD0907`).

**138.** *(Enmendada por la 162.)* **Lo que cabe en un `@{ }`, y lo que puede reasignar** (SDD-51 §3.3, §3.5).
Declaraciones, asignaciones como sentencia, llamadas, condicionales y bucles; nada que salga del
bloque (`FUD0908`). Se **reasigna una variable** —del template o un `let` de la zona neutra—, y
nunca se **muta un objeto** (`FUD0900`, `FUD0901`).

**139.** **Los atributos de evento nativos son error** (SDD-51 §3.6, `FUD0909`). `onclick` y el
resto de `on*` son scripts en línea que la CSP de fudic no ejecuta nunca; se escribe `@click`.

**140.** **Un atributo URL cuyo prefijo no fija el origen se escribe por el guardia**
(SDD-51 §3.7). `setUrl`, en el contrato `Dom<N>`, con la misma función pura en servidor y
navegador: lista blanca de esquemas y valor inerte para lo demás. `trustedUrl(s)`, en `@code`,
marca la excepción en el valor.

**141.** *(Enmendada por la 162.)* **Lo que la revisión del 2026-10-02 añadió a la vista** (SDD-51 §3.8). El acceso
reflexivo (`FUD0910`), los métodos que mutan lo que la pasada no ha construido (`FUD0911`), lo
que da distinto en servidor y cliente y las `key` que no son primitivas (`FUD0912`), los bucles y
reservas sin límite (`FUD0913`), el snippet que se invoca sin condición (`FUD0914`), los atributos
que ejecutan, cargan o redirigen fuera del guardia (`FUD0915`), las props que escriben HTML
(`FUD0916`), la información del servidor en el HTML (`FUD0917`), redeclarar un nombre del `@code`
(`FUD0918`) y las regex (`FUD0919`). Los manejadores leen los nombres de la vista. El cliente
evalúa cada valor en su sitio, entre los `@{ }` que lo rodean, como el servidor. Precisa la 136
(`style=` dinámico) y la 137.

**158.** **En la vista, `|` es el pipe** (SDD-58 §4.4). `@(valor | preset)` formatea con un preset
de `@fudic/i18n` (`date`, `number`, `currency`, `percent`, `relativeTime`, `list`), y el compilador
pone el locale. Tiene la precedencia de `|` en JS. El OR de bits deja de existir en la vista; en
`@code` sigue siendo el operador de JS. Enmienda SDD-51 §3.2. Especifica la §4 de IDEA-03.

**159.** **Lo que la vista pinta como texto se traduce sin marcarlo** (SDD-58 §4.1). Se traducen:
- los nodos de texto con alguna letra;
- los atributos traducibles del estándar HTML y de ARIA;
- los literales en posición de resultado de una expresión que se pinta.

`translate="no"` lo excluye. *Por qué sin marca: «se ve claramente que es texto» (Pedro,
2026-10-15).*

**160.** **Un mensaje es una frase** (SDD-58 §4.2). La tira de contenido en línea forma un solo
mensaje: texto, `@expr` como `{nombre}` y elementos de frase como `<n>…</n>`. La traducción puede
reordenar huecos y etiquetas, y el emit construye la tira en su orden.

**161.** **`t()` solo donde un string puede no ser texto** (SDD-58 §4.3): el valor de una prop y el
código TS. El primer argumento es un string literal (`FUD1020`). *Por qué no `t()` en todas
partes: una regla para el desarrollador, no una por caso (Pedro, 2026-10-15).*
*Corregido por el hallazgo 166 (2026-12-18): la regla que vale para el desarrollador es la otra,
`@t("…")` en cualquier sitio de la vista y `t("…")` en el `@code`, y sin import en un `.fud`
(hallazgo 165). Limitarla a una prop daba `FUD1140` en un `<h2>@t("…")</h2>` y la aceptaba en un
argumento de `@render`.*

**162.** **La vista es una lista blanca portable** (SDD-61 §3.2–§3.8). Solo vale lo que el
compilador baja con la misma semántica a TS, C#, Java, Go, Rust y Python: literales, nombres de la
vista, `undefined` como único global, los operadores de §3.4, campos e índices, plantillas sin
etiqueta, desestructuración de objetos con resto, y una sola llamada: leer un valor reactivo (más
`t()`, en una prop y, desde el hallazgo 166, en cualquier sitio). Fuera `new`, los métodos de cualquier prototipo, los globales, los literales
de objeto y de lista y la sintaxis de TS (`FUD1140`–`FUD1148`). `@{ }` solo declara y reasigna. El
spread de un nativo escribe sus atributos ordenados por nombre en el sitio del primer spread.
Enmienda la 137, la 138 y la 141; `FUD0911` queda retirado.
*Ampliada por la 182 (SDD-81 §8.2.28): el enlace de una función del servidor, `fn.url({ campo: valor })`
o `fn.url()`, también vale; todo backend lo escribe con el camino y los argumentos codificados.*

**163.** **`@empty`** (SDD-61 §3.7). Tras el cuerpo de `@foreach`, `@for` o `@while`, se pinta
cuando el bucle no da ninguna vuelta; en el cliente es una rama más del constructo. Mal colocado o
repetido, `FUD1149`.

**164.** **El corte de servidor sigue la misma lista** (SDD-61 §3.9–§3.10). Lo que la vista lee del
`@code`, y de los stores y módulos de datos del proyecto, tiene una forma que todo backend evalúa
(`props`, `signal`, `computed`, `const`/`let` de la lista, literal de datos con tipo con nombre,
llamada del catálogo) y tipos portables; si no, `FUD1150` y `FUD1153`. Los manejadores y los
callbacks son TS completo.

**165.** **`now()`** (SDD-61 §3.12). Del catálogo de `@fudic/core`, solo como inicializador entero
de una señal; el servidor lo evalúa una vez por render y el valor viaja en `fud-state`. En otro
sitio, `FUD0912`.

**166.** **Colecciones: cinco piezas que se combinan** (SDD-61 §3.5 bis). `filter`, `map`, `reduce`
(con valor inicial), `toSorted` y `.length`, con una flecha de una expresión que sigue la misma
lista (`FUD1145` fuera de esa forma). Y `<`, `<=`, `>`, `>=` valen entre dos textos (unidad a unidad
UTF-16) y entre dos fechas (por instante). *Por qué no un catálogo de agregados: no acabaría nunca
(Pedro, 2026-10-21).*

**167.** **`html` en el `.fudapi`: HTML que cruza el contrato, sin la marca** (SDD-61 §4.7). Un campo
`html` es `TrustedHTML` para la vista, que puede darlo a `@raw`, y texto en el cable. La marca de
confianza no cruza el contrato: lo que da un `load` llega como dato, al render del servidor y a cada
navegador por igual, y `@raw` lo escapa en los dos lados. *Por qué: la vista portable cierra el `as`, y
el HTML que llega de fuera es justo el que tiene que escaparse (Pedro, 2026-10-27).*

**168.** **`@await` y `@catch`** (SDD-70 §3.2). `@await data.<campo> { … }` pinta su cuerpo
cuando se cumple un campo `later` de `load`; dentro, `data.<campo>` es el valor resuelto. Un
`@catch (e) { … }` opcional va detrás de la llave de cierre, como `@else`, y `e` es un `Problem`.
No hay rama de espera: lo que no ha llegado aún no está. Lo que sigue a `@await` tiene que ser un
campo `later` (`FUD1320`); leerlo fuera de su `@await` es `FUD1321`; un `@catch` suelto o
repetido, `FUD1323`. *Por qué sin «Cargando…»: quitarlo necesitaría JS (Pedro, 2026-10-27).*

**169.** **Un `@await` espera al anterior, y solo en la vista de una ruta o una página** (SDD-70
§3.2–§3.4). La página sale en el orden del documento; las promesas arrancan a la vez, pero se
pintan en orden y nada se recoloca con JS. Vale en el body y en las `@section`; no en el
`<head>`, en un componente, en un layout ni en un snippet (`FUD1322`). Lo que decide el status
se resuelve en `load` antes del primer byte. *Por qué en orden: HTML puro, cero JS para colocar
(Pedro, 2026-10-27).*

**170.** **`later` en un campo de `load`** (SDD-70 §3.1). `users  Person[]  later` declara un
campo que el handler devuelve como promesa y la vista espera con `@await`. Solo en los campos de
`load` (`FUD1324`).

**171.** **`pipe` en el `.fudapi`** (SDD-71 §3.2). `pipe <nombre>` con `on <tipo>+` y cero o más
parámetros declara un pipe del proyecto. Es una extensión, como `rule`; siempre da texto. Sin `on`,
`FUD1340`. Lo generado exporta `<nombre>.implement(fn)`, que devuelve el pipe y no registra nada. La
implementación TS va una vez en la carpeta de pipes (`src/pipes`), fuera de las raíces de
navegador y de servidor. *Por qué una vez: con frontend y backend en TS, el pipe hace lo mismo en
los dos lados (Pedro, 2026-10-27).*

**172.** **La vista importa pipes** (SDD-71 §3.5). Enmienda SDD-61 §3.9: el `export default` de
un fichero de la carpeta de pipes, o del `pipes/*` de una librería, vale en el corte. Solo puede
ir a la derecha de `|` o llamarse en una `const` con un literal de datos (`FUD1150`). Enmienda la
158: un pipe, también un preset, lleva su `format`, y `a | p` se emite como `p.format(a, "<idioma>")`.
Los presets viven en `@fudic/core`. Sin paréntesis, el pipe va pegado a la cadena implícita:
`@data.x|corto`, y en cadena `@x|a|b` (SDD-71 §8.2, 5). *Por qué pegado: con espacios, la barra
tras una expresión implícita es texto desde la decisión 101, y `Hola @nombre | Inicio` no puede
pasar a ser un pipe en silencio.*

**173.** **En `@fudic:result`, `@fudic:error` y `bus:`, el handler recibe el dato** (SDD-72 §3.1).
Enmienda la 98 para esos tres eventos: la referencia desnuda y la lambda reciben `event.detail`,
no el evento. `@fudic:result=@hecho` llama a `hecho` con lo que devolvió la función del formulario,
`@fudic:error=@fallo` con un `Error`, y `bus:alta=@alta` con lo que se pasó a `emit`. La llamada no
cambia: `$event` sigue siendo el evento y es la vía de escape (`@f($event.detail, x)`). El resto de
eventos, igual. El editor tipa el dato: el resultado, por el `form:=` del mismo elemento; el error,
`Error`; el bus, por la intersección de lo que declaran sus receptores. *Por qué: el desarrollador
declara el tipo del parámetro y se acabó, sin `CustomEvent` ni `detail` (Pedro, 2026-10-29).*

**174.** **`catches` en las funciones** (SDD-74 §2). Una función admite `catches <status>+`, con la
misma sintaxis que un formulario. Un `HttpError` de un status de la lista no va a `error-pages`:
llega a quien llamó (`task.run()`, `task.error()` o el rechazo del `await`). Sin `catches`, nada se
queda. Una llamada que envía un formulario se queda la unión de los dos. *Por qué: el mismo error
se comportaba distinto según lo enviara un formulario o un botón (Pedro, 2026-11-01).*

**175.** **El servidor manda el código de un `fails`; la página pone su texto** (SDD-74 §2). El
texto de un `fails` de una función se escribe una vez, en el `.fudapi`; el handler lanza
`<Nombre>Fails.<código>()`, que viaja como status y `code`, y la función en el navegador pinta el
texto de ese código en el idioma de la página. En `load`, `fails` es `FUD1360`: lo que falla ahí va a
`error-pages`. *Por qué: con el texto en el servidor, una app de dos idiomas lo pintaba siempre en
el del servidor, y cada backend (C#, Java, Go…) tendría que traducir por su cuenta (Pedro,
2026-11-02). Sustituye a la versión del 2026-11-01, que quitaba `fails` de las funciones.*

**176.** **El marcador dice a qué eventos sirve** (SDD-72 §3.4). Enmienda la 117: `delegate:nombre`
admite, además de ir sin valor, un texto literal con nombres de evento separados por espacios
(`delegate:p="click"`). Con valor, solo lo leen los handlers de esos eventos que mencionan
`$nombre`; sin valor, todos, como hasta ahora. La regla de la 119 se aplica por evento. Un `@evento`
dentro de un bucle avisa con `FUD1380` y sugiere delegar. *Por qué: una fila con una casilla y un
botón no se podía delegar, porque el `click` de la casilla llegaba al handler de borrar; y una tabla
de muchas filas con un listener por fila no escala (Pedro, 2026-11-01).*
*Enmendada por la 179: la lista admite eventos con nombre (`click.borrar`), que solo lee el handler
`@click.borrar`.*

**177.** **La fila delegada se lee sin `$`** (SDD-72 §3.4.b). Enmienda la 118: en los argumentos de un
handler, un nombre suelto que coincide con un `delegate:<nombre>` de un descendiente es esa fila,
con su tipo: `@borrar(p)`. `$p` pasa a ser `FUD1383`. Si el nombre también existe en el sitio del
handler, `FUD1382`: se renombra, no se adivina. `$event` no cambia. La fila no tiene que ir suelta:
vale dentro de cualquier argumento (`@borrar(p.id, p.name)`), y se leen tantas filas como marcas
(`delegate:p delegate:i` → `@borrar(p.id, i)`). La marca nombra la variable; lo que se pasa se
escribe en el handler, y un valor fijo no se delega (`@borrar(p.id, 123)`). *Por qué: «ya tenemos
bastantes dólares» (Pedro, 2026-11-01); y pasar a la función solo los datos que necesita, no la fila
entera (Pedro, 2026-11-02).*

**178.** **`$value` es el valor del control que disparó el evento** (SDD-80 §3.5). Enmienda la 97: en
la lista de argumentos de un event binding, además de `$event`, el compilador inyecta `$value`, con
su tipo. El control es el elemento que lleva el `@evento`; con delegación, el marcado con
`delegate:<fila>` que sirve a ese evento, no el `target`. El valor se lee como lo lee `control=`: una
casilla da `boolean` (`checked`), un `number` da `number | null`, un `range` `number`, un `file`
`File[]`, un `<select multiple>` `string[]`, y el resto de `<input>`, `<textarea>` y `<select>`,
`string`. Vale en cualquier evento del control, con el valor del DOM en el momento del disparo. Sin
control (un `<div>`, un `<button>`, un tag de componente, `bus:`, `@fudic:*`), `FUD1462`; con un
`type` dinámico, `FUD1463`; con marcas delegadas de tipos distintos, `FUD1464`. Fuera de los
argumentos de un handler sigue siendo un `$` reservado (`FUD0666`). *Por qué: `(e.target as
HTMLInputElement).checked` en cada handler, y un `ref` no se admite en un bucle ni da el valor; la
forma de `$event` se explica y se lee igual (Pedro, 2026-11-07).*

*Enmendada el 2026-12-29 (Pedro): `$value` traspasa el host. En el tag de un componente que es un control
(`formassociated`), es el valor del campo que su autor nombra en `shadowrootreferencetarget`, con su
tipo; un `type` que es una prop se lee de su tipo. Cualquier otro componente sigue siendo `FUD1462`.*

*Enmendada por la 182: en un `<input type="file">`, `$value` es `File | null`, y con `multiple`,
`readonly File[]`.*

**179.** **Handlers con nombre: `@<evento>.<nombre>`** (SDD-80 §3.6). Enmienda la 176: un event binding
puede llevar un nombre tras el evento (`@click.borrar`), y el marcador lo pide con el mismo texto en
su lista (`delegate:p="click.borrar"`). El evento es lo que va antes del primer `.`; el nombre,
`[a-z][a-z0-9-]*` (si no, `FUD1465`). Un handler con nombre solo existe delegado: si no lee ninguna
fila, `FUD1466`. Una marca con nombre solo la lee el handler de ese nombre; una sin nombre, o sin
lista, solo los handlers sin nombre. `@click` y `@click.borrar` conviven en el mismo elemento, y cada
handler tiene su listener del evento base, nunca uno por fila. Un evento con `.` en su nombre ya no
se escucha con `@`. *Por qué: una fila con *Borrar* y *Ver*, los dos `click`, no se podía delegar
(Pedro, 2026-11-07). Ningún evento del navegador lleva `.`, y la decisión 27 (sin modificadores) lo
dejaba libre.*

**180.** **`runs remote` en una regla del `.fudapi`** (SDD-80 §3.1). Un tercer valor de `runs`: la
regla se ejecuta en el servidor, al enviar y cuando el navegador la pregunta mientras se escribe
(`POST /_fudic/rule/<id>/<nombre>`). Solo una regla `remote` tiene ruta; una `server` no se expone.
Admite `debounce <ms>` (300 por defecto; en otra regla, `FUD1460`) y `use`/`skip` de middlewares
como una función (en una regla `both`, `FUD1461`); `use json` cambia el formato de la pregunta, que
por defecto es binario. `async` sobra y no se diagnostica. Se manda el valor que la regla vigila y
los parámetros del uso, nunca el formulario. Un fallo de la pregunta (red, 401, 429, 500) pasa como
válido: la autoridad es el envío, que vuelve a ejecutar la regla con sus middlewares. *Por qué: un
alias cogido solo se descubría al pulsar Guardar (Pedro, 2026-11-07).*

**181.** **`file` es un tipo del `.fudapi`** (SDD-81 §3.1, §3.2). Se escribe `file`, `file?` y
`file[]`, y en TypeScript es el `File` estándar (`File | null` en un campo de `form`, `readonly File[]`
en la lista). Vale en un argumento de cuerpo (`post`, `put`, `patch`, `delete`), en un campo de
`form`, en el `->` de cualquier función y en un campo de `type` que solo se usa donde vale. No vale
en lo que viaja en la URL —argumentos de una `get`, de ruta o de query— (`FUD1480`), en lo que pinta
una página —`load`, `layout`, `paths` y los `type` que alcanzan— (`FUD1481`, sobre el uso con
`related` al campo), como valor inicial de un campo de `form` (`FUD1482`), como parámetro de una
`rule` o un `fails` (`FUD1483`) ni como clave de `map` (`FUD1089`). Dos reglas nuevas, `runs both`,
`on field file file[]`: `max-size n` y `accept types`, con la sintaxis del atributo HTML `accept`.
Un argumento numérico de una regla admite tamaños con unidad pegada (`500kb`, `2mb`, `1.5gb`, base
1024; otra unidad, `FUD1487`), y uno `str` se escribe entre comillas, con el texto de la regla
detrás. *Por qué: un fichero se declara como cualquier otro dato y llega al handler ya comprobado,
sin una API aparte (Pedro, 2026-11-08).*

**182.** **`<input type="file">` ligado a un campo `file`** (SDD-81 §3.7). `control=@form.campo` en un
`<input type="file">` se liga con `bindFile`; `control=` vale (la 34 lo dejaba fuera por multipart).
`multiple` tiene que casar con el tipo: con un `file`, `FUD1484`; sin él con un `file[]`, `FUD1485`;
un control de fichero ligado a lo que no es fichero, o al revés, `FUD1486`. Si el campo tiene la
regla `accept` y el `<input>` no lleva el atributo, el compilador lo escribe con el valor de la
regla; el del autor manda. Enmienda la 178: `$value` en un `<input type="file">` es `File | null`, y
con `multiple`, `readonly File[]`. *Por qué: el diálogo del sistema filtra lo mismo que la regla, y el
tipo del valor dice de verdad si hay uno o varios (Pedro, 2026-11-08).* *Ampliada al implementar (SDD-81 §8.2.28,
§8.2.31): elegir un fichero marca el campo y lo valida, y `fn.url(args)` es parte de la vista
portable (amplía la 162).*

<a id="183"></a>
**183.** **Toda página enlaza un layout** (SDD-88). Un fichero que empieza con `<!DOCTYPE` es un
layout; sin ningún hueco (`@RenderBody()`, `@RenderHead()`, `@RenderSection()`) es `FUD1580`. Una
página es siempre una ruta: `<link rel="layout">` primero, sin doctype (decisión 83). No hay
página autónoma. Enmienda la 51 (el doctype ya no es «modo página», es «modo layout») y la 82
(desaparece «un documento con doctype sin `@RenderBody()` sigue siendo una página autónoma»). Un
`_error.fud` que no enlaza layout es `FUD1581`, y la CLI se niega a escribir una página sin layout
que enlazar (`FUD1582`). *Por qué: una app tiene una estructura, y una página que no la usa, aunque
sea la de error, la rompe (Pedro, 2026-11-18).*

### Gramática de referencia

```
route_document                            // decisiones 81, 83
  : layout_link                           // exactamente uno, el primero
    link_component*
    code_block?
    head_fragment?
    ( top_level_markup_node | section_block )*
  ;

layout_link
  : LT "link" WS+ "rel" EQ DQUOTE "layout" DQUOTE
    (WS+ attribute)* GT                   // href estático obligatorio
  ;

layout_document                           // decisiones 82, 183: doctype + algún hueco
  : doctype whitespace* html_root         // sin ningún hueco, FUD1580
  ;

render_directive                          // decisión 85: paréntesis obligatorios
  : AT "RenderBody" WS* LPAREN WS* RPAREN
  | AT "RenderHead" WS* LPAREN WS* RPAREN
  | AT "RenderSection" WS* LPAREN WS* identifier WS* RPAREN
  ;

section_block                             // decisión 84
  : AT "section" WS+ identifier WS* html_block
  ;
```

### Ejemplo canónico

```fud
@* layouts/_layout.fud — el shell, escrito una vez *@
<!DOCTYPE html>
<html lang="es">
  <head>
    <link rel="component" href="../components/app-nav.fud">
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link rel="icon" href="./favicon.svg">
    <link rel="stylesheet" href="./global.css">
    <script type="module" src="/fudic-main.js"></script>
    @RenderHead()
  </head>
  <body>
    <app-nav></app-nav>
    <main>@RenderBody()</main>
    <footer>© 2026</footer>
    @RenderSection(scripts)
  </body>
</html>
```

```fud
@* routes/index.fud — la ruta: solo lo suyo *@
<link rel="layout" href="../layouts/_layout.fud">
<link rel="component" href="../components/app-card.fud">

@code {
  @server {
    import { db } from './db';
    export async function load() {
      return { title: 'Inicio', items: await db.query('SELECT …') };
    }
  }
}

<head>
  <title>@data.title</title>
</head>

<h1>@data.title</h1>
@foreach (const item of data.items) {
  <app-card title="@item.title">@item.description</app-card>
}

@section scripts {
  <script src="./analytics.js"></script>
}
```

---

## Notas para implementación

### Modos del parser

El parser mantiene una pila explícita de modos. Los modos son:

- `html` — modo por defecto, reconoce tags, texto, `@` como trigger de átomo Razor.
- `js` — dentro de `@(...)`, `@{ ... }`, `@code`, cabeceras de control. Delegación a Oxc.
- `css` — dentro de `<style>`, reconoce at-rules CSS y `@` como trigger de Razor con desambiguación.
- `raw` — dentro de `<script>`, `<textarea>`, `<title>`. Opaco hasta la tag de cierre.
- `svg` / `math` — case-sensitive, self-close XML-style permitido.

Las transiciones entre modos se producen en construcciones documentadas. Cada push al entrar, cada pop al salir. La anidación arbitraria está permitida donde la gramática lo describe (p.ej. `@if` dentro de `@foreach` dentro de `<p>` dentro de `<body>`).

### Validación semántica vs sintáctica

Algunas reglas se expresan como "error de compilación" pero no son detectables en el parse puro. Pasan a una fase posterior de análisis semántico sobre el AST:

- Lista blanca de `type` en `<script>` (descartada en decisión 43, pero aplica patrón para futuras).
- Atributos duplicados (decisión 45).
- `ref` en bucle (decisión 31).
- Anidación de `@server`/`@client` (decisión 33.a).
- Más de un `@server` o `@client` (decisión 33.b).
- Interpolación de no-primitivas detectable estáticamente (decisión 19).
- Custom element usado sin `<link rel="component">` correspondiente (decisión 41).
- `for...in` en la cabecera de `@foreach`: sólo detectable sobre el AST de Oxc (decisión 12).

### Delegación a Oxc

El balanceador propio del parser entra en acción en las cabeceras de expresiones explícitas (`@(...)`), las cabeceras de estructuras de control (`@if (...)`, `@foreach (...)`, etc.), y los límites de bloques `@{ ... }`. Cuenta:

- Paréntesis `()`, brackets `[]`, llaves `{}`.
- Strings `'...'`, `"..."`.
- Template literals `` `...` `` con `${}` anidados.
- Comentarios `// ...` y `/* ... */`.
- Regex literals `/.../flags` (con detección contextual para distinguir de división).

Una vez localizado el límite, se pasa el substring a Oxc para parsing y validación del AST JS/TS.

### Pendientes para v2+

- `?.` optional chaining en expresión implícita (decisión 3).
- `!` non-null assertion TS en expresión implícita (decisión 4).
- Llamadas, índices `[...]` y genéricos en expresión implícita (decisiones 3, 5).
- `ref` con expresiones complejas o colecciones (decisión 30, 31).
- Modificadores de evento (decisión 27).
- Comentarios Razor dentro de attr list (decisión 35).
- Anidación de HTML dentro de `@{ ... }` (decisión 16).
- Múltiples `@server` / `@client` si el caso de uso lo justifica (decisión 33.b).

---

## Índice de decisiones

> **Cómo se numera una decisión.** Toma el **siguiente número libre de esta tabla**, y entra en
> ella **al redactarse** la spec, no al implementarla. La regla existe porque lo contrario ya
> falló: SDD-34 reservó 100–106 en su cabecera el 15-08 y no las escribió aquí, así que BUG-23
> el 30-08 y SDD-36 el 31-08 miraron la tabla, la vieron libre desde 100 y numeraron encima.
> Un bloque reservado y no escrito es **invisible** para el siguiente que numere.

| # | Sección | Resumen |
|---|---------|---------|
| 1 | Transición `@` | `@@` → `@` literal |
| 2 | Transición `@` | Punto final no pertenece sin identificador |
| 3 | Transición `@` | Implícita = solo camino de propiedades (`?.`, llamadas, índices → explícita) |
| 4 | Transición `@` | `!` TS no soportado en implícita |
| 5 | Transición `@` | Genéricos `<T>` obligan a explícita |
| 6 | Transición `@` | Balanceador propio + Oxc para validar |
| 7 | Transición `@` | Heurística de email mantenida (`@@` precede al lookbehind: `a@@b` → `a@b`) |
| 8 | Transición `@` | Comillas obligatorias con `@` en atributos — **con la excepción de la 103**: un valor que es **una sola** expresión `@` puede ir sin ellas |
| 9 | Control flujo | `@else` y `else` ambas válidas; `case`/`default` siempre sin `@` |
| 10 | Control flujo | Whitespace y comentarios entre `}` y `else` |
| 11 | Control flujo | `@foreach` separado de `@for` |
| 12 | Control flujo | `for...in` rechazado en fase semántica (cabecera JS opaca) |
| 13 | Control flujo | Sin `@break` / `@continue` |
| 14 | Control flujo | `@switch` sin fall-through |
| 15 | Control flujo | Expresiones arbitrarias en `case` |
| 16 | Control flujo | `@{ ... }` solo JS, sin HTML anidado |
| 17 | Control flujo | Scope léxico para variables en `@{ ... }` |
| 18 | Interpolación | Escape HTML automático + `@raw` + `TrustedHTML`. **Precisada por la 154** |
| 19 | Interpolación | Solo primitivas escalares |
| 20 | Interpolación | Atributos como concatenación uniforme |
| 21 | Interpolación | Atributos booleanos: falsy omite, truthy sin valor |
| 22 | Interpolación | `class:foo` / `style:foo` condicionales |
| 23 | Interpolación | ~~Property binding exige `@...`~~ — **derogada por BUG-16**: acepta constante, expresión o nada |
| 24 | Interpolación | Property binding sin concatenación (y el error ya no lo degrada a atributo plano) |
| 25 | Interpolación | Property binding case-sensitive |
| 26 | Interpolación | Handler como referencia o lambda |
| 27 | Interpolación | Sin modificadores de evento |
| 28 | Interpolación | Cualquier nombre de evento; `@evento` = host literal |
| 28.a | Interpolación | Prefijo `bus:` — suscriptor, listener en `document` |
| 28.b | Interpolación | `bus:literal` y `bus:(expr)` — dos formas del nombre |
| 28.c | Interpolación | (Semántica, SDD-12) Resolución a literal + matching por valor (`bus:`+`emit`) |
| 28.d | Interpolación | `@evento` (host) vs `bus:evento` (document), no inferido |
| 29 | Interpolación | (Consecuencia) `@` distingue por posición; `bus:` activa bus — **precisada por la 100**: la cadena es la misma en todas partes, y lo que la posición decide es dónde un `(` adyacente es una llamada y dónde es prosa |
| 30 | Interpolación | `ref` solo identificador simple. **Precisada por la 155** |
| 31 | Interpolación | `ref` en bucle → error |
| 32 | `@code` | `@server`/`@client` sintaxis Razor genuina |
| 33.a | `@code` | No anidación entre regiones |
| 33.b | `@code` | Máximo uno de cada región |
| 33.c | `@code` | Imports dentro de regiones, elevados en emit. *(Precisión SDD-38: inscribirse en el registro raíz no es un side effect de los que prohíbe; un módulo de servicio es legal en zona neutra)* |
| 33.d | `@code` | Cero o un `@code` por componente |
| 34 | `@code` | Orden libre entre regiones |
| 63 | `@code` | ~~Estrategia de hidratación en `@client`~~ — **retirada de v1** (SDD-17) |
| 64 | `@code` | ~~Whitelist `eager/viewport/interaction/idle`~~ — **retirada de v1** |
| 65 | `@code` | ~~Default `interaction`~~ — **retirada de v1** |
| 66 | `@code` | Ni `@server` ni `@client` admiten parámetro |
| 35 | Comentarios | No en attr list |
| 35.a | Comentarios | No dentro de `@code`: ahí se comenta en JS (`FUD0114`) |
| 36 | Comentarios | No anidables |
| 37 | Comentarios | No se emiten |
| 38 | HTML | Subset estricto |
| 39 | HTML | Void elements estándar HTML5 |
| 40 | HTML | Self-closing JSX-style permitido |
| 41 | HTML | Tag names alfanuméricos con guión |
| 41.b | HTML | Modo SVG/MathML |
| 41.c | HTML | Sobre un componente, `property_binding` es la única vía de prop (BUG-16) |
| 42 | HTML | ~~Razor en `<style>` activo~~ **Revocada por la 136** |
| 42.a | HTML | ~~Lista blanca de at-rules CSS~~ **Revocada por la 136** |
| 42.b | HTML | ~~Lista cerrada estricta~~ **Revocada por la 136** |
| 42.c | HTML | ~~Escape `@@` en CSS~~ **Revocada por la 136** |
| 42.d | HTML | Razor en prelude y cuerpo de at-rules |
| 42.e | HTML | Nesting CSS nativo soportado |
| 43 | HTML | `<script>` raw puro, válvula de escape |
| 43.a | HTML | Atributos `<script>` sin restricción |
| 43.b | HTML | Múltiples `<script>` permitidos |
| 43.c | HTML | `<script>` sin restricción de modo |
| 44 | HTML | `disabled` y `disabled=""` equivalentes |
| 45 | HTML | Atributos duplicados → error |
| 46 | HTML | `:` en nombre de atributo |
| 47 | HTML | Orden de atributos preservado |
| 48 | HTML | Comentarios HTML se emiten |
| 49 | HTML | ~~Entities pass-through~~ — derogada por BUG-14: se decodifican en compilación |
| 50 | HTML | CDATA solo en SVG/MathML |
| 51 | HTML | Detección automática componente vs página (enmendada por la 183: el doctype es un layout) |
| 52 | HTML | ~~Fragments en componente~~ — sustituida por 75 |
| 53 | Documento | Orden top-level estricto en componente |
| 54 | Documento | Cero o un `@code` |
| 55 | Documento | Múltiples `<link rel="component">` |
| 56 | Documento | Whitespace libre |
| 57 | Documento | Solo `<!DOCTYPE html>` |
| 58 | Documento | `<head>` y `<body>` obligatorios y en orden |
| 59 | Documento | `<link rel="component">` solo en `<head>` en página |
| 60 | Documento | `@code` en `<head>` en modo página |
| 61 | Documento | Orden en `<head>` recomendado no estricto |
| 62 | Documento | `<head>` en componente se eleva |
| 75 | Documento | Identidad: envoltorio host + `<template shadowrootmode>` (DSD) |
| 75.a | Documento | Un único `<template shadowrootmode="open">` (`closed` fuera de v1) |
| 76 | Documento | Un único `<style>` en head, sin `host` (atributo solo de output) |
| 77 | Documento | `<style>`/`<link>` dentro del template quedan inline |
| 78 | Documento | Las instancias en página no cambian; el DSD lo materializa el emit |
| 79 | Control flujo | El `}` crudo siempre cierra el bloque; llave literal vía `&#123;`/`&#125;` |
| 80 | Control flujo | Test de `case` corta en el 1.er `:` a profundidad 0 (delimitadores y ternario) |
| 81 | Layouts | La ruta es el 3.er rol de documento, declarado con `<link rel="layout" href>` |
| 82 | Layouts | Un layout se identifica por su forma (doctype + `@RenderBody()`), no por su nombre (enmendada por la 183) |
| 83 | Layouts | Orden top-level de la ruta; markup multi-raíz, sin envoltorio host |
| 84 | Layouts | `@RenderBody` / `@RenderHead` / `@RenderSection` / `@section`, ortografía de Razor |
| 85 | Layouts | Paréntesis obligatorios; `@RenderSection` toma identificador desnudo; sección ausente = silencio |
| 86 | Layouts | Cardinalidad: 1 `@RenderBody`, ≤1 `@RenderHead`, nombres de sección únicos |
| 87 | Layouts | ~~Layouts anidados~~ · **REVOCADA (BUG-38)**: un layout no nombra un layout → `FUD0439` |
| 88 | Layouts | Cascada del `<head>` con orden determinista; gana la capa más interna |
| 89 | Layouts | En v1 el layout no declara `load`: recibe el `data` de la ruta. Su `@code` declara sus **props** y nada más (`FUD0700`, SDD-40); `FUD0437` retirado |
| 90 | Layouts | `@section` exclusivo del par ruta↔layout; en componentes es `<slot>` |
| 91 | Control flujo | `key (…)` obligatoria en `@foreach`/`@for`/`@while`, **siempre** (`FUD0540`); sin default. La excepción «solo con markup» se retiró: hacía que la regla apareciese y desapareciese según lo que hubiera dentro del cuerpo en ese momento |
| 92 | Control flujo | La key va en la cabecera, no en un elemento raíz: un bloque puede no tener raíz único |
| 93 | Control flujo | La key va FUERA del paréntesis: la cabecera llega a Oxc intacta y el `;` del `for` ya está tomado |
| 94 | Control flujo | `@if` / `@switch` no llevan key (`FUD0542`): su identidad es la rama tomada |
| 95 | Control flujo | Key duplicada no es error de compilación; gana la primera aparición |
| 96 | Interpolación | Un event binding es una **invocación**: `$event` + datos, handler plano (revisa la 26; retira la forma curried) |
| 97 | Interpolación | `$event` lo inyecta el compilador y vive en la reserva `$`; solo en la lista de argumentos de un event binding (enmendada por la 178) |
| 98 | Interpolación | La referencia desnuda (`@click="@toggle"`) sigue valiendo: el DOM la invoca con el evento (enmendada por la 173) |
| 99 | Interpolación | ~~La expresión implícita admite un sufijo de llamada balanceado, solo en valor de `@evento` / `bus:`~~ — **derogada por la 100**, que la absorbe |
| 100 | Interpolación | La expresión implícita es una **cadena**: `.n`, `?.n`, `( … )` y `[ … ]` repetidos y en cualquier orden |
| 101 | Interpolación | La adyacencia manda: la cadena nunca cruza un blanco (`@del (x)` es el camino `del` más texto) |
| 102 | Interpolación | El `.` colgante se anota y no se consume: la salida no cambia, el editor puede ofrecer los miembros |
| 103 | Interpolación | Valor de atributo sin comillas si es **una sola** expresión `@` (excepción a la 8, no su derogación) |
| 104 | Interpolación | `@( … )` es para lo que no es una cadena: operadores, `new`, ternarios, plantillas. **Enmendada por la 137** (fuera `await`) |
| 105 | Interpolación | El valor de una `.prop` admite un **literal escalar** desnudo: número, `true`, `false`, `null`, `undefined` |
| 106 | — | **Libre.** La reservó SDD-34 antes de la colisión de numeración y la devolvió al correr su bloque a 108–114. No está tomada: el siguiente que numere puede usarla |
| 107 | Documentación | **Dónde se documenta un componente**: el JSDoc del nivel superior de un tramo neutro documenta el componente, el del miembro de `props<T>()` documenta esa prop, y el del `new CustomEvent` documenta ese evento. Sin sintaxis nueva (SDD-36 §3.3) |
| 108 | Interpolación | `control` es atributo **reservado** con valor de expresión `@`, de la familia de `ref` (30) y no un prefijo (`FUD0590`) |
| 109 | Interpolación | **El elemento decide** qué se enlaza: `<form>`, elemento que porta valor, tag de componente, cualquier otro (grupo). `type` sin valor de usuario o `file` → `FUD0592`; `type` **dinámico** enlaza con `bindByType` (BUG-25) |
| 110 | Interpolación | Un nodo, un elemento por componente (`FUD0591`); la única excepción es un grupo de `<input type="radio">` |
| 111 | Interpolación | `formassociated` en el `<template shadowrootmode>` raíz marca un control-componente; fuera de ahí, `FUD0593`. **Enmendada por la 132** (el puente); `formassociated` es una propuesta de fudic, no del estándar |
| 112 | Interpolación | Sobre un tag de componente, `control` **cruza la referencia** del nodo como prop; la 151 queda intacta y no se emite `u` |
| 113 | Interpolación | El hueco del error lo escribe el **emit** (id estable + `aria-describedby` siempre); el runtime solo pone texto. **Enmendada por la 130** y **por la 131** (el resumen es una lista) |
| 114 | Interpolación | `control` dentro de un bucle → error (`FUD0594`), hermana de la 31 |
| 115 | Interpolación | Un `control` necesita un `<form control>` por encima (`FUD0595`); exento el control-componente, cuyo nodo se comprueba en el fichero del padre (BUG-25) |
| 116 | Control flujo | `@{ ... }` corre **en su sitio**, en las dos ramas y en las tres pasadas del cliente; y un nombre que el cuerpo de un bloque **asigna** va por closure, no por parámetro. Es lo que hace escribible el `@while` de la 91 (BUG-28) |
| 117 | Interpolación | Prefijo `delegate:nombre` — marcador sin valor, solo en cuerpo de bucle, `nombre` de la cabecera (enmendada por la 176) |
| 118 | Interpolación | `$nombre` lo inyecta el compilador (reserva `$`, hermana de la 97); solo en la lista de argumentos de un event binding (enmendada por la 177) |
| 119 | Interpolación | La unión es por **nombre**: `$day` ↔ `delegate:day`, ancestro más cercano que lo mencione |
| 120 | Interpolación | Un handler con `$nombre` no se invoca si el evento no nace bajo un marcador; sin `$nombre`, listener normal |
| 121 | Interpolación | `delegate:` no deja rastro en el DOM (ni atributo, ni índice) |
| 122 | `@code` | `inject` y `provide` son legales en las **tres zonas**; la zona decide dónde corre la línea (neutra en los dos lados, `@server` solo servidor, `@client` solo navegador) |
| 123 | `@code` | **Escribir un provider no cambia el nivel.** Solo `inject`, y solo en zona neutra o `@client`, promueve a N3; las reglas de hidratación no se tocan |
| 124 | `@code` | La jerarquía de contenedores es **código emitido** y un mapa publicado (`fud-ioc`), nunca derivada del DOM: el ancestro dueño puede ser N1 y la cascada sube por tag |
| 125 | `@code` | El dueño es el **primer contenedor de la cadena con registro** y la raíz el último eslabón; la factoría corre en el dueño, y vive en el módulo IoC de la ruta, no en su chunk |
| 126 | `@code` | **El contenedor raíz es la ruta** —una petición, una página— y muere con ella. No hay nivel «aplicación» |
| 127 | `@code` | Lo que cruza el cable son **valores publicados** bajo `token()` (`fud-di`), nunca instancias. Es la 151 aplicada al contenedor |
| 128 | `@code` | `load(ctx)` resuelve por `ctx.inject(…)` (`FUD0683`); el contenedor ambiente vive solo dentro de una factoría, y el `@code` de un componente lo reescribe el compilador |
| 129 | HTML | Un `<script>` de **código** no lleva cuerpo (`FUD0161`) y uno de **datos** sí, verbatim: lista cerrada `application/ld+json` + `importmap`. Precisa la 43, cuyo cuerpo el emit tiraba en silencio |
| 130 | Interpolación | `error="@nodo"` marca el elemento que dice el error de un nodo, donde el autor quiera; el compilador añade `id`, `aria-describedby` y, en un resumen de `<form>`, `aria-live`. Sin marcador no se emite nada. Mismo bloque que su control (`FUD0596`–`FUD0599`, BUG-41). **Enmendada por la 131** |
| 131 | Interpolación | `summary="@nodo"` marca el **resumen** de un form o de un grupo, y `error=` queda para un **control** (`FUD0600`/`FUD0601`). El resumen es una **lista** (`<ul>`), que el servidor y el cliente escriben igual (`FUD0602` donde no cabe); `fields` (booleano, solo junto a `summary=`) añade, tras un envío, el error de cada campo enlazado a él. Un `error=` puede describir desde fuera el control de un control-componente. Enmienda la 113 y la 130 (BUG-42) |
| 132 | Interpolación | **El puente de un componente lo escribe su autor**: `shadowrootreferencetarget` es HTML estándar y va en el `<template>` raíz, a mano, en **cualquier** componente; el compilador **no** elige campo. Sale igual en SSR sin JavaScript que en una instancia creada en el cliente. Con él, el servidor lo escribe al abrir la raíz, el cliente pasa `referenceTarget` a `attachShadow`, y `FudicControlElement` hace de respaldo sobre ese mismo elemento (traslada lo escrito en el host, y los labels donde no hay puente). Tiene que ser estático y nombrar un id de la plantilla (`FUD0605`). `formassociated` se mantiene: es la aportación de fudic, que quiere proponerla como estándar. Enmienda la 111 (BUG-42). *Primera redacción, corregida por Pedro el 2026-09-27: el compilador derivaba el puente del elemento con `control=` (`FUD0603`, `FUD0604`, retirados). Era invasivo, y el día que el respaldo sobre, obligaría a reescribir los envoltorios.* |
| 133 | Layout | El `<body>` de un layout es marcado: componentes, `@render`, expresiones, constructos y props del layout; solo `@{ }` queda fuera (`FUD0705`) y un hueco no vive dentro de un constructo (`FUD0443`). Revoca la regla del body de BUG-44 (`FUD0704` retirado) (SDD-48) |
| 134 | Layout | `@RenderBody(slot: "x")`, `@RenderSection(n, required: true, slot: "x")`: la ruta escribe hermanos y cada raíz sale con su `slot=`; una sección `required` sin declarar es `FUD0440`. Enmienda la 85 (SDD-48) |
| 135 | Snippets | Los argumentos de `@render` como una prop: literal tal cual, lo que lee el scope con `@` / `@( … )` (`FUD0444`, `FUD0445`). Revoca la 13 de SDD-29 (`FUD0833` retirado) (SDD-48) |
| 136 | HTML | El cuerpo de un `<style>` es CSS plano: Razor ahí —expresión, constructo, comentario, `@@`— es error (`FUD0132`); un `@` solo vale delante de una at-rule de la lista cerrada o de un prefijo de fabricante. Revoca la 42 y sus 42.a–c (SDD-49). **Precisada por la 141** |
| 137 | Interpolación | La vista es una función del estado: lista blanca de expresiones (`FUD0900`, `FUD0902`–`FUD0906`) y de nombres libres —template, `@code`, `data`, globales iguales en los dos lados— (`FUD0907`). Enmienda la 104 (SDD-51). **Enmendada por la 162** |
| 138 | Interpolación | `@{ }` admite declaraciones, asignaciones, llamadas, condicionales y bucles (`FUD0908`); reasigna variables del template o `let` neutros, nunca muta objetos (`FUD0900`, `FUD0901`) (SDD-51). **Enmendada por la 162** |
| 139 | HTML | Los atributos `on*` nativos son error, estáticos o dinámicos (`FUD0909`): la CSP no los ejecuta (SDD-51) |
| 140 | Interpolación | Un atributo URL sin origen fijo se escribe con `setUrl`, el mismo guardia en servidor y navegador; `trustedUrl()` marca la excepción en el valor (SDD-51) |
| 141 | Interpolación | Lo que la revisión añadió: `FUD0910`–`FUD0919`, los manejadores leen nombres de la vista, y el cliente evalúa cada valor en su sitio (SDD-51 §3.8). **Enmendada por la 162** |
| 142–153 | Props | Viven en [props-spec.md](../sdd/props-spec.md) (constantes, nivel, spread `...item`, callback, cruce). Eran 75–86 allí y chocaban con las 75–86 de aquí; renumeradas en SDD-54. La 152 y `bind:` están **derogados** |
| 154 | Interpolación | `@raw` es el único contenido de su elemento (`FUD0990`) y solo pinta un valor `trustedHtml()`; lo demás se escapa. Precisa la 18 (SDD-54) |
| 155 | Interpolación | La variable de un `ref` la declara el autor en `@client`; el compilador le asigna el nodo al crear o hidratar y la anula al desmontar. Precisa la 30 (SDD-54) |
| 156–157 | Props | Viven en [props-spec.md](../sdd/props-spec.md): el resto `...resto` de `props<T>()` (156) y el spread de atributos sobre un elemento nativo (157) (SDD-55) |
| 158 | Interpolación | En la vista `\|` es el pipe sobre un preset de `@fudic/i18n`; el locale lo pone el compilador. El OR de bits deja de existir en la vista. Enmienda SDD-51 §3.2 (SDD-58) |
| 159 | Interpolación | Lo que la vista pinta como texto se traduce sin marca: texto, atributos traducibles y literales en posición de resultado; `translate="no"` excluye (SDD-58) |
| 160 | Interpolación | Un mensaje es una frase: texto, `{hueco}` y `<n>…</n>`; la traducción reordena y el emit sigue su orden (SDD-58) |
| 161 | Interpolación | `t()` solo en el valor de una prop y en código TS, con un literal como primer argumento (`FUD1020`) (SDD-58) |
| 162 | Interpolación | La vista es una lista blanca portable: lo que se baja igual a seis lenguajes; una sola llamada, leer un valor reactivo (`FUD1140`–`FUD1148`). Enmienda la 137, la 138 y la 141 (SDD-61) |
| 163 | Control flujo | `@empty` tras el cuerpo de un bucle, pintado con cero vueltas (`FUD1149`) (SDD-61) |
| 164 | `@code` | Lo que el servidor evalúa del `@code` y sus stores sigue la misma lista, con tipos portables (`FUD1150`, `FUD1153`) (SDD-61) |
| 165 | `@code` | `now()` solo como inicializador de una señal; viaja en `fud-state` (`FUD0912`) (SDD-61) |
| 166 | Interpolación | Colecciones: `filter`, `map`, `reduce`, `toSorted` y `.length`; `<` entre textos y entre fechas (`FUD1145`) (SDD-61) |
| 167 | `.fudapi` | `html`: `TrustedHTML` para la vista y texto en el cable; la marca no cruza el contrato y `@raw` lo escapa (SDD-61) |
| 168 | Control flujo | `@await data.<campo> { … } @catch (e) { … }` sobre un campo `later`; sin rama de espera (`FUD1320`, `FUD1321`, `FUD1323`) (SDD-70) |
| 169 | Control flujo | Un `@await` espera al anterior; solo en la vista de una ruta o una página, fuera del `<head>` (`FUD1322`) (SDD-70) |
| 170 | `.fudapi` | `later` detrás del tipo de un campo de `load`: el handler lo devuelve como promesa (`FUD1324`) (SDD-70) |
| 171 | `.fudapi` | `pipe <nombre>` con `on <tipo>+` y parámetros; da texto; `implement` devuelve el pipe; implementación TS una vez en `src/pipes` (`FUD1340`) (SDD-71) |
| 172 | Interpolación | La vista importa el `export default` de la carpeta de pipes; `a \| p` se emite `p.format(a, idioma)`; presets en `@fudic/core`. Enmienda 158 y SDD-61 §3.9 (SDD-71) |
| 173 | Interpolación | En `@fudic:result`, `@fudic:error` y `bus:`, referencia y lambda reciben el `detail`; la llamada, igual. Tipado por el `form:=` y por los receptores del bus. Enmienda la 98 (SDD-72) |
| 174 | `.fudapi` | `catches <status>+` en una función: ese error llega a quien llamó, no a `error-pages`; con un form, la unión (SDD-74) |
| 175 | `.fudapi` | El servidor manda el código de un `fails`; la página pone su texto. En `load`, `FUD1360` (SDD-74) |
| 176 | Interpolación | `delegate:nombre="click change"`: el marcador sirve solo a esos eventos; sin valor, a todos. Un `@evento` en un bucle avisa (`FUD1380`). Enmienda la 117 (SDD-72) (enmendada por la 179) |
| 177 | Interpolación | La fila delegada se lee sin `$`, suelta o dentro de un argumento: `@borrar(p)`, `@borrar(p.id, i)`; `$p` es `FUD1383` y un nombre que choca, `FUD1382`. Enmienda la 118 (SDD-72) |
| 178 | Interpolación | `$value` en los argumentos de un handler: el valor del control que disparó el evento (o del marcado, delegado), tipado como en `control=`; `FUD1462`–`FUD1464`. Enmienda la 97 (SDD-80) (enmendada por la 182) |
| 179 | Interpolación | Handlers con nombre `@click.borrar`, pedidos por `delegate:p="click.borrar"`; solo delegados (`FUD1466`); nombre `[a-z][a-z0-9-]*` (`FUD1465`). Enmienda la 176 (SDD-80) |
| 180 | `.fudapi` | `runs remote`: la regla la pregunta el navegador mientras se escribe; `debounce`, `use`/`skip` (`FUD1460`, `FUD1461`); solo `remote` tiene ruta (SDD-80) |
| 181 | `.fudapi` | `file`, `file?`, `file[]`: en cuerpo, `form`, `->` y `type`; no en URL (`FUD1480`), datos de página (`FUD1481`), valor inicial (`FUD1482`), `rule`/`fails` (`FUD1483`). Reglas `max-size` y `accept`; tamaños con unidad (`FUD1487`) (SDD-81) |
| 182 | Formularios | `<input type="file">` con `bindFile`; `multiple` casa con el tipo (`FUD1484`, `FUD1485`, `FUD1486`); `accept` escrito desde la regla; `$value` `File \| null` / `readonly File[]`. Enmienda la 178 (SDD-81) |
| 183 | Documento | Toda página enlaza un layout: un fichero con doctype es un layout, sin huecos `FUD1580`; `_error.fud` sin layout `FUD1581`; la CLI sin layout se niega (`FUD1582`). Enmienda la 51 y la 82 (SDD-88) |
