import { layout } from './_ciclo-layout.mjs';
import { statics, startTag, escapeText, escapeAttr, jsonScript } from '@fudic/ssr';

const COMPONENTS = [];
const $S = statics("<button>+</button><output>", "</output>");

export async function page($w, data, io, $ioc, $props) {
  const $nonce = io.nonce ? ' nonce="' + io.nonce + '"' : '';
  const count = () => (0); // inert signal (SSR; hydration is client-side)
  await layout($w, data, io, {
    head() {
      let head = '';
      return head;
    },
    runtime($inline) {
      return io.head($inline, false, false);
    },
    open($w, $body) {
      $w.start($body);
    },
    body($w) {
      $w.s($S[0]);
      $w.text(String((count()) ?? ''));
      $w.s($S[1]);
    },
    section(name, $w) {
    },
    close($w) {
      const $state = $w.hydrationState();
      if ($state.offsets.length > 1) {
        $w.raw(jsonScript('fud-state', [$state.offsets, $state.data]));
      }
    },
  }, $ioc, $props);
}