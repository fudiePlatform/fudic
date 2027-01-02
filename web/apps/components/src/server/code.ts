/** What the demo of the one-time code asks, answered. */

import { checkCode, redeem } from 'fudic:components/demo-code/demo-code';
import { knownVoucher } from 'fudic:components/demo-code/known-voucher';

/** The one code of the example. A real one is made for each user, and runs out. */
const CODE = '471100';

const VOUCHER = 'K7QX2';

checkCode.handle((ctx) => ctx.args.code === CODE);

// An empty one is for `required` to say.
knownVoucher.check((voucher) => voucher === '' || voucher === VOUCHER);

// The form has passed its rules by now: there is nothing left to do.
redeem.handle(() => {});
