<script lang="ts">
	// The footer: brand and blurb, the program list (each opens the inquiry
	// form), contact details, then copyright, disclaimer and the legal links.
	import { booking } from '#lib/booking.svelte.ts';
	import Emblem from '#lib/components/Emblem.svelte';
	import { footer, programs, site } from '#lib/site.ts';

	// The site is prerendered, so this is the year of the build.
	const year = new Date().getFullYear();

	const legalLinks = [
		{ href: '/privacy/', label: 'Privacy' },
		{ href: '/disclaimer/', label: 'Disclaimer' }
	] as const;

	const focusRing =
		'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tide-soft';
	const textLink = `rounded-sm hover:text-tide-soft transition-colors ${focusRing}`;
</script>

<footer class="bg-sage-deep text-white/90 pt-16 pb-12">
	<div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
		<div class="grid grid-cols-1 md:grid-cols-12 gap-10 pb-12 border-b border-white/15">
			<!-- Three even columns at md; the wider brand column only from lg, where
			     3/12 is wide enough for the email and the hours on one line each. -->
			<div class="md:col-span-4 lg:col-span-5">
				<div class="flex items-center gap-3 mb-4">
					<span class="w-10 h-10 rounded-2xl bg-white/10 flex items-center justify-center">
						<Emblem class="w-5 h-5" tone="light" />
					</span>
					<span class="font-serif text-2xl font-bold text-white">{site.name}</span>
				</div>
				<p class="text-sm text-white/75 max-w-sm leading-relaxed mb-6">{footer.blurb}</p>
				<button
					type="button"
					onclick={() => booking.open(footer.cta.programId)}
					class={[
						'px-6 py-3 rounded-full bg-tide-soft text-charcoal font-semibold text-xs uppercase tracking-wider hover:bg-white transition-colors',
						focusRing
					]}
				>
					{footer.cta.label}
				</button>
			</div>

			<div class="md:col-span-4">
				<h2 class="font-serif text-lg font-semibold text-white mb-4">{footer.programsHeading}</h2>
				<ul class="space-y-2.5 text-sm text-white/75">
					{#each programs as program (program.id)}
						<li>
							<button
								type="button"
								onclick={() => booking.open(program.id)}
								class={['text-left cursor-pointer', textLink]}>{program.footerLabel}</button
							>
						</li>
					{/each}
				</ul>
			</div>

			<div class="md:col-span-4 lg:col-span-3">
				<h2 class="font-serif text-lg font-semibold text-white mb-4">{footer.connectHeading}</h2>
				<ul class="space-y-2.5 text-sm text-white/75">
					<li>
						<a href="mailto:{site.email}" class={['break-words sm:whitespace-nowrap', textLink]}>{site.email}</a>
					</li>
					<li>{site.location}</li>
					<li>{site.hours}</li>
				</ul>
			</div>
		</div>

		<!-- white/75, not the design's white/60: 4.2:1 on sage-deep fails AA at 12px. -->
		<div
			class="pt-8 flex flex-col lg:flex-row justify-between items-center lg:items-start gap-4 text-xs text-white/75 text-center lg:text-left"
		>
			<div class="flex flex-col sm:flex-row items-center gap-x-6 gap-y-3 shrink-0">
				<p>&copy; {year} {site.name}. {footer.rights}</p>
				<nav aria-label="Legal" class="flex items-center gap-4">
					{#each legalLinks as link (link.href)}
						<a href={link.href} class={['underline underline-offset-4', textLink]}>{link.label}</a>
					{/each}
				</nav>
			</div>
			<p class="max-w-xl lg:text-right leading-relaxed">{site.disclaimer}</p>
		</div>
	</div>
</footer>
