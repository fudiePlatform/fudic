import { FudicElement } from '@fudic/core';
import { template as $template } from '@fudic/dom';
const $T0 = $template`<span class="badge"> <slot></slot> </span>`;

customElements.define("app-badge", class extends FudicElement {
  static c($props) {
    let $n0;
    const $d = []; // teardowns
    const $w = []; // last applied, per value write
    let [$dom, $shadow, tone] = $props; tone ??= ('neutral');

    const $s = () => {};
    const $a = () => {
      let $v;
      $v = !!((tone === 'success'));
      if ($v !== $w[0] || !(0 in $w)) { $w[0] = $v; $dom.toggleClass($n0, "success", $v); }
      $v = !!((tone === 'warning'));
      if ($v !== $w[1] || !(1 in $w)) { $w[1] = $v; $dom.toggleClass($n0, "warning", $v); }
    };
    const $ad = ($c0) => {
      $n0 = $c0;
    };

    return {
      c: () => {
        $dom.append($shadow, $T0());
        $ad($dom.firstElementChild($shadow));
        $a();
        $s();
      },
      h: () => {
        $ad($dom.firstElementChild($shadow));
        $w[0] = !!((tone === 'success'));
        $w[1] = !!((tone === 'warning'));
        $s();
      },
      u: ($p) => { if (2 in $p) tone = $p[2] ?? ('neutral'); $a(); },
      r: () => { $n0 = $shadow = null; $d.forEach((d) => d()); },
    };
  }
});