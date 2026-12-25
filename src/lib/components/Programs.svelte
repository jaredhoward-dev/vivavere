<script lang="ts">
	import ProgramCard from '#lib/components/ProgramCard.svelte';
	import { programFilter } from '#lib/programFilter.svelte.ts';
	import { countPrograms, filterLabel, gridPrograms } from '#lib/programs.ts';
	import { programsSection, sectionIds } from '#lib/site.ts';

	const headingId = `${sectionIds.services}-heading`;
	const gridId = `${sectionIds.services}-grid`;

	const cards = $derived(gridPrograms(programFilter.active));
</script>

<!-- Bottom padding is the gap above the retreat card (Retreat.svelte), which
     closes the block the mockup drew as one section. -->
<section id={sectionIds.services} aria-labelledby={headingId} class="pt-24 pb-12 relative">
	<div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
		<div class="max-w-3xl mx-auto text-center mb-12">
			<span class="text-xs font-bold uppercase tracking-[0.2em] text-sage-dark block mb-3">
				{programsSection.eyebrow}
			</span>
			<h2
				id={headingId}
				class="font-serif text-3xl sm:text-4xl lg:text-5xl font-semibold text-charcoal mb-4"
			>
				{programsSection.heading}
			</h2>
			<p class="text-charcoal/70 text-base sm:text-lg">{programsSection.body}</p>

			<!-- Filter: a group of toggle buttons (aria-pressed), one pressed at a
			     time. The group is named by the section heading. -->
			<div
				role="group"
				aria-labelledby={headingId}
				class="inline-flex flex-wrap justify-center gap-2 p-1.5 rounded-4xl sm:rounded-full bg-sage-light/80 border border-sage/15 mt-8"
			>
				{#each programsSection.filters as filter (filter.id)}
					{@const pressed = programFilter.active === filter.id}
					<button
						type="button"
						aria-pressed={pressed}
						aria-controls={gridId}
						onclick={() => programFilter.select(filter.id)}
						class={[
							'px-5 py-2 rounded-full text-xs sm:text-sm font-semibold transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep',
							pressed
								? 'bg-sage-dark text-white shadow-xs'
								: 'text-charcoal/75 hover:text-charcoal'
						]}
					>
						{filterLabel(filter.label, countPrograms(filter.id))}
					</button>
				{/each}
			</div>
		</div>

		<div
			id={gridId}
			class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-6 items-stretch"
		>
			{#each cards as program (program.id)}
				<ProgramCard {program} />
			{/each}
		</div>
	</div>
</section>
