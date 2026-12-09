/**
 * The bulbs in the order their plugin wrote them.
 *
 * Volar merges the code actions of every plugin and drops repeated titles with a `dedupe` that
 * walks the list backwards and keeps that order: what reached the editor was each list reversed,
 * so a repair written first («Remove 'unsafe-eval'») came out after its explanation and its
 * silences. Each plugin's list is handed over reversed, and Volar's reversal puts it back.
 */

import type { LanguageServicePlugin } from '@volar/language-service';

/** Every plugin, its code actions handed to Volar so that they come out in the order written. */
export function actionsInOrder(plugins: readonly LanguageServicePlugin[]): LanguageServicePlugin[] {
  return plugins.map((plugin) => ({
    ...plugin,
    create(context) {
      const instance = plugin.create(context);
      const actions = instance.provideCodeActions?.bind(instance);
      if (actions === undefined) return instance;
      return {
        ...instance,
        async provideCodeActions(document, range, codeActionContext, token) {
          return (await actions(document, range, codeActionContext, token))?.slice().reverse();
        },
      };
    },
  }));
}
