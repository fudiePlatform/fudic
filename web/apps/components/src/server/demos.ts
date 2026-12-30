/** What the demos send, answered. Nothing is kept. */

import { bookDay } from 'fudic:components/demo-date/demo-date';
import { addExtras, choosePlan } from 'fudic:components/demo-cards/demo-cards';
import { saveBrand } from 'fudic:components/demo-color/demo-color';
import { placeOrder } from 'fudic:components/demo-checkbox/demo-checkbox';
import { bookTable, orderBasket } from 'fudic:components/demo-number/demo-number';
import { chooseShipping } from 'fudic:components/demo-radio/demo-radio';
import { sendReview } from 'fudic:components/demo-rating/demo-rating';
import { saveAddress } from 'fudic:components/demo-select/demo-select';
import { filterRooms } from 'fudic:components/demo-slider/demo-slider';
import { saveSettings } from 'fudic:components/demo-switch/demo-switch';
import { bookVisit, BookVisitFails } from 'fudic:components/demo-summary/demo-summary';
import { neededByTeam } from 'fudic:components/demo-switch/needed-by-team';
import { sendMessage, SendMessageFails } from 'fudic:components/demo-textarea/demo-textarea';
import { subscribe, SubscribeFails } from 'fudic:components/demo-text-field/demo-text-field';

subscribe.handle((ctx) => {
  const { email } = ctx.form.$value();
  if (email.startsWith('taken@')) throw SubscribeFails.taken();
  return email;
});

bookVisit.handle((ctx) => {
  if (/^(sat|s[aá]b)/iu.test(ctx.form.$value().day)) throw BookVisitFails.full();
});

sendMessage.handle((ctx) => {
  if (/closed|cerrad/iu.test(ctx.form.$value().message)) throw SendMessageFails.closed();
});

/** This team asks for its alerts. */
neededByTeam.check((on) => on);

saveSettings.handle(() => {});

placeOrder.handle(() => {});

chooseShipping.handle(() => {});

choosePlan.handle(() => {});

sendReview.handle(() => {});

/** What comes is a `Date`, and a `Date` goes back. */
bookDay.handle((ctx) => {
  const { day, hour } = ctx.form.$value();
  return { day, hour };
});

saveAddress.handle((ctx) => ctx.form.$value());

bookTable.handle((ctx) => {
  const { guests, deposit } = ctx.form.$value();
  return deposit === null ? { guests } : { guests, deposit };
});

filterRooms.handle((ctx) => {
  const { distance, price } = ctx.form.$value();
  const [from = 0, to = 0] = price;
  return { distance: distance ?? 0, from, to };
});

/** The prices are the ones of the server. */
orderBasket.handle((ctx) => {
  const value = ctx.form.$value();
  const [bread, cheese] = [value.bread ?? 0, value.cheese ?? 0];
  return { things: bread + cheese, total: bread * 3 + cheese * 7 };
});

addExtras.handle((ctx) => ctx.form.$value());

saveBrand.handle((ctx) => ctx.form.$value());
