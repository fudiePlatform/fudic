import type { Token } from './types.js';

/**
 * A token for a value that is not a class. Between providers the identity is the object:
 * `token('x') !== token('x')`. What `publish` sends from the server is stored and looked up by
 * name, though, so two tokens with the same name share that value: give each token its own.
 */
export function token<T>(name: string): Token<T> {
  return { name };
}
