import { signal } from '@fudic/core';
import { Service } from '@fudic/di';

// One for the whole app: inject(Cart) gives every component the same instance.
export class Cart {
  readonly items = signal<string[]>([]);

  add(name: string): void {
    this.items.set([...this.items(), name]);
  }
}
Service(Cart);
