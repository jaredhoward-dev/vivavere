import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

// Separate from vite.config.ts so the SvelteKit plugin (which needs a full
// dev-server lifecycle) isn't pulled into the Vitest runtime. The bare Svelte
// plugin is here only to compile runes in `*.svelte.ts` modules
// (src/lib/booking.svelte.ts); no component is rendered, so node is enough.
export default defineConfig({
	plugins: [svelte({ configFile: false })],
	test: {
		// api/ is the inquiry function (a Lambda, bundled by api/build.mjs).
		include: ['src/**/*.test.ts', 'api/**/*.test.ts'],
		exclude: ['**/node_modules/**', 'api/dist/**'],
		environment: 'node'
	}
});
