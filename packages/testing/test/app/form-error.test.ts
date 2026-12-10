/**
 * Hallazgo 144, in a test: a form whose call fails and whose view has no `@fudic:error` takes the
 * page to the error page of the status, as the browser does; the test reads where it went.
 */

import { expect, test } from 'vitest';
import { HttpError } from '@fudic/http';
import { mount, respondProblem } from '../../src/index.js';
import * as XAlias from './src/components/x-alias.fud';
import { save } from 'fudic:components/x-alias';

test('a 503 nobody handles goes to /_fudic/error/503', async () => {
  const t = await mount(XAlias, { fetch: () => respondProblem(save, new HttpError({ status: 503, title: 'Service Unavailable' })) });
  await t.type(t.getByLabelText('Alias'), 'ana');
  await t.submit();
  await expect.poll(() => location.pathname).toBe('/_fudic/error/503');
});
