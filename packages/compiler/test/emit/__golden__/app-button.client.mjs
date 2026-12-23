import { FudicElement, owned as $owned } from '@fudic/core';
import { emit } from '@fudic/dom';
import { template as $template } from '@fudic/dom';
const $T0 = $template`<button class="btn"><slot></slot></button>`;

customElements.define("app-button", class extends FudicElement {
  static c($props) {
    const [$ctl, $owns] = $owned(() => {
      let $n0;
      const $d = []; // teardowns
      const $w = []; // last applied, per value write
      let [$dom, $shadow, variant, disabled] = $props; variant ??= ('primary'); disabled ??= (false);
      let $host = $dom.host($shadow);
      function onClick() {
    emit.call($host, 'press');
  }

      const $s = () => {
        $n0 && $d.push($dom.event($n0, "click", onClick));
      };
      const $a = () => {
        let $v;
        $v = (disabled);
        if ($v !== $w[0] || !(0 in $w)) { $w[0] = $v; if ($v === true) $dom.setAttr($n0, "disabled", ''); else if ($v !== false && $v != null) $dom.setAttr($n0, "disabled", String($v)); else $dom.removeAttr($n0, "disabled"); }
        $v = !!((variant === 'primary'));
        if ($v !== $w[1] || !(1 in $w)) { $w[1] = $v; $dom.toggleClass($n0, "primary", $v); }
        $v = !!((variant === 'ghost'));
        if ($v !== $w[2] || !(2 in $w)) { $w[2] = $v; $dom.toggleClass($n0, "ghost", $v); }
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
          $w[0] = (disabled);
          $w[1] = !!((variant === 'primary'));
          $w[2] = !!((variant === 'ghost'));
          $s();
        },
        u: ($p) => { if (2 in $p) variant = $p[2] ?? ('primary'); if (3 in $p) disabled = $p[3] ?? (false); $a(); },
        r: () => { $n0 = $shadow = $host = null; $d.forEach((d) => d()); $owns.forEach((d) => d()); },
      };
    });
    return $ctl;
  }
});