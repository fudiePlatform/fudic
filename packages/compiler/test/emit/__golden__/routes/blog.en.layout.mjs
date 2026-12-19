import { statics, startTag, escapeText, escapeAttr } from '@fudic/ssr';
import { render as renderAppBadge } from './app-badge.mjs';

const $S = statics(" <header class=\"site\">", "fudic</app-badge></header> <main>", "</main> <footer>fudic 2026</footer> ", " ", "</body></html>");
export async function layout($w, data, io, route, $ioc, $props) {
  let head = '';
  head += "<meta charset=\"utf-8\">";
  head += "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">";
  head += route.head();
  let $open;
  {
    const $el = startTag("html");
    $el.set("lang", "es");
    $open = $el.html().slice(0, -1);
  }
  $open += '>';
  $w.raw('<!DOCTYPE html>' + $open + '<head>' + head + '</head>');
  $w.flush();
  const $body = startTag('body');
  await route.open($w, $body);
  $w.s($S[0]);
  const $h0 = startTag("app-badge");
  $h0.set('data-fud-adopt', "app-badge");
  renderAppBadge($w, $h0, { "tone": "info" }, $ioc);
  $w.s($S[1]);
  await route.body($w);
  $w.s($S[2]);
  await route.section("scripts", $w);
  $w.s($S[3]);
  await route.close($w);
  $w.s($S[4]);
}