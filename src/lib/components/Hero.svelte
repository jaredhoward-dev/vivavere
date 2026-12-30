<script lang="ts">
	import { reveal } from '#lib/motion.ts';
	// The hero: headline, the two calls to action and trust pillars on the left;
	// the botanical card with the quick-glance rows on the right. Holds the
	// page's only <h1>.
	import { booking } from '#lib/booking.svelte.ts';
	import { hero, type HeroAction, type Tone } from '#lib/site.ts';

	const focusRing =
		'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep';

	// Small text on the pale tints needs more contrast than `sage-dark` and
	// `tide-dark` give (4.4:1 and 4.0:1): `sage-deep` and a deeper tide blue
	// (#3d6890, 5.3:1 on tide-light) pass WCAG AA.
	const pillarValue: Record<Tone, string> = {
		sage: 'text-sage-dark',
		tide: 'text-tide-dark'
	};
	const rowNumber: Record<Tone, string> = {
		sage: 'bg-sage-light text-sage-deep',
		tide: 'bg-tide-light text-tide-deep'
	};
	// The pill takes the opposite family to its row's number, as in the design.
	const rowAction: Record<Tone, string> = {
		sage: 'text-tide-deep bg-tide-light',
		tide: 'text-sage-deep bg-sage-light'
	};

	const primaryClass =
		'motion-shine w-full sm:w-auto px-8 py-4 rounded-full bg-sage-dark hover:bg-sage-deep text-white font-semibold text-sm tracking-wide shadow-card hover:-translate-y-0.5 transition-all duration-200 text-center';
	const secondaryClass =
		'w-full sm:w-auto px-8 py-4 rounded-full bg-tide-light hover:bg-tide-soft text-charcoal font-semibold text-sm tracking-wide border border-tide/30 transition-all duration-200 flex items-center justify-center gap-2';
</script>

