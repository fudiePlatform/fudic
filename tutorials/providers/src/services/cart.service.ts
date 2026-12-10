import { signal } from '@fudic/core';

// A component provides it with provide(): that component and the ones under it share one.
export class Cart {
  readonly items = signal<string[]>([]);

  add(name: string): void {
    this.items.set([...this.items(), name]);
  }
}
