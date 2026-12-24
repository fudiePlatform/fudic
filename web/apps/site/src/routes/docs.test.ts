import { expect, test } from 'vitest';
import { visit } from '@fudic/testing';

test.each([
  ['/docs', '/docs/getting-started'],
  ['/es/docs', '/es/docs/getting-started'],
])('%s goes to the first page of the documentation, in its language', async (asked, start) => {
  await expect(visit(asked)).rejects.toThrow(`redirected with 302 to ${start} `);
});
