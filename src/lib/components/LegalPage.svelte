<script lang="ts">
	// Shared shell for the legal pages (/privacy/, /disclaimer/): a centred
	// reading column with a serif title and a "Last updated" line. The page
	// supplies its sections as children; the styles below reach into them.
	import type { Snippet } from 'svelte';
	import { site } from '#lib/site.ts';

	interface Props {
		/** Page heading, also used in the browser title. */
		title: string;
		/** Meta description for this page. */
		description: string;
		/** Date shown to the reader, e.g. "December 25, 2026". */
		updated: string;
		/** The same date as YYYY-MM-DD, for the <time> element. */
		updatedIso: string;
		children: Snippet;
	}

	let { title, description, updated, updatedIso, children }: Props = $props();
</script>

<svelte:head>
	<title>{title} | {site.name}</title>
	<meta name="description" content={description} />
</svelte:head>

<article class="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-24">
	<header class="mb-10 text-center">
		<h1 class="font-serif text-4xl sm:text-5xl font-semibold text-charcoal mb-4">{title}</h1>
		<p class="text-sm text-charcoal/70">
			Last updated: <time datetime={updatedIso}>{updated}</time>
		</p>
	</header>

	<div class="legal">
		{@render children()}
	</div>

	<p class="mt-12 text-center">
		<a
			href="/"
			class="text-sm font-semibold text-charcoal underline underline-offset-4 decoration-sage-dark hover:text-sage-deep"
		>
			Back to {site.name}
		</a>
	</p>
</article>

<style>
	.legal {
		color: var(--color-charcoal);
		font-size: 1rem;
		line-height: 1.75;
	}

	.legal :global(h2) {
		font-family: var(--font-serif);
		font-size: 1.75rem;
		font-weight: 600;
		line-height: 1.25;
		margin-top: 2.5rem;
		margin-bottom: 0.75rem;
	}

	.legal :global(p),
	.legal :global(ul) {
		margin-bottom: 1rem;
	}

	.legal :global(ul) {
		list-style: disc;
		padding-left: 1.5rem;
	}

	.legal :global(li) {
		margin-bottom: 0.375rem;
	}

	.legal :global(a) {
		font-weight: 600;
		text-decoration: underline;
		text-underline-offset: 4px;
		text-decoration-color: var(--color-sage-dark);
		overflow-wrap: anywhere;
	}

	.legal :global(a:hover) {
		color: var(--color-sage-deep);
	}
</style>
