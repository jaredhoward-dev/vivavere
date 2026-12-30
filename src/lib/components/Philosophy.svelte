<script lang="ts">
	import { reveal } from '#lib/motion.ts';
	// The philosophy section: a heading block and the three pillar cards.
	import { philosophy, pillars, sectionIds, type Pillar, type Tone } from '#lib/site.ts';

	const headingId = `${sectionIds.philosophy}-heading`;

	/** Line-icon path for each pillar (24x24, stroked). */
	const iconPaths: Record<Pillar['icon'], string> = {
		book: 'M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253',
		heart:
			'M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z',
		sun: 'M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z'
	};

	const card: Record<Tone, string> = {
		sage: 'bg-alabaster border-sage-light hover:border-sage/40',
		tide: 'bg-tide-light/45 border-tide-soft hover:border-tide/50'
	};
	const iconBox: Record<Tone, string> = {
		sage: 'bg-sage-light text-sage-dark',
		tide: 'bg-white text-tide-dark shadow-xs'
	};
</script>

<section
	id={sectionIds.philosophy}
	aria-labelledby={headingId}
	class="py-20 bg-white border-y border-sage-light/80"
>
	<div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
		<div use:reveal class="max-w-3xl mx-auto text-center mb-16">
			<!-- tide-dark is 4.47:1 on white at this size; #3d6890 is 5.9:1. -->
			<p class="text-xs font-bold uppercase tracking-[0.2em] text-tide-deep mb-3">
				{philosophy.eyebrow}
			</p>
			<h2
				id={headingId}
				class="font-serif text-3xl sm:text-4xl lg:text-5xl font-semibold text-charcoal mb-4"
			>
				{philosophy.heading}
			</h2>
			<p class="text-charcoal/70 text-base sm:text-lg leading-relaxed">
				{philosophy.body}
			</p>
		</div>

		<div class="grid grid-cols-1 md:grid-cols-3 gap-8">
			{#each pillars as pillar, i (pillar.title)}
				<div use:reveal={i} class="flex">
				<div
					class={[
						'motion-lift w-full p-8 rounded-4xl border transition-all duration-300 shadow-sm',
						card[pillar.tone]
					]}
				>
					<div
						class={[
							'motion-icon w-12 h-12 rounded-2xl flex items-center justify-center mb-6',
							iconBox[pillar.tone]
						]}
					>
						<svg
							class="w-6 h-6"
							fill="none"
							stroke="currentColor"
							viewBox="0 0 24 24"
							aria-hidden="true"
							focusable="false"
						>
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="1.8"
								d={iconPaths[pillar.icon]}
							/>
						</svg>
					</div>
					<h3 class="font-serif text-2xl font-semibold text-charcoal mb-3">{pillar.title}</h3>
					<p class="text-sm text-charcoal/75 leading-relaxed">{pillar.body}</p>
				</div>
				</div>
			{/each}
		</div>
	</div>
</section>
