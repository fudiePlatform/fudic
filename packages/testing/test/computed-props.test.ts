/** A `computed` follows the props it reads, as the view does, however the component came to be. */
import { describe, expect, it } from 'vitest';
import { mount } from '@fudic/testing';
import * as XShare from './fixtures/x-share.fud';

/** What its page may give it, and take away. */
interface Share {
  readonly value?: number | undefined;
  readonly max?: number;
  readonly unit: { readonly name: string };
  readonly note?: string;
}

describe.each(['ssr', 'client'] as const)('a computed over props (%s)', (via) => {
  /** Alive: what the server painted wakes up with a first gesture. */
  const open = async () => {
    const t = await mount<Share>(XShare, { via, props: { value: 25, unit: { name: 'km' } } });
    await t.click(t.query('.share')!);
    return t;
  };

  it('is derived again when a prop it reads comes', async () => {
    const t = await open();
    expect(t.query('.named')).toHaveTextContent('25 km');
    await t.props({ value: 50 });
    expect(t.query('.named')).toHaveTextContent('50 km');
    await t.props({ unit: { name: 'miles' } });
    expect(t.query('.named')).toHaveTextContent('50 miles');
  });

  it('follows one it reads through a function, and the computed over it too', async () => {
    const t = await open();
    expect(t.query('.share')).toHaveTextContent('0.25');
    expect(t.query('b')).toBeNull();
    await t.props({ max: 25 });
    expect(t.query('.share')).toHaveTextContent('1');
    expect(t.query('b')).toHaveTextContent('Over');
    await t.props({ value: undefined });
    expect(t.query('.share')).toHaveTextContent('0');
    expect(t.query('b')).toBeNull();
  });

  it('follows the ones a rest gathers', async () => {
    const t = await open();
    expect(t.query('.said')).toHaveTextContent('nothing');
    await t.props({ note: 'slow' });
    expect(t.query('.said')).toHaveTextContent('slow');
  });

  it('goes on following its signals', async () => {
    const t = await open();
    await t.props({ value: 40 });
    await t.click(t.getByRole('button'));
    expect(t.query('.share')).toHaveTextContent('0.8');
  });
});
