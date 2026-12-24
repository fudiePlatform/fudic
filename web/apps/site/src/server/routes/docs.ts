/** `/docs`, typed by hand or linked from elsewhere, goes to where the documentation starts. */

import { redirect } from '@fudic/http';
import { load } from 'fudic:routes/docs';

load.handle((ctx) => {
  // Under the path asked, so `/es/docs` stays in Spanish. Temporary: it may have a page one day.
  throw redirect(`${ctx.url.pathname.replace(/\/$/, '')}/getting-started`, 302);
});
