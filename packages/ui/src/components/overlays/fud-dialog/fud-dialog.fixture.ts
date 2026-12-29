import type { Fixtures } from '@fudic/terms';
import type { $Props } from './fud-dialog.fud';

const title = 'Delete the project?';
const trigger = '<button slot="trigger">Open</button>';
const actions = '<button slot="actions" data-value="cancel">Cancel</button><button slot="actions" data-value="delete">Delete</button>';
const $content = `${trigger}<p>This cannot be undone.</p>${actions}`;

export default {
  base: { title, $content },
  alert: { title, alert: true, $content },
  'long-title': { title: 'Delete the project, its files, its history and everything that was ever published from it?', $content },
  'long-text': { title, $content: `${trigger}${'<p>Its files and its history are deleted too.</p>'.repeat(60)}${actions}` },
  autofocus: { title, $content: `${trigger}<label>Name <input autofocus></label>${actions}` },
  form: {
    title: 'Share',
    $content: `${trigger}<form id="share" onsubmit="event.preventDefault()"><p>Who can see it.</p><label>Email <input type="email" required></label><label>Note <input></label></form><button slot="actions" data-value="cancel">Cancel</button><button slot="actions" form="share" data-value="accept">Send</button>`,
  },
  cancelled: { title, $content: `${trigger}<button slot="actions" onclick="event.preventDefault()">Save</button>` },
  busy: { title, $content: `${trigger}<button slot="actions" aria-disabled="true">Save</button>` },
  'top-start': { title, placement: 'top-start', $content },
  top: { title, placement: 'top', $content },
  'top-end': { title, placement: 'top-end', $content },
  start: { title, placement: 'start', $content },
  end: { title, placement: 'end', $content },
  'bottom-start': { title, placement: 'bottom-start', $content },
  bottom: { title, placement: 'bottom', $content },
  'bottom-end': { title, placement: 'bottom-end', $content },
  'edge-top': { title, placement: 'top', edge: true, $content },
  'edge-start': { title, placement: 'start', edge: true, $content },
  'edge-end': { title, placement: 'end', edge: true, $content },
  'edge-bottom': { title, placement: 'bottom', edge: true, $content },
  'edge-center': { title, edge: true, $content },
} satisfies Fixtures<$Props>;
