/**
 * The type surface of a form. Every type lives here and every implementation
 * imports from here, so no two modules can disagree and nothing needs a cycle.
 *
 * The shape of a node follows the reactivity of `@fudic/core`: a control is READ
 * BY CALLING IT, exactly like a signal, and so are its errors, its touched flag
 * and its dirty flag. A form is the place where the most reactive state is read
 * in a single file, and two ways of reading in that file — `count()` for a signal
 * and `title.value` for a control — is one too many.
 */

import type { ValidateOn } from './validate-on.js';
import type { Validity } from './validity.js';

/** The errors of one node. `{ required: true }`, `{ minLength: 3 }`, `{ range: 'u8' }`. */
export type Errors = Readonly<Record<string, unknown>>;

/** rule name → the sentence for it, given whatever the validator measured against. */
export type Messages = Readonly<Record<string, (v: unknown) => string>>;

/** Anything readable in a tracked way. The `Readable<T>` of `@fudic/core`. */
export type Readable<T> = () => T;

/**
 * Literal widening at the factory boundary.
 *
 * Without it, `control('')` infers `Control<''>` — a control that can only ever
 * hold the empty string — and the first `set('hello')` is a type error. The
 * initial value of a field says what KIND of value it holds, never which one.
 */
export type Widen<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends boolean
      ? boolean
      : T;

/** How a validation runs: `$validate(opts)` and `validate(opts)`. */
export interface ValidateOptions {
  /** Whether the server-only rules take part: what the server validates a request with. */
  readonly server?: boolean;
  /**
   * The server's `ctx` of the request (SDD-80 §3.2): a rule the server runs is given it as the
   * third argument of its check, with what its own middlewares add.
   */
  readonly ctx?: unknown;
}

/**
 * A leaf. Holds a value and the interaction state around it, and nothing else:
 * `disabled` belongs to the element, not to the model.
 */
export interface Control<T> {
  /** TRACKED read of the value. The only way to read it. */
  (): T;
  /** Write. Normalises `undefined` to `null` and updates `dirty`. */
  set(v: T): void;
  /** Errors of the last validation, or `null`. Tracked read. */
  readonly errors: Readable<Errors | null>;
  /** The user has been through this field. Whoever binds it decides, not the model. */
  readonly touched: Readable<boolean>;
  /**
   * The value differs from the reference value (`Object.is`): the initial one, until `$set`
   * or `reset(v)` makes the value they write the new reference.
   */
  readonly dirty: Readable<boolean>;
  /** Marks `touched`. Idempotent. */
  touch(): void;
  /** Back to the initial value, or to the given one. Clears errors, touched and dirty. */
  reset(v?: T): void;
  /**
   * Validates THIS control alone, with the root of the form it belongs to as the `root` of
   * its rules, and publishes if the value has not moved meanwhile. Resolves to whether the
   * control is valid. A control that belongs to no form has no root: it rejects with a
   * `TypeError`.
   */
  validate(opts?: ValidateOptions): Promise<boolean>;
  /**
   * The text of the current error, or `''`. Tracked. Worded by this control's own
   * `messages`, then by `setMessages`, then by the rule's code.
   */
  readonly message: Readable<string>;
  /**
   * When this control validates itself before the submit (`ValidateOn`): its own option, else
   * that of the nearest form above it, else `Blur | Input`. Not tracked — it is settled once
   * the control is in its form.
   */
  readonly validateOn: () => ValidateOn;
  /**
   * Whether the current value obeys the rules, under this control's `validity` (BUG-42 §4.3).
   * Tracked and SILENT: reading it publishes nothing, marks nothing and changes no message.
   */
  readonly valid: Readable<boolean>;
  /**
   * True while an asynchronous rule of this control has not answered for the current value
   * (SDD-80 §3.4): from the moment a validation asks it until it answers. Tracked.
   */
  readonly pending: Readable<boolean>;
}

/** What `control()` and the typed factories take besides the value and the rules. */
export interface ControlOptions {
  /** This control's texts, by rule. They win over `setMessages`. */
  readonly messages?: Messages;
  /** When this control validates itself. Wins over the form's. */
  readonly validateOn?: ValidateOn;
  /** What counts for this control's validity. Wins over the form's. */
  readonly validity?: Validity;
}

/** The width a typed control declares. Inert data for the model, contract for transport. */
export type TypeTag =
  | 'u8'
  | 'i8'
  | 'u16'
  | 'i16'
  | 'u32'
  | 'i32'
  | 'f32'
  | 'f64'
  | 'bool'
  | 'str'
  | 'date'
  | 'arr'
  /** One file, `File | null` (SDD-81 §3.6). */
  | 'file'
  /** Several files, `readonly File[]`: one control, one `<input multiple>`, not a list of `file`. */
  | 'file[]';

/**
 * The bytes a call in flight has moved (SDD-81 §3.4): the upload first, then the download.
 * `total` is `null` when the other end did not say how many there are.
 */
