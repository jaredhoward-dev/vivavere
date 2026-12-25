<script lang="ts">
	// The inquiry form, rendered once in the layout and opened from any booking
	// button through the shared state in booking.svelte.ts.
	//
	// The site is static: there is no server to receive a form. Submitting
	// builds a `mailto:` link (inquiry.ts) and hands it to the visitor's own
	// email app, and the confirmation says exactly that. What the visitor types
	// lives only in this component's memory until they send that email: it is
	// never written to storage, a cookie or a page URL.
	import { tick } from 'svelte';
	import { booking } from '#lib/booking.svelte.ts';
	import { buildInquiryMailto } from '#lib/inquiry.ts';
	import { bookingForm, getProgram, programs, site } from '#lib/site.ts';

	// Business copy that is not in site.ts yet (the coordinator moves it there).
	const copy = {
		namePlaceholder: 'Your name',
		emailPlaceholder: 'you@example.com',
		requiredNote: 'Fields marked * are required.',
		requiredLabel: 'required',
		optionalLabel: 'optional',
		pickTimeQuestion: 'Prefer to pick a time now?',
		pickTimeLink: 'Open my booking page',
		newTabNote: '(opens in a new tab)',
		submitLabel: 'Open My Email App to Send',
		submitNote:
			'This form opens your own email app with your request written out. Nothing is sent until you press send there, and this site stores nothing you type here.',
		sentHeading: 'One More Step: Press Send',
		sentBody:
			'Your email app should have opened with your request ready to go. It has not been sent yet: press send in your email app and it will reach me.',
		sentFallbackBefore: 'If no email app opened, write to me at ',
		sentFallbackBetween: ' or ',
		sentFallbackLink: 'pick a time on my booking page',
		sentFallbackAfter: '.',
		editLabel: 'Back to the form'
	} as const;

	const fields = bookingForm.fields;
	const inputClass =
		'w-full px-4 py-3 rounded-2xl bg-white border border-sage/30 text-sm text-charcoal focus:outline-none focus:ring-2 focus:ring-sage';
	const labelClass = 'block text-xs font-bold uppercase tracking-wider text-charcoal/70 mb-1.5';

	let dialog = $state<HTMLDialogElement>();
	let sentHeading = $state<HTMLHeadingElement>();
	/** The element that had focus when the dialog opened (the booking button). */
	let opener: HTMLElement | null = null;
	/** True when the press began on the backdrop, so a text drag cannot close. */
	let pressedBackdrop = false;

	let name = $state('');
	let email = $state('');
	let preferred = $state('');
	let goals = $state('');
	/** The mailto built by the last submit; empty while the form is showing. */
	let mailto = $state('');

	// Keep the native dialog in step with the shared open/close state.
	$effect(() => {
		if (!dialog) return;
		if (booking.isOpen && !dialog.open) {
			opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
			dialog.showModal();
			document.body.style.overflow = 'hidden';
		} else if (!booking.isOpen && dialog.open) {
			dialog.close();
		}
	});

	// Never leave the page scroll-locked if the component goes away while open.
	$effect(() => () => {
		document.body.style.overflow = '';
	});

	/** Runs for every way the dialog closes: button, backdrop, Escape. */
	function handleClose(): void {
		document.body.style.overflow = '';
		booking.close();
		if (mailto) {
			// The request was handed to the email app: forget what was typed.
			name = email = preferred = goals = mailto = '';
		}
		if (opener?.isConnected) opener.focus();
		opener = null;
	}

	function closeDialog(): void {
		dialog?.close();
	}

	async function handleSubmit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		mailto = buildInquiryMailto({
			to: site.email,
			programLabel: getProgram(booking.programId).bookingLabel,
			name,
			email,
			preferred,
			goals
		});
		// Hands the request to the visitor's email app. The page itself stays.
		window.location.href = mailto;
		await tick();
		sentHeading?.focus();
	}

	function backToForm(): void {
		mailto = '';
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
	bind:this={dialog}
	id="booking-modal"
	aria-labelledby="booking-modal-title"
	class="m-auto w-[calc(100%-2rem)] max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain p-0 bg-alabaster text-charcoal rounded-4xl border border-sage-light shadow-2xl open:animate-fade-in backdrop:bg-charcoal/50 backdrop:backdrop-blur-xs"
	onclose={handleClose}
	onpointerdown={(event) => (pressedBackdrop = event.target === dialog)}
	onclick={(event) => {
		// The dialog has no padding, so a click whose target is the dialog
		// itself landed on the backdrop. Escape is handled natively.
		if (pressedBackdrop && event.target === dialog) closeDialog();
		pressedBackdrop = false;
	}}
>
	<div
		class="bg-linear-to-r from-sage-light to-tide-light px-6 py-5 border-b border-sage/15 flex items-center justify-between gap-4"
	>
		<div>
			<span class="text-[11px] font-bold uppercase tracking-widest text-sage-deep block">
				{bookingForm.eyebrow}
			</span>
			<h2 id="booking-modal-title" class="font-serif text-2xl font-bold text-charcoal">
				{bookingForm.heading}
			</h2>
		</div>
		<button
			type="button"
			aria-label={bookingForm.closeLabel}
			class="shrink-0 w-9 h-9 rounded-full bg-white/80 hover:bg-white text-charcoal flex items-center justify-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-sage-dark"
			onclick={closeDialog}
		>
			<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
				<path
					stroke-linecap="round"
					stroke-linejoin="round"
					stroke-width="2"
					d="M6 18L18 6M6 6l12 12"
				/>
			</svg>
		</button>
	</div>

	{#if !mailto}
		<form class="p-6 sm:p-8 space-y-4" onsubmit={handleSubmit}>
			<p class="text-sm text-charcoal/80 bg-tide-light rounded-2xl px-4 py-3">
				{copy.pickTimeQuestion}
				<a
					href={site.bookingUrl}
					target="_blank"
					rel="noopener noreferrer"
					class="font-semibold text-charcoal underline underline-offset-4 decoration-tide-dark hover:text-tide-dark"
				>
					{copy.pickTimeLink}
					<span class="sr-only">{copy.newTabNote}</span>
				</a>
			</p>

			<p class="text-xs text-charcoal/70">{copy.requiredNote}</p>

			<div>
				<label for="booking-program" class={labelClass}>{fields.program.label}</label>
				<select
					id="booking-program"
					name="program"
					bind:value={booking.programId}
					class="{inputClass} font-semibold"
				>
					{#each programs as program (program.id)}
						<option value={program.id}>{program.bookingLabel}</option>
					{/each}
				</select>
			</div>

			<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
				<div>
					<label for="booking-name" class={labelClass}>
						{fields.name.label}
						<span aria-hidden="true">*</span>
						<span class="sr-only">({copy.requiredLabel})</span>
					</label>
					<input
						type="text"
						id="booking-name"
						name="name"
						autocomplete="name"
						required
						maxlength="100"
						placeholder={copy.namePlaceholder}
						bind:value={name}
						class={inputClass}
					/>
				</div>
				<div>
					<label for="booking-email" class={labelClass}>
						{fields.email.label}
						<span aria-hidden="true">*</span>
						<span class="sr-only">({copy.requiredLabel})</span>
					</label>
					<input
						type="email"
						id="booking-email"
						name="email"
						autocomplete="email"
						required
						maxlength="254"
						placeholder={copy.emailPlaceholder}
						bind:value={email}
						class={inputClass}
					/>
				</div>
			</div>

			<div>
				<label for="booking-preferred" class={labelClass}>
					{fields.date.label}
					<span class="font-medium normal-case tracking-normal">({copy.optionalLabel})</span>
				</label>
				<input
					type="text"
					id="booking-preferred"
					name="preferred"
					autocomplete="off"
					maxlength="200"
					placeholder={fields.date.placeholder}
					bind:value={preferred}
					class={inputClass}
				/>
			</div>

			<div>
				<label for="booking-goals" class={labelClass}>
					{fields.goals.label}
					<span class="font-medium normal-case tracking-normal">({copy.optionalLabel})</span>
				</label>
				<textarea
					id="booking-goals"
					name="goals"
					rows="3"
					autocomplete="off"
					maxlength="1200"
					placeholder={fields.goals.placeholder}
					bind:value={goals}
					class={inputClass}
				></textarea>
			</div>

			<button
				type="submit"
				class="w-full py-4 rounded-full bg-sage-dark hover:bg-sage-deep text-white font-semibold text-sm shadow-card transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-sage-deep"
			>
				{copy.submitLabel}
			</button>
			<p class="text-xs text-charcoal/70 leading-relaxed text-center">{copy.submitNote}</p>
		</form>
	{:else}
		<div class="p-8 text-center space-y-4">
			<div
				class="w-16 h-16 rounded-full bg-sage-light text-sage-dark mx-auto flex items-center justify-center"
			>
				<svg
					class="w-8 h-8"
					fill="none"
					stroke="currentColor"
					viewBox="0 0 24 24"
					aria-hidden="true"
				>
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="1.8"
						d="M3 8l9 6 9-6M5 6h14a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2z"
					/>
				</svg>
			</div>
			<h3
				bind:this={sentHeading}
				tabindex="-1"
				class="font-serif text-3xl font-bold text-charcoal focus:outline-none"
			>
				{copy.sentHeading}
			</h3>
			<p class="text-sm text-charcoal/80 leading-relaxed max-w-md mx-auto">{copy.sentBody}</p>
			<p class="text-sm text-charcoal/80 leading-relaxed max-w-md mx-auto">
				{copy.sentFallbackBefore}<a
					href={mailto}
					class="font-semibold text-charcoal underline underline-offset-4 decoration-sage-dark select-all break-all"
					>{site.email}</a
				>{copy.sentFallbackBetween}<a
					href={site.bookingUrl}
					target="_blank"
					rel="noopener noreferrer"
					class="font-semibold text-charcoal underline underline-offset-4 decoration-tide-dark"
					>{copy.sentFallbackLink}<span class="sr-only"> {copy.newTabNote}</span></a
				>{copy.sentFallbackAfter}
			</p>
			<div class="pt-3 flex flex-col sm:flex-row items-center justify-center gap-3">
				<button
					type="button"
					class="px-8 py-3 rounded-full bg-tide-light hover:bg-tide-soft text-charcoal font-semibold text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tide-dark"
					onclick={closeDialog}
				>
					{bookingForm.confirmation.returnLabel}
				</button>
				<button
					type="button"
					class="px-4 py-3 text-sm font-semibold text-charcoal underline underline-offset-4 decoration-sage-dark focus:outline-none focus-visible:ring-2 focus-visible:ring-sage-dark rounded-full"
					onclick={backToForm}
				>
					{copy.editLabel}
				</button>
			</div>
		</div>
	{/if}
</dialog>
