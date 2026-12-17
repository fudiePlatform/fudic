/**
 * The version of the contract this copy of `@fudic/deploy` speaks. A connector sets its `contract`
 * to it, imported from its own copy, and fudic loads only a connector that speaks its own. It rises
 * only with a breaking change: a field removed or changed in a type a connector receives or
 * returns. A new optional field does not raise it.
 */
export const CONTRACT = 1;