export interface Progress {
  readonly loaded: number;
  readonly total: number | null;
  readonly phase: 'up' | 'down';
}

/**
 * A control that also declares its type. The declared width IS a range, so it
 * validates; the encoder that turns it into bytes belongs to transport.
 */
export interface TypedControl<T> extends Control<T> {
  readonly type: TypeTag;
  /** Only on `arr`: the tag of its elements. */
  readonly of?: TypeTag;
}

/**
 * A validator. Takes the value and the ROOT form, for the rules that look at
 * another field. Returns `null` when the value is good. May be asynchronous.
 *
 * Nobody writes one by hand: a rule is declared in a `.fudapi` (SDD-60), and the code
 * generated from it builds the validator, whose body is the function given to the rule's
 * `check`. `R` is the form the rule expects; left alone it is the untyped form, which is
 * what a rule that never looks at a sibling wants.
 */
export type Validator<T, R = AnyForm> = (
  value: T,
  root: R,
) => Errors | null | Promise<Errors | null>;

/**
 * The HOLE a rule is dropped into: the type of a validator list.
 *
 * Its root is `never`, and that is the whole trick. A function that asks for a
 * NARROWER root is not assignable to one promising to take any form — parameters
 * are contravariant and `strictFunctionTypes` is on — so a hole declared with the
 * wide root would reject `(v: string, root: Post) => …` and force a cast on every
 * rule that crosses fields. `never` is assignable to every type, so a hole that
 * asks for `never` accepts EVERY root. The price is that nothing can be passed to
 * it, and the library pays it once, in `runRule` (see `run-rule.ts`).
 */
export type AnyValidator<T> = Validator<T, never>;

/** A schema is an object of nodes. Its key order is the contract both ends share. */
export interface Schema {
  readonly [field: string]: AnyNode;
}

/** A node is a control or a nested form. Two kinds, not three (a group IS a form). */
export type AnyNode = Control<unknown> | AnyForm;

/**
 * A form whose schema is not statically known: what a validator receives as `root`.
 *
 * It is the `$` API alone and NOT `Form<Schema>`, because `Form<S>` is an
 * intersection with an interface and TypeScript grants no implicit index signature
 * to those: a group would not be assignable to it, and every schema containing one
 * would fall back to `Schema` and lose its field types. A validator that needs a
 * sibling field reaches it through the schema it knows, not through this.
 */
export type AnyForm = FormApi<Schema>;

/** The value of one node. */
export type ValueOf<N> = N extends Control<infer T>
  ? T
  : N extends { readonly $schema: infer S extends Schema }
    ? Value<S>
    : never;

/** The value of a whole schema, in keyed form. */
export type Value<S extends Schema> = { [K in keyof S]: ValueOf<S[K]> };

/** One node of a patch: a control takes its value, a group takes a patch of its own. */
export type PatchOf<N> = N extends Control<infer T>
  ? T
  : N extends { readonly $schema: infer S extends Schema }
    ? Patch<S>
    : never;

/**
 * What `$patch` takes: partial at EVERY level, which is what the write does. A
 * `Partial<Value<S>>` would only be partial at the top and would demand a complete
 * object for a group, which is the case a patch exists for.
 */
export type Patch<S extends Schema> = { [K in keyof S]?: PatchOf<S[K]> };

/**
 * The value of a schema without keys (SDD-56 §4.17). Its order is `Object.keys(schema)`, which
 * TypeScript cannot turn into a tuple: the shape is the schema's, the type only says it is an
 * array of that schema.
 */
export type Positional<S extends Schema> = readonly unknown[] & { readonly '~schema'?: S };

/** Errors of a whole form, indexed by path: `{ title: {…}, 'seo.canonical': {…} }`. */
export type ErrorMap = Readonly<Record<string, Errors>>;

/** What `form()` takes besides its schema. */
export interface FormOptions<S extends Schema> {
  /** The form-level rule: the error that belongs to no single field. */
  readonly summary?: (root: Form<S>) => Errors | null | Promise<Errors | null>;
  /** The texts of the summary, by rule. They win over `setMessages`. */
  readonly messages?: Messages;
  /** When the controls of this form validate themselves, unless a control chose its own. */
  readonly validateOn?: ValidateOn;
  /** What counts for the validity of its controls, unless a control chose its own. */
  readonly validity?: Validity;
  /**
   * The statuses this form keeps when it is sent with `form:=@save` and the server refuses it:
   * they are painted on the form, and never reach `errorPages`. `DEFAULT_CATCHES` — 400, 409
   * and 422 — unless it says otherwise: `[...DEFAULT_CATCHES, 403]` adds one, `[422]` keeps one.
   */
  readonly catches?: readonly number[];
}

/**
 * What `group()` takes besides its schema and its rules: a form's options without `summary`,
 * because a group's rules already are its summary (BUG-42 §4.4).
 */
