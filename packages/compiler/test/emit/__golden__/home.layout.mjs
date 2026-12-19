import { statics, startTag, escapeText, escapeAttr } from '@fudic/ssr';

const $S = statics(" ", "</body></html>");
export async function layout($w, data, io, route, $ioc, $props) {
  let head = '';
  head += "<meta charset=\"utf-8\">";
  head += "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">";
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
  await route.body($w);
  $w.s($S[0]);
  await route.close($w);
  $w.s($S[1]);
}