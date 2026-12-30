<script lang="ts">
	import { reveal } from '#lib/motion.ts';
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
		<div use:reveal class="max-w-3xl mx-auto text-center mb-12">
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
				class="flex flex-col w-full gap-1 p-1.5 rounded-3xl sm:inline-flex sm:flex-row sm:flex-wrap sm:w-auto sm:justify-center sm:gap-2 sm:rounded-full bg-sage-light/80 border border-sage/15 mt-8"
			>
				{#each programsSection.filters as filter (filter.id)}
					{@const pressed = programFilter.active === filter.id}
					<button
						type="button"
						aria-pressed={pressed}
						aria-controls={gridId}
						onclick={() => programFilter.select(filter.id)}
						class={[
							'w-full sm:w-auto px-5 py-3 sm:py-2 rounded-full text-xs sm:text-sm font-semibold transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep',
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

		<!-- A wrapping flex row, not a grid, so a filtered set (one or three
		     cards) is centred. The widths are the old grid's tracks: 1, 2 and 4
		     across with the same 1.5rem gap. Cards on a row stretch to one height. -->
		<div id={gridId} class="flex flex-wrap justify-center items-stretch gap-6">
			{#each cards as program, i (program.id)}
				<div use:reveal={i} class="flex w-full md:w-[calc(50%-0.75rem)] lg:w-[calc(25%-1.125rem)]">
					<ProgramCard {program} />
				</div>
			{/each}
		</div>
	</div>
</section>
