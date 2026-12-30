<script lang="ts">
	// Self-hosted fonts (@fontsource): only the weights the design uses, Latin
	// subset only (all the copy is English).
	import '@fontsource/cormorant-garamond/latin-500.css';
	import '@fontsource/cormorant-garamond/latin-600.css';
	import '@fontsource/cormorant-garamond/latin-700.css';
	import '@fontsource/cormorant-garamond/latin-500-italic.css';
	import '@fontsource/cormorant-garamond/latin-600-italic.css';
	import '@fontsource/plus-jakarta-sans/latin-400.css';
	import '@fontsource/plus-jakarta-sans/latin-500.css';
	import '@fontsource/plus-jakarta-sans/latin-600.css';
	import '@fontsource/plus-jakarta-sans/latin-700.css';
	import '../app.css';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import MotionPreview from '#lib/components/MotionPreview.svelte';
	import { applyMotion, defaultMotion, startParallax } from '#lib/motion.ts';
	import AnnouncementBar from '#lib/components/AnnouncementBar.svelte';
	import BookingModal from '#lib/components/BookingModal.svelte';
	import SiteFooter from '#lib/components/SiteFooter.svelte';
	import SiteHeader from '#lib/components/SiteHeader.svelte';
	import { site } from '#lib/site.ts';

	let { children } = $props();

	// One shell for every route: announcement and header above, footer and the
	// inquiry modal below. A page sets its own <title> only if it needs another.
	const canonical = $derived(site.url + page.url.pathname);
	// The error page (404.html is served for any missing path) has no URL of its
	// own to point at.
	const isError = $derived(page.error !== null);
	const ogImage = site.url + site.ogImage;
	const dev = import.meta.env.DEV;

	// Under `pnpm dev` the switcher sets the level; a built site uses the default.
	onMount(() => {
		if (dev) return;
		applyMotion(defaultMotion);
		if (defaultMotion === 'bold') return startParallax();
	});
</script>

<svelte:head>
	<!-- Every other route (legal pages, the error page) sets its own title and
	     description; the home page's share card text is not theirs either. -->
	{#if page.route.id === '/' && !isError}
		<title>{site.title}</title>
		<meta name="description" content={site.description} />
		<meta property="og:title" content={site.title} />
		<meta property="og:description" content={site.description} />
	{/if}
	{#if !isError}
		<link rel="canonical" href={canonical} />
		<meta property="og:url" content={canonical} />
	{/if}
	<link rel="icon" href="/favicon.ico" sizes="48x48" />
	<link rel="icon" href="/favicon.svg" type="image/svg+xml" />
	<link rel="manifest" href="/site.webmanifest" />
	<link rel="apple-touch-icon" href="/apple-touch-icon.png" />

	<meta property="og:type" content="website" />
	<meta property="og:site_name" content={site.name} />
	<meta property="og:image" content={ogImage} />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta property="og:image:alt" content="{site.name}: {site.tagline}" />
	<meta name="twitter:card" content="summary_large_image" />
</svelte:head>

<a
	href="#main"
	class="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:top-3 focus-visible:left-3 focus-visible:z-50 focus-visible:px-5 focus-visible:py-3 focus-visible:rounded-full focus-visible:bg-sage-dark focus-visible:text-white focus-visible:text-sm focus-visible:font-semibold focus-visible:shadow-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep"
	>Skip to content</a
>

<AnnouncementBar />
<SiteHeader />

<main id="main" tabindex="-1" class="focus:outline-none">
	{@render children()}
</main>

<SiteFooter />
<BookingModal />
{#if dev}<MotionPreview />{/if}
