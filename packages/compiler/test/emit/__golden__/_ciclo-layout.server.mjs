import { statics, startTag, escapeText, escapeAttr } from '@fudic/ssr';

const $S = statics(" <header>", "</header> <main>", "</main> ", "</body></html>");
export async function layout($w, data, io, route, $ioc, $props) {
  let { site } = $props ?? {}; site ??= ('fudic');
  let head = '';
  head += route.head();
  let $open;
  {
    const $el = startTag("html");
    $open = $el.html().slice(0, -1);
  }
  $open += '>';
  $w.raw('<!DOCTYPE html>' + $open + '<head>' + head + '</head>');
  $w.flush();
  const $body = startTag('body');
  await route.open($w, $body);
  $w.s($S[0]);
  $w.text(String((site) ?? ''));
  $w.s($S[1]);
  await route.body($w);
  $w.s($S[2]);
  await route.close($w);
  $w.s($S[3]);
}