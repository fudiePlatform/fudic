import { statics } from '@fudic/ssr';

export const tag = "app-calendar";
export const css = `:host{display:block;}.grid{display:grid;grid-template-columns:repeat(7, 1fr);gap:2px;}.cell{padding:0.25rem;text-align:center;}.cell button{font:inherit;cursor:pointer;}`;
const $S = statics("<div class=\"grid\"> <!---->", " <div class=\"cell\"> <span>", "</span> <button>e</button> </div> <!---->", " </div></template>");

export function render($w, $host, props, $ioc) {
  let { days } = props ?? {}; days ??= ([]);
  { const $id = $host.get('data-fud-id'); $w.state($id && +$id, [days]); }
  $w.start($host);
  $w.shadow($host);
  $w.s($S[0]);
  for (const day of days) {
    $w.s($S[1]);
    $w.text(String((day.n) ?? ''));
    $w.s($S[2]);
  }
  $w.s($S[3]);
}