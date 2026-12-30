<script lang="ts">
	import { reveal } from '#lib/motion.ts';
	import FaqItem from '#lib/components/FaqItem.svelte';
	import { faqSection, faqs, sectionIds } from '#lib/site.ts';

	const headingId = `${sectionIds.faq}-heading`;

	// One answer open at a time; clicking the open question closes it. All
	// start closed, as in the prerendered HTML.
	let openIndex = $state<number | null>(null);

	function toggle(index: number): void {
		openIndex = openIndex === index ? null : index;
	}
</script>

<section
	id={sectionIds.faq}
	aria-labelledby={headingId}
	class="py-20 bg-white border-t border-sage-light"
>
	<div class="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
		<div use:reveal class="text-center mb-12">
			<!-- tide-deep (#3d6890): tide-dark is 4.47:1 on white at this size (see ProgramCard.svelte). -->
			<span class="text-xs font-bold uppercase tracking-[0.2em] text-tide-deep block mb-3">
				{faqSection.eyebrow}
			</span>
			<h2 id={headingId} class="font-serif text-3xl sm:text-4xl font-semibold text-charcoal">
				{faqSection.heading}
			</h2>
		</div>

		<div class="space-y-4">
			{#each faqs as faq, index (faq.question)}
				<div use:reveal={index}>
					<FaqItem
						{faq}
						open={openIndex === index}
						ontoggle={() => toggle(index)}
						onreveal={() => (openIndex = index)}
					/>
				</div>
			{/each}
		</div>
	</div>
</section>
