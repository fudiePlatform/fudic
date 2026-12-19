import { statics, startTag } from '@fudic/ssr';
import { render as renderAppButton } from './app-button.mjs';

export const tag = "app-card";
export const css = `:host{display:block;}.card{border:1px solid #ddd;border-radius:8px;padding:1rem;.body{margin-top:0.5rem;}}.card.highlight{border-color:gold;}`;
const $S = statics("<header><h2>", "</h2></header> <!---->", " <div class=\"body\"><slot></slot></div> <!---->", " ", " <!---->", " Cerrar <!---->", " Abrir <!---->", " </app-button></article></template>");

export function render($w, $host, props, $ioc) {
  let { title, variant } = props ?? {}; variant ??= ('default');
  { const $id = $host.get('data-fud-id'); $w.state($id && +$id, [title, variant]); }
  const expanded = () => (false); // inert signal (SSR; hydration is client-side)
  $w.start($host);
  $w.shadow($host);
  const $t0 = startTag("article");
  $t0.set('class', "card");
  $t0.toggleClass("highlight", !!((variant === 'highlight')));
  $w.start($t0);
  $w.s($S[0]);
  $w.text(String((title) ?? ''));
  $w.s($S[1]);
  if (expanded()) {
    $w.s($S[2]);
  }
  $w.s($S[3]);
  const $h1 = startTag("app-button");
  $h1.set('data-fud-id', String($w.claim()));
  $h1.set('data-fud-adopt', "app-button");
  renderAppButton($w, $h1, { "variant": "ghost" }, $ioc);
  $w.s($S[4]);
  if (expanded()) {
    $w.s($S[5]);
  } else {
    $w.s($S[6]);
  }
  $w.s($S[7]);
}