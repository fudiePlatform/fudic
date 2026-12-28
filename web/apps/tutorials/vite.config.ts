import { defineConfig } from 'vite';
import { fudic } from '@fudic/vite';
import { discovery } from '../../discovery/plugin';

// Pages are the .fud files under src/routes/; fudic() needs nothing else to serve and build them.
export default defineConfig({
  base: '/tutorials/',
  server: { port: 5175 },
  plugins: [fudic(), discovery('tutorials')],
});
