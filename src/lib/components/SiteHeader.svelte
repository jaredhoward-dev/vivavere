<script lang="ts">
	// Sticky header: brand, desktop nav, the intro-consult button and the mobile
	// dropdown. Rendered on every route, so section links are `/#id`: they work
	// from the legal pages as well as from the home page.
	import { booking } from '#lib/booking.svelte.ts';
	import Emblem from '#lib/components/Emblem.svelte';
	import { headerCta, nav, site } from '#lib/site.ts';

	const menuId = 'mobile-menu';

	let menuOpen = $state(false);
	let menuButton = $state<HTMLButtonElement>();

	function closeMenu(): void {
		menuOpen = false;
	}

	function onKeydown(event: KeyboardEvent): void {
		if (event.key === 'Escape' && menuOpen) {
			closeMenu();
			// Focus may be on a link that has just been hidden.
			menuButton?.focus();
		}
	}

	function book(): void {
		closeMenu();
		booking.open(headerCta.programId);
	}

	// The dialog returns focus to whatever had it when it opened. The menu's own
	// button is hidden with the menu, so hand focus to the toggle first.
	function bookFromMenu(): void {
		closeMenu();
		menuButton?.focus();
		booking.open(headerCta.programId);
	}

	const focusRing =
		'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sage-deep';
</script>

<svelte:window onkeydown={onKeydown} />

<header
	class="sticky top-0 z-40 bg-alabaster/85 backdrop-blur-md border-b border-sage-light transition-all duration-300"
>
	<div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
		<div class="flex justify-between items-center h-20">
			<a href="/" onclick={closeMenu} class={['flex items-center gap-3 group rounded-2xl', focusRing]}>
				<span
					class="w-12 h-12 rounded-2xl bg-tide-soft flex items-center justify-center border border-tide/20 shadow-sm group-hover:scale-105 transition-transform"
				>
					<Emblem class="w-11 h-11" />
				</span>
				<span>
					<span
						class="font-serif text-2xl font-bold tracking-tight text-charcoal block leading-none"
						>{site.name}</span
					>
					<span class="text-[10px] sm:text-[11px] uppercase tracking-[0.12em] xl:tracking-[0.2em] text-sage-dark font-semibold whitespace-nowrap"
						>{site.descriptor}</span
					>
				</span>
			</a>

			<nav
				aria-label="Primary"
				class="hidden lg:flex items-center space-x-6 xl:space-x-8 text-sm font-medium text-charcoal/80"
			>
				{#each nav as link (link.href)}
					<a
						href="/{link.href}"
						class={['hover:text-sage-dark transition-colors py-2 rounded-sm', focusRing]}
						>{link.label}</a
					>
				{/each}
			</nav>

			<div class="flex items-center gap-3">
				<button
					type="button"
					onclick={book}
					class={[
						'hidden sm:inline-flex items-center justify-center px-5 py-2.5 rounded-full text-sm font-semibold text-white bg-sage-dark hover:bg-sage-deep shadow-sm hover:shadow transition-all duration-200',
						focusRing
					]}
				>
					{headerCta.label}
				</button>
				<button
					bind:this={menuButton}
					type="button"
					aria-label={headerCta.menuLabel}
					aria-expanded={menuOpen}
					aria-controls={menuId}
					onclick={() => (menuOpen = !menuOpen)}
					class={[
						'lg:hidden p-2.5 rounded-xl bg-sage-light/70 text-charcoal hover:bg-sage-light transition-colors',
						focusRing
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
						{#if menuOpen}
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M6 18L18 6M6 6l12 12"
							/>
						{:else}
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M4 6h16M4 12h16M4 18h16"
							/>
						{/if}
					</svg>
				</button>
			</div>
		</div>
	</div>

	<!-- Always in the DOM so `aria-controls` has a target; hidden when closed.
	     Capped to the viewport and scrollable, so a short screen (a phone on its
	     side) can still reach the last item: 5rem is the header row, the other
	     4rem leaves room for the announcement bar above it at the top of the page. -->
	<nav
		id={menuId}
		aria-label="Mobile"
		class={[
			'lg:hidden bg-alabaster border-b border-sage-light px-4 pt-2 pb-6 space-y-2 shadow-lg max-h-[calc(100dvh-9rem)] overflow-y-auto overscroll-contain',
			!menuOpen && 'hidden'
		]}
	>
		{#each nav as link (link.href)}
			<a
				href="/{link.href}"
				onclick={closeMenu}
				class={[
					'block px-4 py-3 rounded-xl text-base font-medium text-charcoal hover:bg-sage-light/60',
					focusRing
				]}>{link.mobileLabel}</a
			>
		{/each}
		<div class="pt-2 px-2">
			<button
				type="button"
				onclick={bookFromMenu}
				class={[
					'w-full py-3.5 rounded-full text-sm font-semibold text-white bg-sage-dark hover:bg-sage-deep transition-colors',
					focusRing
				]}
			>
				{headerCta.mobileLabel}
			</button>
		</div>
	</nav>
</header>
