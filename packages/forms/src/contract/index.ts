/**
 * `@fudic/forms/contract`: what the modules generated from a `.fudapi` import (SDD-60 §3.10).
 * Internal: the developer never writes against it. The factories and validators are today's;
 * what is new is the registry of implementations, the rules declared in a `.fudapi`, `require`,
 * the templates of the texts and `uuid`.
 */

export { form, build } from '../form.js';
export { group } from '../group.js';
export { control } from '../control.js';
export { DEFAULT_CATCHES } from '../catches.js';
export { ValidateOn } from '../validate-on.js';
export { Validity } from '../validity.js';
export { setMessages } from '../messages.js';
// The validators of before SDD-60 (§3.10): what a rule of a `.fudapi` replaced, internal now.
export { validator } from '../validators/validator.js';
export { serverValidator } from '../validators/server.js';
export { asyncValidator } from '../validators/async.js';
export { required } from '../validators/required.js';
export { minLength } from '../validators/min-length.js';
export { maxLength } from '../validators/max-length.js';
export { min } from '../validators/min.js';
export { max } from '../validators/max.js';
export { pattern } from '../validators/pattern.js';
export { u8 } from '../typed/u8.js';
export { i8 } from '../typed/i8.js';
export { u16 } from '../typed/u16.js';
export { i16 } from '../typed/i16.js';
export { u32 } from '../typed/u32.js';
export { i32 } from '../typed/i32.js';
export { f32 } from '../typed/f32.js';
export { f64 } from '../typed/f64.js';
export { bool } from '../typed/bool.js';
export { str } from '../typed/str.js';
export { date } from '../typed/date.js';
export { arr } from '../typed/arr.js';
export { file } from '../typed/file.js';
export { files } from '../typed/files.js';
export { maxSize } from '../validators/max-size.js';
export { accept } from '../validators/accept.js';
// What the implementations of `rules.fudapi` answer `max-size` and `accept` with (SDD-81 §3.2).
export { accepted, withinSize, type Files } from '../validators/file-checks.js';
export { uuid, UUID } from './uuid.js';
export {
  formOf,
  type Bool,
  type DateField,
  type FileField,
  type FileListField,
  type List,
  type Num,
  type Str,
  type Validated,
} from './form.js';
export {
  rule,
  askRemoteRulesHere,
  camel,
  remoteRule,
  runRulesWith,
  type Around,
  type Check,
  type RemoteRule,
  type Rule,
  type RuleSpec,
  type Verdict,
} from './rule.js';
export { askRemote, type Asking, type Question } from './remote.js';
export {
  compare,
  contains,
  isEmpty,
  lengthOf,
  requireOn,
  requireRule,
  same,
  validAt,
  valueAt,
  type Test,
} from './require.js';
export { messages, text } from './text.js';
export { asDeclared, onFilled } from '../page-forms.js';
export {
  Slot,
  folderOf,
  inTurn,
  loading,
  settled,
  loadingFile,
  resetRegistry,
  setFolders,
  takeRefusal,
  type Side,
} from './registry.js';
export type { AnyForm, Form, Schema } from '../types.js';