export interface GroupOptions {
  /** The texts of the group's own errors, by rule. They win over `setMessages`. */
  readonly messages?: Messages;
  /** When the controls of this group validate themselves, unless a control chose its own. */
  readonly validateOn?: ValidateOn;
  /** What counts for the validity of its controls, unless a control chose its own. */
  readonly validity?: Validity;
}

/** One entry of a summary: which node it belongs to (`''` the form or group itself), and what it says. */
export interface Issue {
  readonly path: string;
  readonly message: string;
  /**
   * `#id` of the field it belongs to, when the field has an `id` and its `<form>` is bound in a
   * template: what a summary the author paints links to. Absent for the form's own errors.
   */
  readonly href?: string;
}

/** The `$` namespace of a form. Its fields hang next to it, by name. */
export interface FormApi<S extends Schema> {
  /** The whole value, keyed. TRACKED: reading it inside an effect subscribes it. */
  readonly $value: Readable<Value<S>>;
  /**
   * The value without keys: declaration order, a group as its own nested array, `undefined`
   * as `null` at any depth (SDD-56 §4.17). Tracked.
   */
  readonly $positional: Readable<Positional<S>>;
  /**
   * TOTAL assignment. A missing field is a `TypeError` naming it; nothing empties in silence.
   * An array assigns by position, and a length that is not the schema's is a `RangeError`.
   */
  $set(v: Value<S> | Positional<S>): void;
  /** PARTIAL assignment, at every level. What is not mentioned is not touched. */
  $patch(v: Patch<S>): void;

  /** Runs the validators and publishes the result. Resolves to whether the form is valid. */
  $validate(opts?: ValidateOptions): Promise<boolean>;
  /** The error map by path of the last validation, or `null`. Tracked read. */
  readonly $errors: Readable<ErrorMap | null>;
  /** The form-level error — the union of every summary rule that failed — or `null`. Tracked. */
  readonly $summary: Readable<Errors | null>;
  /** The first of `$messages()`, or `''`. Tracked. */
  readonly $message: Readable<string>;
  /** Every text of its own summary, in rule and key order, or `[]`. Tracked. */
  readonly $messages: Readable<readonly string[]>;
  /**
   * Its own texts and, after a submit, the visible error of every node below it, in declaration
   * order, with a group's own texts ahead of its fields. What a summary with `fields` paints.
   * Tracked.
   */
  readonly $issues: Readable<readonly Issue[]>;
  /** A submit was attempted. `bindForm` marks it; `$reset` and `$set` clear it. Tracked. */
  readonly $submitted: Readable<boolean>;
  /**
   * The last send of `form:=` went well, and nothing has changed since: a change, another
   * submit, a reset of the user or `$set` put it back to `false`. `$reset()` does not, so a page may
   * empty the form when it hears `fudic:result`. Tracked.
   */
  readonly $sent: Readable<boolean>;
  /**
   * Whether the whole tree and its own rules hold, under each control's `validity` (BUG-42 §4.3).
   * Tracked and SILENT. A reading for the view, not the gate of the submit.
   */
  readonly $valid: Readable<boolean>;
  /** True while any node of the form, or a rule of its own, is pending (SDD-80 §3.4). Tracked. */
  readonly $pending: Readable<boolean>;
  /**
   * The bytes the send of `form:=` has moved while it is in flight, the upload and then the
   * download; `null` when none is (SDD-81 §3.6). What a `<progress>` reads. Tracked.
   */
  readonly $progress: Readable<Progress | null>;
  /**
   * Stops the send of `form:=` in flight, the upload included: its call is aborted, nobody hears
   * a result or an error, and `$progress()` goes back to `null` (SDD-81 §3.6). Nothing in flight:
   * nothing happens.
   */
  $cancel(): void;
  /** Publishes errors that came from outside (a 422), indexed by path. */
  $setErrors(errors: ErrorMap | null, summary?: Errors | null): void;
  /** Whether a refusal with this status is this form's to paint (its `catches`). */
  $catches(status: number): boolean;

  /** `touch()` all the way down. What a submit needs for the errors to be visible. */
  $touch(): void;
  /** Back to the initial state: values, errors, touched and dirty. */
  $reset(): void;

  /** The field names, in declaration order. */
  $fields(): readonly (keyof S & string)[];
  /**
   * A new form with this one's schema, rules and options, in its initial state. What a server
   * validates a request on: the exported form is one for every request at once.
   *
   * `this` and not `Form<S>`: called on a `Form<S>` it IS `Form<S>`, and a `Form<S>` returned
   * by name would stop every form from being an `AnyForm` (see `AnyForm`).
   */
  $fresh(): this;
  /** The schema as declared. It is the template both ends import, and it is inert. */
  readonly $schema: S;
}

/** A form is its `$` API plus its fields by name. */
export type Form<S extends Schema> = FormApi<S> & { readonly [K in keyof S]: S[K] };

/** A group IS a nested form. That is why there is no third kind of node. */
export type GroupNode<S extends Schema> = Form<S>;
