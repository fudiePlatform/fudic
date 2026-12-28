import { expect, test, vi } from 'vitest';
import { visit } from '@fudic/testing';
import { allBooks, bestseller } from '../server/books';

vi.mock('../server/books', async (importOriginal) => {
  const real = await importOriginal<typeof import('../server/books')>();
  return { allBooks: vi.fn(real.allBooks), bestseller: vi.fn(async () => 'Dune') };
});

test('answers /books', async () => {
  const page = await visit('/books');
  expect(page.status).toBe(200);
});

test('lists every book that load returns', async () => {
  const page = await visit('/books');
  expect(page.getAllByRole('listitem')).toHaveLength(3);
  expect(page.getByText('Dune')).toBeInTheDocument();
});

test('says so when there are no books', async () => {
  vi.mocked(allBooks).mockResolvedValueOnce([]);
  const page = await visit('/books');
  expect(page.getByText('No books yet.')).toBeInTheDocument();
});

test('shows the error page when the books cannot be read', async () => {
  vi.mocked(allBooks).mockRejectedValueOnce(new Error('the database is down'));
  const page = await visit('/books');
  expect(page.status).toBe(500);
});

test('paints the data it is given, without running load', async () => {
  vi.mocked(allBooks).mockClear();
  const page = await visit('/books', {
    data: { books: [{ id: 9, title: 'Ulysses' }], bestseller: 'Emma' },
  });
  expect(page.getByText('Ulysses')).toBeInTheDocument();
  expect(page.getByText('Best seller of the week: Emma')).toBeInTheDocument();
  expect(allBooks).not.toHaveBeenCalled();
});

test('paints the best seller when it arrives', async () => {
  const page = await visit('/books');
  expect(page.getByText('Best seller of the week: Dune')).toBeInTheDocument();
});

test('says so when the best seller cannot be read', async () => {
  vi.mocked(bestseller).mockRejectedValueOnce(new Error('the service is down'));
  const page = await visit('/books');
  expect(page.status).toBe(200);
  expect(page.getByRole('alert')).toHaveTextContent('The best seller could not be loaded.');
});
