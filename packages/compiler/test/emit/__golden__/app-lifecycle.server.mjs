import { statics, startTag } from '@fudic/ssr';
import { render as renderAppLifecycleRow } from './app-lifecycle-row.mjs';

export const tag = "app-lifecycle";
export const css = `:host{display:block;}:host([variant="highlight"]) .box{border-color:gold;}.box{border:1px solid #ddd;}`;
const $S = statics("<div class=\"box\">", "</app-lifecycle-row>", "</div></template>");

export function render($w, $host, props, $ioc) {
  let { variant, rows } = props ?? {}; variant ??= ('default'); rows ??= ([]);
  { const $id = $host.get('data-fud-id'); $w.state($id && +$id, [variant, rows]); }
  $host.set("role", "group");
  { const $v = (variant); if ($v === true) $host.set("variant", ''); else if ($v !== false && $v != null) $host.set("variant", String($v)); }
  $w.start($host);
  $w.shadow($host);
  $w.s($S[0]);
  for (const row of rows) {
    const $h0 = startTag("app-lifecycle-row");
    $h0.set('data-fud-id', String($w.claim()));
    renderAppLifecycleRow($w, $h0, { "label": (row.label) }, $ioc);
    $w.s($S[1]);
  }
  $w.s($S[2]);
}