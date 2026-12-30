/** What the demo of the one-time code asks, answered. */

import { verify } from 'fudic:components/demo-code/demo-code';
import { rightCode } from 'fudic:components/demo-code/right-code';

/** The one code of the example. A real one is made for each user, and runs out. */
const CODE = '471100';

// An empty one is for `required` to say.
rightCode.check((code) => code === '' || code === CODE);

// The form has passed its rules by now: there is nothing left to do.
verify.handle(() => {});
