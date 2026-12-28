import { inject, Service, token } from '@fudic/di';

// The name the server publishes for each request: the browser builds its Session from it.
export const USER = token<string>('user');

// One for the whole app: inject(Session) gives every component the same instance.
export class Session {
  readonly name = inject(USER, { optional: true }) ?? 'guest';
}
Service(Session);
