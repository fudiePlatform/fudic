/**
 * SDD-93 §4.3: what a page raises at load, computed in the build over the same maps the runtime
 * walks — so the `103`, the head and the table of `main.js` cannot disagree with it.
 */

import { describe, it, expect } from 'vitest';
import { loadRaisedTags } from '../src/client.js';

describe('loadRaisedTags', () => {
  it('nothing eager, nothing raised: the page waits for a gesture or the viewport', () => {
    expect(loadRaisedTags([], { 'app-card': ['app-button'] }, {})).toEqual([]);
    expect(loadRaisedTags([], {}, {}, 'index')).toEqual([]);
  });

  it('a flat eager tag is raised alone', () => {
    expect(loadRaisedTags(['ui-theme'], {}, {})).toEqual(['ui-theme']);
  });

  it('criterion 12: an eager tag raises its subtree through fud-tree', () => {
    const tree = { 'app-clock': ['app-counter'], 'app-counter': ['app-digit'] };
    expect(loadRaisedTags(['app-clock'], tree, {})).toEqual(['app-clock', 'app-counter', 'app-digit']);
  });

  it('climbs to the outermost owner of a marked tag, and raises its whole tree', () => {
    // `x-field` is eager inside `x-form`, inside `x-page`: the runtime raises `x-page` first,
    // and with it every tag it mounts, the sibling `x-help` included.
    const tree = { 'x-page': ['x-form', 'x-help'], 'x-form': ['x-field'] };
    expect(loadRaisedTags(['x-field'], tree, {})).toEqual(['x-field', 'x-form', 'x-help', 'x-page']);
  });

  it('a tag with two owners climbs both, and a cycle does not loop', () => {
    const tree = { 'a-one': ['a-leaf'], 'a-two': ['a-leaf'], 'a-x': ['a-y'], 'a-y': ['a-x'] };
    expect(loadRaisedTags(['a-leaf'], tree, {})).toEqual(['a-leaf', 'a-one', 'a-two']);
    expect(loadRaisedTags(['a-x'], tree, {})).toEqual(['a-x', 'a-y']);
  });

  it('brings up the receivers through fud-bus, and their trees', () => {
    const tree = { 'x-list': ['x-row'] };
    const bus = { 'x-search': ['x-list'] };
    expect(loadRaisedTags(['x-search'], tree, bus)).toEqual(['x-list', 'x-row', 'x-search']);
  });

  it('under a reactive route the route comes up, with what it mounts and the marked tags', () => {
    // The route owns the `<body>`: it is not climbed through, it is the start.
    const tree = { index: ['app-nav'], 'app-card': ['app-badge'] };
    expect(loadRaisedTags(['index', 'app-card'], tree, {}, 'index')).toEqual([
      'app-badge',
      'app-card',
      'app-nav',
      'index',
    ]);
    // The route listed by itself in `fud-eager` is not raised twice.
    expect(loadRaisedTags(['index'], tree, {}, 'index')).toEqual(['app-nav', 'index']);
  });

  it('a route name that is not a reactive route is climbed like any owner', () => {
    expect(loadRaisedTags(['app-nav'], { index: ['app-nav'] }, {})).toEqual(['app-nav', 'index']);
  });
});
