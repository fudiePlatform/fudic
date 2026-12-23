import { layout } from './_layout.mjs';
import { statics, startTag, escapeText, escapeAttr, jsonScript } from '@fudic/ssr';

const COMPONENTS = [];
const $S = statics("<h1>Hola</h1>");

export async function page($w, data, io, $ioc, $props) {
  const $nonce = io.nonce ? ' nonce="' + io.nonce + '"' : '';
  await layout($w, data, io, {
    head() {
      let head = '';
      head += '<title>' + ("Inicio") + '</title>';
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