import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import { inquiryApiDev } from './api/dev/vitePlugin.ts';

// SvelteKit 3 takes its configuration here; svelte.config.js is no longer read.
export default defineConfig({
	plugins: [
		// Local stand-in for the inquiry API (api/): answers /api/* under
		// `vite dev` and `vite preview` with the real handler, a mailer that only
		// prints and in-memory counters. Not applied to `vite build`. First, so
		// its middleware sees /api/* before SvelteKit's does.
		inquiryApiDev(),
		// Tailwind CSS v4: the theme lives in src/app.css (@theme), no config file.
		tailwindcss(),
		sveltekit({
			preprocess: [vitePreprocess()],
			// Pure static output → ./build (default dir). No SSR; the only backend
			// is the inquiry function (api/), deployed apart from the site.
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
