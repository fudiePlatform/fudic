import { expect, test } from 'vitest';
import { renderSnippet } from '@fudic/testing';

// A snippet renders in the app's first language, English: its links take `/en/` after the base.
test('links a written tutorial, with its level, and marks the current one', async () => {
  const t = await renderSnippet('./tutorials.fud', 'tutorial("first-app", "Your first app", "beginner", "first-app")');
  const link = t.query('a[href="/tutorials/en/first-app"]');
  expect(link).toHaveAttribute('aria-current', 'page');
  expect(link).toHaveTextContent('Beginner');
});

test('lists a tutorial still to write without a link', async () => {
  const t = await renderSnippet('./tutorials.fud', 'tutorial("editor", "The editor on your side", "advanced", "first-app", false)');
  expect(t.query('a')).not.toBeInTheDocument();
  expect(t.query('.soon')).toHaveTextContent('The editor on your side');
  expect(t.query('.soon .level')).toHaveTextContent('Advanced');
});

test('the first steps menu leads back to the categories and lists its three tutorials', async () => {
  const t = await renderSnippet('./tutorials.fud', 'firstStepsNav("first-app")');
  expect(t.query('a[href="/tutorials/en/"]')).toBeInTheDocument();
  expect(t.query('.tutorial-list')?.querySelectorAll(':scope > li')).toHaveLength(3);
});
