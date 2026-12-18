/** Translations (SDD-58): what the view says, found the same way by the extraction and the emit. */
export type { Message, Phrase, AttributeMessage, ResultLiteral, TCall, ViewMessages, MessageSource, CallSource } from './messages.js';
export { collectMessages, collectCalls, holeName, isInline } from './messages.js';
export { IMPLICIT_T } from './ast.js';
export { extractMessages, extractScriptMessages, contextOf, type ExtractOptions } from './extract.js';
export type { LocaleCompile, LocalizedSource } from './localize.js';
export { localizeSource, isRtl } from './localize.js';
export { localizedIo, translateScript } from './script.js';
