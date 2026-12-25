<script lang="ts">
	import type { Faq } from '#lib/site.ts';

	let {
		faq,
		open,
		ontoggle,
		onreveal
	}: {
		faq: Faq;
		open: boolean;
		/** The question was clicked. */
		ontoggle: () => void;
		/** The browser opened the answer itself (find-in-page landed in it). */
		onreveal: () => void;
	} = $props();

	const uid = $props.id();
	const buttonId = `${uid}-question`;
	const panelId = `${uid}-answer`;
</script>

<div class="rounded-3xl bg-alabaster border border-sage-light overflow-hidden">
	<h3>
		<!-- The ring is inset (negative offset): the card clips anything outside it. -->
		<button
			type="button"
			id={buttonId}
			aria-expanded={open}
			aria-controls={panelId}
			onclick={ontoggle}
			class="w-full px-6 py-5 rounded-3xl text-left flex justify-between items-center gap-4 font-semibold text-charcoal hover:text-sage-dark transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sage-deep"
		>
			<span>{faq.question}</span>
			<svg
				class={[
					'w-5 h-5 text-sage-dark shrink-0 transition-transform duration-200',
					open && 'rotate-180'
				]}
				fill="none"
				stroke="currentColor"
				viewBox="0 0 24 24"
				aria-hidden="true"
				focusable="false"
			>
				<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 9l-7 7-7-7" />
			</svg>
		</button>
	</h3>
	<!-- The answer is always in the HTML. Collapsed, it is `hidden="until-found"`:
	     hidden like `hidden`, but the browser's find-in-page can still reach it
	     and fires `beforematch` to open it (browsers without that treat it as
	     plain `hidden`). The padding sits on the inner element because an
	     until-found box keeps its own padding and border on screen. -->
	<div
		id={panelId}
		role="region"
		aria-labelledby={buttonId}
		hidden={open ? undefined : 'until-found'}
		onbeforematch={onreveal}
	>
		<p class="px-6 pb-5 text-sm text-charcoal/75 leading-relaxed border-t border-sage-light/60 pt-3">
			{#each faq.answer as part, i (i)}
				{#if typeof part === 'string'}{part}{:else if 'strong' in part}<strong
						>{part.strong}</strong
					>{:else}<em>{part.em}</em>{/if}
			{/each}
		</p>
	</div>
</div>
