/** What the demo of the progress bar asks, answered. */

import { prepareMonth } from 'fudic:components/demo-progress/demo-progress';

/** A slow month, on purpose: with nothing to add up, nobody would see the bar go on. */
const A_WHILE = 600;

prepareMonth.handle(async () => {
  await new Promise((resolve) => setTimeout(resolve, A_WHILE));
});
