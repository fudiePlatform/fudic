/** What `routes/raw.fudapi` declares, implemented. */

import { load } from 'fudic:routes/raw';

// Plain text: the field is `html` in the contract, so the page gets it marked.
load.handle(() => ({ servidor: '<b>esto viene del servidor</b>' }));
