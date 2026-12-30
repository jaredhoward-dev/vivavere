<script lang="ts">
	import { reveal as revealOnScroll } from '#lib/motion.ts';
	import { tick } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { booking } from '#lib/booking.svelte.ts';
	import { programFilter } from '#lib/programFilter.svelte.ts';
	import { isRetreatVisible } from '#lib/programs.ts';
	import { getProgram, retreat, sectionIds, type Tone } from '#lib/site.ts';

	const program = getProgram(retreat.programId);
	const headingId = `${sectionIds.retreat}-heading`;

	// The filter tabs in Programs.svelte hide this card when the active tab
	// leaves the retreat out. The section itself stays, so #retreat always has
	// a target.
	const visible = $derived(isRetreatVisible(programFilter.active));

	const hash = `#${sectionIds.retreat}`;

	// A link to #retreat while the card is filtered out would land on nothing:
	// show everything again. The grid above grows back with it, so the scroll
	// the browser or the router already did is redone once the DOM has settled.
	async function reveal(): Promise<void> {
		if (visible) return;
		programFilter.reset();
		await tick();
		document.getElementById(sectionIds.retreat)?.scrollIntoView();
	}

	function revealForHash(): void {
		if (location.hash === hash) void reveal();
	}

	// Every way of arriving at #retreat:
	// - a click on any link to it, which also covers the case where the hash is
	//   already #retreat (no hashchange, no navigation);
	// - a page load or a client navigation that ends on it (from /privacy/, say);
	// - the hash changing by other means (back and forward, an edited URL).
	function onDocumentClick(event: MouseEvent): void {
		if (!(event.target instanceof Element)) return;
		// Opening it in a new tab or window leaves this page alone.
		if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
		const href = event.target.closest('a[href]')?.getAttribute('href');
		if (href?.endsWith(hash)) void reveal();
	}

	afterNavigate(revealForHash);

	// tide-deep (#3d6890) is tide-dark mixed 25% toward charcoal: tide-dark itself is
	// 4.3-4.5:1 at these small sizes (see ProgramCard.svelte).
	const tones: Record<Tone, { dot: string; marker: string; label: string }> = {
		tide: {
			dot: 'bg-tide-dark',
			marker: 'bg-tide-light border-tide-dark',
			label: 'text-tide-deep'
		},
		sage: {
			dot: 'bg-sage-dark',
			marker: 'bg-sage-light border-sage-dark',
			label: 'text-sage-dark'
		}
	};
</script>

<svelte:window onhashchange={revealForHash} />
<svelte:document onclick={onDocumentClick} />

