/** What the search demo and the page of results ask, answered. */

import { findProducts, sendSearch } from 'fudic:components/demo-search/demo-search';
import { load } from 'fudic:routes/search/results';
import { matching } from '../data/products';

findProducts.handle((ctx) => matching(ctx.args.q));

sendSearch.handle((ctx) => matching(ctx.form.$value().text));

load.handle((ctx) => {
  const query = (ctx.url.searchParams.get('q') ?? '').trim();
  return { query, products: matching(query) };
});
