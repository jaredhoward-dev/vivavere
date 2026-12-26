<script lang="ts">
	import { booking } from '#lib/booking.svelte.ts';
	import CheckIcon from '#lib/components/CheckIcon.svelte';
	import type { Program, Tone } from '#lib/site.ts';

	let { program }: { program: Program } = $props();

	// Small text is darkened from the mockup where it missed WCAG AA (4.5:1):
	// tide-dark on tide-light is 4.0:1 and sage-dark on sage-light 4.4:1, so the
	// badges use a deeper ink. tide-deep (#3d6890) is tide-dark mixed 25% toward charcoal
	// (5.3:1 on tide-light); it wants a `--color-tide-deep` token in app.css.
	const tones: Record<Tone, { badge: string; tick: string; button: string }> = {
		tide: {
			badge: 'bg-tide-light text-tide-deep',
			tick: 'text-tide-dark',
			button: 'bg-tide-light hover:bg-tide-soft text-charcoal'
		},
		sage: {
			badge: 'bg-sage-light text-sage-deep',
			tick: 'text-sage-dark',
			// The mockup's hover (white on sage) is 3.4:1; sage-dark gives 5.0:1.
			button: 'bg-sage-light hover:bg-sage-dark hover:text-white text-charcoal'
		}
	};

	const tone = $derived(tones[program.tone]);
	const headingId = $derived(`program-${program.id}`);
</script>

<article
	aria-labelledby={headingId}
	class={[
		'flex flex-col justify-between w-full rounded-4xl p-7 transition-all duration-300 motion-safe:hover:-translate-y-1',
		program.featured
			? 'relative bg-linear-to-b from-sage-light/85 via-white to-tide-light/40 border-2 border-sage shadow-card'
			: 'bg-white border border-sage-light shadow-soft'
	]}
>
	{#if program.featured && program.ribbon}
		<div class="absolute -top-3.5 left-1/2 -translate-x-1/2">
			<span
				class="px-4 py-1 rounded-full bg-sage-dark text-white text-[11px] font-bold uppercase tracking-wider shadow-sm whitespace-nowrap"
			>
				{program.ribbon}
			</span>
		</div>
	{/if}

	<div>
		<!-- Badge and note never break inside themselves; when both do not fit
		     on one line the note drops below the badge as a whole. From lg the
		     cards are four across and narrow, so both are set a size smaller: the
		     longest pair then shares a line in the full-width (1280) container. -->
		<div
			class={[
				'flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 mb-4',
				program.featured && 'pt-1'
			]}
		>
			<span
				class={[
					'px-3 lg:px-2.5 py-1 rounded-full text-xs lg:text-[11px] font-semibold whitespace-nowrap',
					program.featured ? 'bg-white text-sage-dark border border-sage/20' : tone.badge
				]}
			>
				{program.badge}
			</span>
			<span
				class={[
					'text-xs lg:text-[11px] font-medium whitespace-nowrap',
					program.featured ? 'text-sage-deep' : 'text-charcoal/70'
				]}
			>
				{program.meta}
			</span>
		</div>
		<h3 id={headingId} class="font-serif text-2xl font-bold text-charcoal mb-2">{program.name}</h3>
		<p class="flex items-baseline gap-1 mb-4">
			<span class="text-3xl font-bold text-charcoal">{program.price}</span>
			<span class="text-xs text-charcoal/70 font-medium">{program.priceNote}</span>
		</p>
		<p
			class={[
				'text-sm leading-relaxed mb-6',
				program.featured ? 'text-charcoal/80' : 'text-charcoal/75'
			]}
		>
			{program.summary}
		</p>
		<ul
			class={['space-y-3 text-sm mb-8', program.featured ? 'text-charcoal/85' : 'text-charcoal/80']}
		>
			{#each program.features as feature (feature)}
				<li class="flex items-start gap-2.5">
					<CheckIcon class={tone.tick} />
					<span>{feature}</span>
				</li>
			{/each}
		</ul>
	</div>

	<button
		type="button"
		onclick={() => booking.open(program.id)}
		class={[
			'w-full py-3.5 px-4 rounded-full font-semibold text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep',
			program.featured ? 'bg-sage-dark hover:bg-sage-deep text-white shadow-sm' : tone.button
		]}
	>
		{program.cta}
	</button>
</article>
