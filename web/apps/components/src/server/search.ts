/** What the search demo and the page of results ask, answered. */

import { findProducts, sendSearch } from 'fudic:components/demo-search/demo-search';
import { load } from 'fudic:routes/search/results';
import { matching } from '../data/products';

/** A slow server, on purpose: with eight products, nobody would see the spinner. */
const A_WHILE = 1000;

findProducts.handle(async (ctx) => {
  await new Promise((resolve) => setTimeout(resolve, A_WHILE));
  return matching(ctx.args.q);
});

sendSearch.handle((ctx) => matching(ctx.form.$value().text));

load.handle((ctx) => {
  const query = (ctx.url.searchParams.get('q') ?? '').trim();
  return { query, products: matching(query) };
});
