/** What the demos send, answered. Nothing is kept. */

import { choosePlan } from 'fudic:components/demo-cards/demo-cards';
import { placeOrder } from 'fudic:components/demo-checkbox/demo-checkbox';
import { chooseShipping } from 'fudic:components/demo-radio/demo-radio';
import { sendReview } from 'fudic:components/demo-rating/demo-rating';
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
