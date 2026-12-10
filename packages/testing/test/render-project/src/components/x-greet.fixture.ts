import { Greeting } from '../services/greeting';

// The case x-greet is painted with, and what its ancestor would provide it.
export default {
  base: {},
};

export const services = {
  warm: [{ provide: Greeting, use: () => ({ text: 'Warm welcome' }) }],
};
