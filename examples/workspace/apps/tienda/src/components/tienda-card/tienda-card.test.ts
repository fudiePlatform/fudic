import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import cases from './tienda-card.fixture';
import * as TiendaCard from './tienda-card.fud';

test('renders', async () => {
  const t = await mount(TiendaCard, { props: cases.base });
  expect(t.host).toBeInTheDocument();
});
