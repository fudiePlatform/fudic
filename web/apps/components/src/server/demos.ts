/** What the demos send, answered. Nothing is kept. */

import { saveSetting, SaveSettingFails, saveSettings } from 'fudic:components/demo-switch/demo-switch';
import { subscribe, SubscribeFails } from 'fudic:components/demo-text-field/demo-text-field';

subscribe.handle((ctx) => {
  const { email } = ctx.form.$value();
  if (email.startsWith('taken@')) throw SubscribeFails.taken();
  return email;
});

saveSettings.handle(() => {});

saveSetting.handle((ctx) => {
  if (ctx.args.name === 'alerts' && !ctx.args.on) throw SaveSettingFails.needed();
});