<!-- A hero action is a link to a section or a button that opens the form. -->
{#snippet action(item: HeroAction, className: string, arrow: boolean)}
	{#snippet content()}
		<span>{item.label}</span>
		{#if arrow}
			<svg
				class="w-4 h-4 text-tide-dark"
				fill="none"
				stroke="currentColor"
				viewBox="0 0 24 24"
				aria-hidden="true"
				focusable="false"
			>
				<path
					stroke-linecap="round"
					stroke-linejoin="round"
					stroke-width="2"
					d="M17 8l4 4m0 0l-4 4m4-4H3"
				/>
			</svg>
		{/if}
		{#if 'suffix' in item && item.suffix}
			<span>{item.suffix}</span>
		{/if}
	{/snippet}
	{#if 'href' in item}
		<a href={item.href} class={[className, focusRing]}>{@render content()}</a>
	{:else}
		<button
			type="button"
			onclick={() => booking.open(item.programId)}
			class={[className, focusRing]}>{@render content()}</button
		>
	{/if}
{/snippet}

<section class="relative overflow-hidden pt-10 pb-20 lg:pt-16 lg:pb-28">
	<div
		aria-hidden="true"
		style="--parallax: 0.3"
		class="motion-drift motion-parallax pointer-events-none absolute -top-24 -left-24 w-96 h-96 rounded-full bg-tide-soft/60 blur-3xl"
	></div>
	<div
		aria-hidden="true"
		style="--parallax: -0.18"
		class="motion-drift-slow motion-parallax pointer-events-none absolute top-32 -right-24 w-[28rem] h-[28rem] rounded-full bg-sage-light/90 blur-3xl"
	></div>

	<div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
		<div class="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-10 items-center">
			<div class="lg:col-span-7 text-center lg:text-left">
				<p
					use:reveal={0}
					class="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-tide-light border border-tide-soft text-tide-deep text-xs font-semibold tracking-wider uppercase mb-6"
				>
					<svg
						class="w-4 h-4 text-sage-dark"
						fill="currentColor"
						viewBox="0 0 20 20"
						aria-hidden="true"
						focusable="false"
					>
						<path
							fill-rule="evenodd"
							d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
							clip-rule="evenodd"
						/>
					</svg>
					{hero.eyebrow}
				</p>

				<h1
					use:reveal={1}
					class="font-serif text-4xl sm:text-5xl lg:text-6xl font-semibold text-charcoal leading-[1.12] tracking-tight mb-6"
				>
					{hero.headline.before}<span class="italic text-sage-dark">{hero.headline.italic}</span
					>{hero.headline.after}
				</h1>

				<p
					use:reveal={2}
					class="text-base sm:text-lg text-charcoal/75 max-w-2xl mx-auto lg:mx-0 leading-relaxed mb-8"
				>
					{hero.body}
				</p>

				<div
					use:reveal={3}
					class="flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-4 mb-10"
				>
					{@render action(hero.primaryCta, primaryClass, false)}
					{@render action(hero.secondaryCta, secondaryClass, true)}
				</div>

				<dl
					use:reveal={4}
					class="grid grid-cols-3 gap-4 pt-6 border-t border-sage-light max-w-xl mx-auto lg:mx-0"
				>
					{#each hero.trustPillars as pillar (pillar.label)}
						<div class="flex flex-col-reverse justify-end">
							<dt class="text-xs text-charcoal/70 mt-0.5">{pillar.label}</dt>
							<dd class={['font-serif text-xl sm:text-2xl font-bold', pillarValue[pillar.tone]]}>
								{pillar.value}
							</dd>
						</div>
					{/each}
				</dl>
			</div>

			<div use:reveal={2} class="lg:col-span-5 relative">
				<div class="motion-float relative mx-auto max-w-md lg:max-w-none">
					<div
						aria-hidden="true"
						class="absolute -inset-3 bg-gradient-to-tr from-tide-soft via-tide-light to-sage-light rounded-[2.5rem] rotate-2"
					></div>

					<div
						class="relative bg-white/90 backdrop-blur-sm rounded-[2.25rem] p-6 sm:p-8 border border-white shadow-soft"
					>
						<div
							class="rounded-3xl bg-gradient-to-br from-sage-light via-alabaster to-tide-light p-6 mb-6 relative overflow-hidden border border-sage/15"
						>
							<svg
								class="w-full h-44 mx-auto"
								viewBox="0 0 320 180"
								fill="none"
								xmlns="http://www.w3.org/2000/svg"
								aria-hidden="true"
								focusable="false"
							>
								<!-- Sun and moon discs -->
								<circle class="motion-pulse" cx="235" cy="52" r="34" fill="#D8E8EE" fill-opacity="0.75" />
								<circle cx="95" cy="115" r="48" fill="#EBF0EC" />
								<!-- Tide waves -->
								<path
									class="motion-wave"
									d="M20 140C65 120 110 155 160 135C210 115 255 145 300 128"
									stroke="#6B9AC4"
									stroke-width="2.5"
									stroke-linecap="round"
								/>
								<path
									class="motion-wave-slow"
									d="M35 156C80 138 125 168 175 150C220 134 260 156 290 144"
									stroke="#6B9AC4"
									stroke-width="1.5"
									stroke-linecap="round"
									stroke-opacity="0.5"
								/>
								<!-- Branch -->
								<path
									d="M110 142C125 98 158 64 202 36"
									stroke="#5F7464"
									stroke-width="2.5"
									stroke-linecap="round"
								/>
								<!-- Leaves -->
								<path class="motion-leaf" d="M148 92C132 82 126 66 134 54C146 60 153 75 148 92Z" fill="#7C9082" />
								<path
									class="motion-leaf"
									d="M174 68C158 58 154 42 162 31C174 37 179 52 174 68Z"
									fill="#7C9082"
									fill-opacity="0.8"
								/>
								<path class="motion-leaf" d="M138 104C156 102 172 110 176 122C162 125 147 118 138 104Z" fill="#5F7464" />
								<path class="motion-leaf" d="M166 78C184 76 199 84 203 96C189 99 175 92 166 78Z" fill="#7C9082" />
								<!-- Berries -->
								<circle cx="195" cy="48" r="4" fill="#6B9AC4" />
								<circle cx="122" cy="116" r="3.5" fill="#6B9AC4" fill-opacity="0.8" />
							</svg>
							<p class="text-center mt-1 text-xs font-semibold uppercase tracking-widest text-sage-deep">
								{hero.illustrationCaption}
							</p>
						</div>

						<ul class="space-y-3">
							{#each hero.quickGlance as row (row.number)}
								<li
									class="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-alabaster border border-sage-light"
								>
									<div class="flex items-center gap-3 text-left">
										<span
											aria-hidden="true"
											class={[
												'w-9 h-9 shrink-0 rounded-xl flex items-center justify-center font-serif font-bold text-lg',
												rowNumber[row.tone]
											]}>{row.number}</span
										>
										<div>
											<p class="text-sm font-semibold text-charcoal">{row.title}</p>
											<p class="text-xs text-charcoal/70">{row.detail}</p>
										</div>
									</div>
									{@render action(
										row.action,
										`shrink-0 text-xs font-semibold hover:text-charcoal px-3 py-1.5 rounded-full ${rowAction[row.tone]}`,
										false
									)}
								</li>
							{/each}
						</ul>
					</div>
				</div>
			</div>
		</div>
	</div>
</section>