<section id={sectionIds.retreat} aria-labelledby={headingId} class="pb-24 scroll-mt-6">
	<div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
		<div
			use:revealOnScroll
			hidden={!visible}
			class="rounded-5xl bg-linear-to-br from-tide-light via-white to-sage-light border border-tide-soft shadow-soft overflow-hidden"
		>
			<div class="grid grid-cols-1 lg:grid-cols-12">
				<!-- Narrative and booking -->
				<div class="lg:col-span-6 p-8 sm:p-10 lg:p-12 flex flex-col justify-between">
					<div>
						<p
							class="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-tide-soft text-tide-deep text-xs font-bold uppercase tracking-wider mb-5"
						>
							<svg
								class="w-4 h-4 text-amber-500"
								fill="currentColor"
								viewBox="0 0 20 20"
								aria-hidden="true"
								focusable="false"
							>
								<path
									fill-rule="evenodd"
									d="M10 2a1 1 0 011 1v1a1 1 0 11-2 0V3a1 1 0 011-1zm4 8a4 4 0 11-8 0 4 4 0 018 0zm-.464 4.95l.707.707a1 1 0 001.414-1.414l-.707-.707a1 1 0 00-1.414 1.414zm2.12-10.607a1 1 0 010 1.414l-.706.707a1 1 0 11-1.414-1.414l.707-.707a1 1 0 011.414 0zM17 11a1 1 0 100-2h-1a1 1 0 100 2h1zm-7 4a1 1 0 011 1v1a1 1 0 11-2 0v-1a1 1 0 011-1zM5.05 6.464A1 1 0 106.465 5.05l-.708-.707a1 1 0 00-1.414 1.414l.707.707zm1.414 8.486l-.707.707a1 1 0 01-1.414-1.414l.707-.707a1 1 0 011.414 1.414zM4 11a1 1 0 100-2H3a1 1 0 000 2h1z"
									clip-rule="evenodd"
								/>
							</svg>
							{program.badge}
						</p>

						<h2 id={headingId} class="font-serif text-3xl sm:text-4xl font-bold text-charcoal mb-3">
							{program.name}
						</h2>

						<p class="flex items-center gap-2 mb-3 text-sm font-semibold text-sage-deep">
							<svg
								class="w-4 h-4"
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
									d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
								/>
							</svg>
							<time datetime={retreat.dateIso}>{retreat.date}</time>
						</p>

						<p class="flex items-baseline gap-2 mb-5">
							<span class="text-4xl font-bold text-sage-dark">{program.price}</span>
							<span class="text-sm text-charcoal/70 font-medium">{program.priceNote}</span>
						</p>

						<p class="text-charcoal/80 text-base leading-relaxed mb-6">
							{#each retreat.narrative as part, i (i)}
								{#if typeof part === 'string'}{part}{:else if 'strong' in part}<strong
										>{part.strong}</strong
									>{:else}<em>{part.em}</em>{/if}
							{/each}
						</p>

						<ul class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm text-charcoal/85 mb-8">
							{#each retreat.inclusions as inclusion (inclusion.label)}
								<li
									class="flex items-center gap-2.5 bg-white/75 px-3.5 py-2.5 rounded-2xl border border-sage-light"
								>
									<span
										class={['w-2 h-2 shrink-0 rounded-full', tones[inclusion.tone].dot]}
										aria-hidden="true"
									></span>
									<span>{inclusion.label}</span>
								</li>
							{/each}
						</ul>
					</div>

					<div class="flex flex-col sm:flex-row items-center gap-4">
						<button
							type="button"
							onclick={() => booking.open(program.id)}
							class="w-full sm:w-auto px-8 py-4 rounded-full bg-sage-dark hover:bg-sage-deep text-white font-semibold text-sm shadow-card transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep"
						>
							{program.cta}
						</button>
						<span class="text-xs text-charcoal/70">{program.meta}</span>
					</div>
				</div>

				<!-- Timeline -->
				<div
					class="lg:col-span-6 bg-white/75 backdrop-blur-xs p-8 sm:p-10 lg:p-12 border-t lg:border-t-0 lg:border-l border-tide-soft flex flex-col justify-center"
				>
					<h3 class="font-serif text-2xl font-semibold text-charcoal mb-6">
						{retreat.timelineHeading}
					</h3>

					<ol
						use:revealOnScroll={2}
						class="space-y-6 relative before:absolute before:inset-y-2 before:left-4 before:w-0.5 before:bg-linear-to-b before:from-tide before:via-sage before:to-tide-dark"
					>
						{#each retreat.timeline as entry (entry.time)}
							{@const tone = tones[entry.tone]}
							<li class="relative pl-11">
								<span
									class={[
										'absolute left-1.5 top-1 w-5 h-5 rounded-full border-2 flex items-center justify-center',
										tone.marker
									]}
									aria-hidden="true"
								>
									<span class={['w-1.5 h-1.5 rounded-full', tone.dot]}></span>
								</span>
								<p class={['text-xs font-bold uppercase tracking-wider', tone.label]}>
									{entry.time} • {entry.phase}
								</p>
								<h4 class="font-semibold text-charcoal text-base mt-0.5">{entry.title}</h4>
								<p class="text-xs sm:text-sm text-charcoal/70 mt-1">{entry.body}</p>
							</li>
						{/each}
					</ol>
				</div>
			</div>
		</div>
	</div>
</section>
