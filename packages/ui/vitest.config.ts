import { defineConfig } from 'vitest/config';
import { fudicTest } from '@fudic/testing/config';

export default defineConfig({
  plugins: [fudicTest()],
  test: { include: ['src/**/*.test.ts'] },
});
