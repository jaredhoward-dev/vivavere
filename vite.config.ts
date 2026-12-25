import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';

// SvelteKit 3 takes its configuration here; svelte.config.js is no longer read.
export default defineConfig({
	plugins: [
		// Tailwind CSS v4: the theme lives in src/app.css (@theme), no config file.
		tailwindcss(),
		sveltekit({
			preprocess: [vitePreprocess()],
			// Pure static output → ./build (default dir). No SSR, no backend.
			// 404.html is the page CloudFront serves for a missing path
			// (infra/site.tf maps S3's 403/404 to it); it renders +error.svelte.
			adapter: adapter({ fallback: '404.html' }),
			// Each page carries a <meta> policy allowing only its own inline
			// bootstrap script, by hash. The CloudFront header (infra/site.tf) is the
			// outer bound; browsers enforce both. Only script-src belongs here: a
			// style directive would make Kit hash styles and block style attributes.
			csp: { mode: 'hash', directives: { 'script-src': ['self'] } },
			prerender: {
				// '*' crawls every linked page; the sitemap endpoint is unlinked,
				// so name it explicitly.
				entries: ['*', '/sitemap.xml']
			}
		})
	]
});
