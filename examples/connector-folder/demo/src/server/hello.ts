/** What `routes/hello/[name].fudapi` declares, implemented. */

import { load } from 'fudic:routes/hello/[name]';

load.handle((ctx) => ({ name: ctx.params.name }));
