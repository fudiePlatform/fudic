import { FudicElement, subscribe as $sub, written as $written, painted as $painted, live as $live, owned as $owned } from '@fudic/core';
import { signal } from '@fudic/core';
import { template as $template } from '@fudic/dom';
const $T0 = $template` <div class="body"><slot></slot></div> <!---->`;
const $T1 = $template` Cerrar <!---->`;
const $T2 = $template` Abrir <!---->`;
const $T3 = $template`<article class="card"><header><h2></h2></header> <!----> <app-button data-fud-adopt="app-button"> <!----> </app-button></article>`;

customElements.define("app-card", class extends FudicElement {
  static c($props) {
    const [$ctl, $owns] = $owned(() => {
      let $n0, $n1, $n2, $n3, $n4, $n5, $n11, $n16, $n17;
      const $d = []; // teardowns
      const $w = []; // last applied, per value write
      let [$dom, $shadow, title, variant] = $props; variant ??= ('default');
      const expanded = signal(false);
      function toggle() {
    expanded.set(!expanded());
  }

      let $k0 = [];
      let $x0 = -1;
      const $b0 = ($parent, $anchor) => {
        let $n6, $n7, $n8, $n9;
        const $r = [];
        const $d = []; // teardowns
        let $in = $parent;
        const $go = ($c) => {
          $n7 = $c; $c = $dom.nextElementSibling($c);
          $r.push($n7);
          return $c;
        };
        const $te = ($e) => {
          $n9 = $e === null ? $dom.lastChild($in) : $dom.previousSibling($e);
          $r.push($n9);
          $n8 = $dom.previousSibling($n9);
          $r.push($n8);
          $n6 = $dom.previousSibling($n7);
          $r.push($n6);
          $e = $n6;
          return $e;
        };
        return {
          key: undefined,
          c: () => {
            const $f = $T0();
            $in = $f;
            $go($dom.firstElementChild($f));
            $te(null);
          },
          h: $go,
          t: $te,
          m: ($ref = $anchor) => {
            $anchor = $ref;
            $dom.mount($parent, $r, $anchor, [$n6, $n7, $n8, $n9]);
          },
          s: () => {},
          u: () => {  },
          move: ($ref) => $dom.move($parent, $r, $ref, [$n6, $n7, $n8, $n9]),
          r: () => $dom.drop($r, $d, []),
        };
      };
      const $q0 = () => (expanded() ? 0 : -1);
      const $f0 = ($x, $an) => $x === 0 ? $b0($n0, $an) : null;
      const $g0 = ($x, $i) => $i.u();
      const $u0 = () => {
        const $q = $q0();
        if ($q === $x0) { for (const $i of $k0) $g0($q, $i); return; }
        for (const $i of $k0) $i.r();
        $k0 = [];
        $x0 = $q;
        const $i = $f0($q, $n2);
        if ($i !== null) { $i.c(); $i.m(); $i.s(); $k0.push($i); }
      };
      let $k1 = [];
      let $x1 = -1;
      const $b1 = ($parent, $anchor) => {
        let $n12, $n13;
        const $r = [];
        const $d = []; // teardowns
        let $in = $parent;
        const $go = ($c) => {
          return $c;
        };
        const $te = ($e) => {
          $n13 = $e === null ? $dom.lastChild($in) : $dom.previousSibling($e);
          $r.push($n13);
          $n12 = $dom.previousSibling($n13);
          $r.push($n12);
          $e = $n12;
          return $e;
        };
        return {
          key: undefined,
          c: () => {
            const $f = $T1();
            $in = $f;
            $go($dom.firstElementChild($f));
            $te(null);
          },
          h: $go,
          t: $te,
          m: ($ref = $anchor) => {
            $anchor = $ref;
            $dom.mount($parent, $r, $anchor, [$n12, $n13]);
          },
          s: () => {},
          u: () => {  },
          move: ($ref) => $dom.move($parent, $r, $ref, [$n12, $n13]),
          r: () => $dom.drop($r, $d, []),
        };
      };
      const $b2 = ($parent, $anchor) => {
        let $n14, $n15;
        const $r = [];
        const $d = []; // teardowns
        let $in = $parent;
        const $go = ($c) => {
          return $c;
        };
        const $te = ($e) => {
          $n15 = $e === null ? $dom.lastChild($in) : $dom.previousSibling($e);
          $r.push($n15);
          $n14 = $dom.previousSibling($n15);
          $r.push($n14);
          $e = $n14;
          return $e;
        };
        return {
          key: undefined,
          c: () => {
            const $f = $T2();
            $in = $f;
            $go($dom.firstElementChild($f));
            $te(null);
          },
          h: $go,
          t: $te,
          m: ($ref = $anchor) => {
            $anchor = $ref;
            $dom.mount($parent, $r, $anchor, [$n14, $n15]);
          },
          s: () => {},
          u: () => {  },
          move: ($ref) => $dom.move($parent, $r, $ref, [$n14, $n15]),
          r: () => $dom.drop($r, $d, []),
        };
      };
      const $q1 = () => (expanded() ? 0 : 1);
      const $f1 = ($x, $an) => $x === 0 ? $b1($n3, $an) : $x === 1 ? $b2($n3, $an) : null;
      const $g1 = ($x, $i) => $i.u();
      const $u1 = () => {
        const $q = $q1();
        if ($q === $x1) { for (const $i of $k1) $g1($q, $i); return; }
        for (const $i of $k1) $i.r();
        $k1 = [];
        $x1 = $q;
        const $i = $f1($q, $n11);
        if ($i !== null) { $i.c(); $i.m(); $i.s(); $k1.push($i); }
      };
      const $s = () => {
        $n3 && $d.push($dom.event($n3, "press", ($event) => toggle($event.detail)));
        $d.push($sub(expanded, $u));
        if ($written(expanded)) { for (const $i of [0, 1]) delete $w[$i]; $u(); }
      };
      const $a = ($h) => {
        let $v;
        $v = !!((variant === 'highlight'));
        if ($v !== $w[0] || !(0 in $w)) { $w[0] = $v; if (!$h) { $dom.toggleClass($n0, "highlight", $v); } }
        $v = String((title) ?? '');
        if ($v !== $w[1] || !(1 in $w)) { $w[1] = $v; if (!$h) { $dom.setText($n5, $v); } }
      };
      const $u = () => { $a(); $u0(); $u1(); };
      const $ad = ($c0, $new) => {
        $n0 = $c0;
        {
          let $c1 = $dom.firstElementChild($n0);
          $n1 = $c1; $c1 = $dom.nextElementSibling($c1);
          {
            let $c2 = $dom.firstElementChild($n1);
            $n4 = $c2;
            $n5 = $dom.lastChild($n4);
            $n5 = $dom.textAt($n4, $n5, null);
          }
          {
            const $q = $q0();
            const $i = $f0($q, null);
            if ($i !== null) {
              if ($new) {
                $i.c();
              } else {
                $c1 = $i.h($c1);
              }
              $i.s();
              $k0.push($i);
            }
            $x0 = $q;
          }
          $n3 = $c1;
          if ($new) {
            $live($n3, ["ghost"], $shadow);
          }
          {
            const $q = $q1();
            const $i = $f1($q, null);
            if ($i !== null) {
              if ($new) {
                $i.c();
              } else {
                $i.h(null);
              }
              $i.s();
              $k1.push($i);
            }
            $x1 = $q;
          }
          $n11 = $dom.lastChild($n3);
          if ($new) {
            for (const $i of $k1) $i.m($n11);
          } else {
            $n16 = $n11;
            for (let $j = $k1.length - 1; $j >= 0; $j -= 1) $n16 = $k1[$j].t($n16);
          }
          $n2 = $dom.previousSibling($n3);
          if ($new) {
            for (const $i of $k0) $i.m($n2);
          } else {
            $n17 = $n2;
            for (let $j = $k0.length - 1; $j >= 0; $j -= 1) $n17 = $k0[$j].t($n17);
          }
        }
      };

      return {
        c: () => {
          $dom.append($shadow, $T3());
          $ad($dom.firstElementChild($shadow), true);
          $a();
          $s();
        },
        h: () => {
          $painted(() => {
            $ad($dom.firstElementChild($shadow));
          });
          $a(true);
          $s();
        },
        u: ($p) => { if (2 in $p) title = $p[2]; if (3 in $p) variant = $p[3] ?? ('default'); $u(); },
        r: () => { $k0.forEach(($i) => $i.r()); $k1.forEach(($i) => $i.r()); $n0 = $n1 = $n2 = $n3 = $n4 = $n5 = $n11 = $n16 = $n17 = $shadow = null; $d.forEach((d) => d()); $owns.forEach((d) => d()); },
      };
    });
    return $ctl;
  }
});