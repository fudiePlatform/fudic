/**
 * `fudic g rule <name>` (CLI-12): its declaration in `src/rules/<name>.fudapi` — on a field of
 * text, failing with its own name — and its `check`, where `--runs` puts it: `both` in the
 * project's browser folder, which both ends load; `server` and `remote` in its server folder.
 */

import { joinPosix } from '../paths.js';
import { renderTemplate } from '../templates.js';
import { nodeReadIo, type ReadIo } from '../io.js';
import type { Plan, RuleOptions } from '../types.js';
import { camel, declaredFile, declaredId, planDeclared } from './declared.js';

/** Where a rule is declared, inside `src/`, by convention. */
const FOLDER = 'rules';

export function planRule(name: string, opts: RuleOptions, io: ReadIo = nodeReadIo()): Promise<Plan> {
  return planDeclared('rule', name, FOLDER, opts, io, (target) => {
    const onServer = opts.runs !== 'both';
    return {
      kind: 'rule',
      files: [
        { path: declaredFile(FOLDER, name), contents: renderTemplate('rule/rule.fudapi.tmpl', { name, runs: opts.runs }), what: `the declaration: on a field of text, runs ${opts.runs}` },
        {
          path: joinPosix(onServer ? target.config.server : target.config.browser, FOLDER, `${name}.ts`),
          contents: renderTemplate('rule/check.ts.tmpl', { symbol: camel(name), id: declaredId(FOLDER, name), name }),
          what: onServer ? 'its check, on the server' : 'its check, in the browser and on the server',
        },
      ],
      // A rule the server runs is called like a function: through @fudic/http.
      pkgs: onServer ? ['@fudic/forms', '@fudic/http'] : ['@fudic/forms'],
      use: ['Use it on a field of a form, with the text of its error:', `  ${name}  "…"`],
    };
  });
}
