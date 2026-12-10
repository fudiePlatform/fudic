// A service some ancestor provides with provide(): nothing in this module registers it.
export class Basket {
  readonly items: string[] = [];

  add(name: string): number {
    return this.items.push(name);
  }
}
