import { FudicElement, painted as $painted, live as $live, owned as $owned, hooks as $hooks } from '@fudic/core';
import { template as $template } from '@fudic/dom';
const $T0 = $template`<app-lifecycle-row></app-lifecycle-row>`;
const $T1 = $template`<div class="box"></div>`;

customElements.define("app-lifecycle", class extends FudicElement {
  static c($props) {
    const [$ctl, $owns] = $owned(() => {
      let $n0, $n2;
      const $d = []; // teardowns
      const $w = []; // last applied, per value write
      let [$dom, $shadow, variant, rows] = $props; variant ??= ('default'); rows ??= ([]);
      const $hk = $hooks();
      const $hh = $dom.host($shadow);
      let $host = $dom.host($shadow);
      let box: HTMLElement | null = null;
      const log: string[] = [];
      $hk.add("beforeHydrate", () => {
    log.push('beforeHydrate');
  });
      $hk.add("afterHydrate", (host) => {
    log.push('afterHydrate');
    host.dataset.box = String(box !== null);
  });
      $hk.add("beforeCreate", () => {
    log.push('beforeCreate');
  });
      $hk.add("afterCreate", () => {
    log.push('afterCreate');
    return () => log.push('afterCreate cleanup');
  });
      $hk.add("onConnect", (host) => {
    const ro = new ResizeObserver(() => {});
    ro.observe(host);
    return () => ro.disconnect();
  });
      $hk.add("onDisconnect", () => {
    log.push('onDisconnect');
  });
      $hk.add("onDispose", () => {
    log.push('onDispose');
  });

      let $k0 = [];
      const $b0 = ($parent, $anchor, row) => {
        let $n1;
        const $r = [];
        const $d = []; // teardowns
        const $go = ($c, $new) => {
          $n1 = $c; $c = $dom.nextElementSibling($c);
          $r.push($n1);
          if ($new) {
            $live($n1, [(row.label)], $shadow);
          }
          return $c;
        };
        const $te = ($e) => {
          $e = $n1;
          return $e;
        };
        return {
          key: row.id,
          c: () => {
            const $f = $T0();
            $go($dom.firstElementChild($f), true);
          },
          h: $go,
          t: $te,
          m: ($ref = $anchor) => {
            $anchor = $ref;
            $dom.mount($parent, $r, $anchor, [$n1]);
          },
          s: () => {},
          u: (...$p) => { const $moved = [row].some(($x, $i) => $x !== $p[$i]); [row] = $p; if ($moved) $n1.u([, , (row.label)]); },
          move: ($ref) => $dom.move($parent, $r, $ref, [$n1]),
          r: () => $dom.drop($r, $d, []),
        };
      };
      const $u0 = () => {
        const $prev = new Map();
        const $gone = [];
        for (const $i of $k0) { if ($prev.has($i.key)) $gone.push($i); else $prev.set($i.key, $i); }
        const $next = [];
        for (const row of rows) {
          const $ky = row.id;
          const $hit = $prev.get($ky);
          if ($hit !== undefined) { $prev.delete($ky); $hit.u(row); $next.push($hit); }
          else { const $i = $b0($n0, null, row); $i.c(); $i.m(); $i.s(); $next.push($i); }
        }
        for (const $i of $prev.values()) $gone.push($i);
        for (const $i of $gone) $i.r();
        for (let $j = $next.length - 1, $ref = null; $j >= 0; $j -= 1) $ref = $next[$j].move($ref);
        $k0 = $next;
      };
      const $s = () => {
        box = $n0;
        $d.push(() => { box = null; });
      };
      const $a = ($h) => {
        let $v;
        $v = (variant);
        if ($v !== $w[0] || !(0 in $w)) { $w[0] = $v; if (!$h) { if ($v === true) $dom.setAttr($host, "variant", ''); else if ($v !== false && $v != null) $dom.setAttr($host, "variant", String($v)); else $dom.removeAttr($host, "variant"); } }
      };
      const $ad = ($c0, $new) => {
        if ($new) {
          $dom.setAttr($host, "role", "group");
        }
        $n0 = $c0;
        {
          let $c1 = $dom.firstElementChild($n0);
          for (const row of rows) {
            const $i = $b0($n0, null, row);
            if ($new) {
              $i.c();
            } else {
              $c1 = $i.h($c1);
            }
            $i.s();
            $k0.push($i);
          }
          if ($new) {
            for (const $i of $k0) $i.m(null);
          } else {
            $n2 = null;
            for (let $j = $k0.length - 1; $j >= 0; $j -= 1) $n2 = $k0[$j].t($n2);
          }
        }
      };

      return {
        c: () => {
          $hk.run("beforeCreate", $hh);
          $dom.append($shadow, $T1());
          $ad($dom.firstElementChild($shadow), true);
          $a();
          $s();
          $hk.run("afterCreate", $hh);
        },
        h: () => {
          $hk.run("beforeHydrate", $hh);
          $painted(() => {
            $ad($dom.firstElementChild($shadow));
          });
          $a(true);
          $s();
          $hk.run("afterHydrate", $hh);
        },
        u: ($p) => { if (2 in $p) variant = $p[2] ?? ('default'); if (3 in $p) rows = $p[3] ?? ([]); $a(); $u0(); },
        r: () => { $hk.dispose($hh); $k0.forEach(($i) => $i.r()); $n0 = $n2 = $shadow = $host = null; $d.forEach((d) => d()); $owns.forEach((d) => d()); },
        on: () => $hk.on($hh),
        off: () => $hk.off($hh),
      };
    });
    return $ctl;
  }
});