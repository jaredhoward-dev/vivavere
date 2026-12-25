<script lang="ts">
	import { page } from '$app/state';
	import { site } from '#lib/site.ts';

	const notFound = $derived(page.status === 404);
</script>

<svelte:head>
	<title>{page.status} | {site.name}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<section class="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-24 text-center">
	<span class="text-xs font-bold uppercase tracking-[0.2em] text-tide-dark block mb-3">
		Error {page.status}
	</span>
	<h1 class="font-serif text-4xl sm:text-5xl font-semibold text-charcoal mb-4">
		{notFound ? 'This page has wandered off.' : 'Something went wrong.'}
	</h1>
	<p class="text-charcoal/70 text-base sm:text-lg leading-relaxed mb-8">
		{notFound
			? 'The page you were looking for isn’t here. Everything we offer is on the home page.'
			: (page.error?.message ?? 'Please try again in a moment.')}
	</p>
	<a
		href="/"
		class="inline-flex items-center justify-center px-8 py-4 rounded-full bg-sage-dark hover:bg-sage-deep text-white font-semibold text-sm tracking-wide shadow-card transition-all duration-200"
	>
		Back to {site.name}
	</a>
</section>
