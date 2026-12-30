/**
 * The "people table" of `/usuarios`: in memory, so every restart starts over.
 *
 * A module and not a service on purpose: the rule `email-taken` reads it too, and a rule is a
 * plain function, not something that runs where a container is.
 */

export interface Person {
  readonly id: number;
  readonly name: string;
  readonly email: string;
  readonly age: number;
  readonly active: boolean;
  readonly notes: string;
  readonly avatar: boolean;
}

const people: Person[] = [
  { id: 1, name: 'Ana', email: 'ana@fudic.dev', age: 34, active: true, notes: '', avatar: false },
  { id: 2, name: 'Luis', email: 'luis@fudic.dev', age: 41, active: false, notes: '', avatar: false },
  { id: 3, name: 'Marta', email: 'marta@fudic.dev', age: 29, active: true, notes: '', avatar: false },
];

let next = people.length + 1;

export function allPeople(): readonly Person[] {
  return people;
}

export function addPerson(person: Omit<Person, 'id'>): Person {
  const added = { ...person, id: next++ };
  people.push(added);
  return added;
}

export function updatePerson(id: number, changes: Partial<Omit<Person, 'id'>>): Person | undefined {
  const at = people.findIndex((p) => p.id === id);
  if (at === -1) return undefined;
  return (people[at] = { ...people[at]!, ...changes });
}

export function setActive(id: number, active: boolean): boolean {
  const at = people.findIndex((p) => p.id === id);
  if (at === -1) return false;
  people[at] = { ...people[at]!, active };
  return true;
}

export function removePerson(id: number): boolean {
  const at = people.findIndex((p) => p.id === id);
  if (at === -1) return false;
  people.splice(at, 1);
  return true;
}

/** Whether someone already uses `email`. Slow, as a real lookup would be. */
export async function emailTaken(email: string): Promise<boolean> {
  await new Promise((resolve) => setTimeout(resolve, 50));
  return people.some((p) => p.email.toLowerCase() === email.toLowerCase());
}
