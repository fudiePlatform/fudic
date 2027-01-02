import { notFound } from '@fudic/http';

const contacts = [
  { id: 1, name: 'Ada', email: 'ada@example.com', since: 2024 },
  { id: 2, name: 'Linus', email: 'linus@example.com', since: 2025 },
];

export function findContact(id: string) {
  const contact = contacts.find((c) => String(c.id) === id);
  if (contact === undefined) throw notFound(`No contact ${id}`);
  return contact;
}
