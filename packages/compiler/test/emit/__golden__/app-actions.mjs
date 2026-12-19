import { statics } from '@fudic/ssr';

export const tag = "app-actions";
export const css = `:host{display:block;}.list{margin:0;padding:0;list-style:none;}.row{display:flex;gap:0.5rem;align-items:baseline;}.row button{font:inherit;cursor:pointer;}`;
const $S = statics("<ul class=\"list\"> <!---->", " <li class=\"row\"> <span>", "</span> <button class=\"none\">-</button> <button class=\"event\">e</button> <button class=\"data\">d</button> <button class=\"both\">ed</button> <button class=\"reversed\">de</button> <button class=\"bare\">x</button> </li> <!---->", " </ul></template>");

export function render($w, $host, props, $ioc) {
  let { rows } = props ?? {}; rows ??= ([]);
  { const $id = $host.get('data-fud-id'); $w.state($id && +$id, [rows]); }
  $w.start($host);
  $w.shadow($host);
  $w.s($S[0]);
  for (const row of rows) {
    $w.s($S[1]);
    $w.text(String((row.label) ?? ''));
    $w.s($S[2]);
  }
  $w.s($S[3]);
}