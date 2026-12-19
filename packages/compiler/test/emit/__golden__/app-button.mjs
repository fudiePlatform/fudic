import { statics, startTag } from '@fudic/ssr';

export const tag = "app-button";
export const css = `:host{display:inline-block;}.btn{font:inherit;padding:0.5rem 1rem;border:1px solid currentColor;border-radius:6px;cursor:pointer;background:transparent;}.btn.primary{background:#1a73e8;color:white;border-color:#1a73e8;}.btn.ghost{color:#1a73e8;}.btn:disabled{opacity:0.5;cursor:not-allowed;}`;
const $S = statics("<slot></slot></button></template>");

export function render($w, $host, props, $ioc) {
  let { variant, disabled } = props ?? {}; variant ??= ('primary'); disabled ??= (false);
  { const $id = $host.get('data-fud-id'); $w.state($id && +$id, [variant, disabled]); }
  $w.start($host);
  $w.shadow($host);
  const $t0 = startTag("button");
  $t0.set('class', "btn");
  { const $v = (disabled); if ($v === true) $t0.set("disabled", ''); else if ($v !== false && $v != null) $t0.set("disabled", String($v)); }
  $t0.toggleClass("primary", !!((variant === 'primary')));
  $t0.toggleClass("ghost", !!((variant === 'ghost')));
  $w.start($t0);
  $w.s($S[0]);
}