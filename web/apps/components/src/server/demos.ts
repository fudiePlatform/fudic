/** What the demos send, answered. Nothing is kept. */

import { saveSettings } from 'fudic:components/demo-switch/demo-switch';
import { neededByTeam } from 'fudic:components/demo-switch/needed-by-team';
import { subscribe, SubscribeFails } from 'fudic:components/demo-text-field/demo-text-field';

subscribe.handle((ctx) => {
  const { email } = ctx.form.$value();
  if (email.startsWith('taken@')) throw SubscribeFails.taken();
  return email;
});

/** This team asks for its alerts. */
neededByTeam.check((on) => on);

saveSettings.handle(() => {});
