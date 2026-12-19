import { statics, startTag } from '@fudic/ssr';

export const tag = "app-badge";
export const css = `:host{display:inline-block;}.badge{font-size:0.75rem;padding:0.15rem 0.5rem;border:1px solid #ccc;border-radius:999px;background:#f3f3f3;color:#444;}.badge.success{background:#e6f4ea;border-color:#34a853;color:#1e7e34;}.badge.warning{background:#fef7e0;border-color:#f9ab00;color:#b06000;}`;
const $S = statics(" <slot></slot> </span></template>");

export function render($w, $host, props, $ioc) {
  let { tone } = props ?? {}; tone ??= ('neutral');
  { const $id = $host.get('data-fud-id'); $w.state($id && +$id, [tone]); }
  $w.start($host);
  $w.shadow($host);
  const $t0 = startTag("span");
  $t0.set('class', "badge");
  $t0.toggleClass("success", !!((tone === 'success')));
  $t0.toggleClass("warning", !!((tone === 'warning')));
  $w.start($t0);
  $w.s($S[0]);
}