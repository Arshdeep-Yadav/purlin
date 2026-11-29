import { defineConfig } from 'vitest/config';

/**
 * cairn/ is a vendored project with its own history and build; it is not part
 * of the Purlin workspace and is absent from CI checkouts. Keep the root test
 * surface to Purlin sources so local and CI runs discover the same files.
 */
export default defineConfig({
  test: {
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/out/**',
      '**/release/**',
      'cairn/**',
    ],
  },
});
