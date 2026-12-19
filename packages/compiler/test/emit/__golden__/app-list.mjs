import { statics } from '@fudic/ssr';

export const tag = "app-list";
export const css = `:host{display:block;}.list{margin:0;padding:0;list-style:none;}.row{display:flex;gap:0.5rem;align-items:baseline;}.tag{font-size:0.7rem;color:#666;}.empty{color:#888;font-style:italic;}`;
const $S = statics("<ul class=\"list\"> <!---->", " <li class=\"row\"> <span>", "</span> <!---->", " <span class=\"tag\">", " </li> <!---->", " <li class=\"empty\">", "</li> <!---->", " </ul></template>");

export function render($w, $host, props, $ioc) {
  let { rows, empty } = props ?? {}; rows ??= ([]); empty ??= ('Sin elementos');
  { const $id = $host.get('data-fud-id'); $w.state($id && +$id, [rows, empty]); }
  $w.start($host);
  $w.shadow($host);
  $w.s($S[0]);
  let $n0 = false;
  for (const row of rows) {
    $n0 = true;
    $w.s($S[1]);
    $w.text(String((row.label) ?? ''));
    $w.s($S[2]);
    for (const mark of row.tags) {
      $w.s($S[3]);
      $w.text(String((mark) ?? ''));
      $w.s($S[2]);
    }
    $w.s($S[4]);
  }
  if (!$n0) {
    $w.s($S[5]);
    $w.text(String((empty) ?? ''));
    $w.s($S[6]);
  }
  $w.s($S[7]);
}