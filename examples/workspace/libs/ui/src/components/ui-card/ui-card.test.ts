import { expect, test } from 'vitest';
import { mount } from '@fudic/testing';
import cases from './ui-card.fixture';
import * as UiCard from './ui-card.fud';

test('renders', async () => {
  const t = await mount(UiCard, { props: cases.base });
  expect(t.host).toBeInTheDocument();
});
