import { token } from '@fudic/di';

// Registered by nobody: the component that renders the products provides it (finding 86).
export class Cart {
  items = 0;
}

// The same for a token, whose name is not the one it is imported by.
export const SHELF = token<string>('shelf');
