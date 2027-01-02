/** What the demo of the files asks, answered. */

import { sendPhotos } from 'fudic:components/demo-file/demo-file';

/** A slow answer, on purpose: on your own computer the photos arrive at once. */
const A_WHILE = 1000;

sendPhotos.handle(async (ctx) => {
  const { photos } = ctx.form.$value();
  await new Promise((resolve) => setTimeout(resolve, A_WHILE));
  return { count: photos.length };
});
