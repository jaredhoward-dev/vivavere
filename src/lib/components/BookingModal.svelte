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

	// Every string shown here comes from `bookingForm` in site.ts.
	const fields = bookingForm.fields;
	const confirmation = bookingForm.confirmation;
	// Contrast (WCAG 2.2 AA), worked out from the hexes in app.css: the border
	// is 5.0:1 on the white field and 4.9:1 on the dialog (3:1 needed for a
	// control's edge, as for the focus ring, which is the same colour), and the
	// placeholder, which carries hint text, is 5.2:1 on white (4.5:1 needed).
	const inputClass =
		'w-full px-4 py-3 rounded-2xl bg-white border border-sage-dark text-sm text-charcoal placeholder:text-charcoal/70 focus:outline-none focus:ring-2 focus:ring-sage-dark';
	const labelClass = 'block text-xs font-bold uppercase tracking-wider text-charcoal/70 mb-1.5';

	let dialog = $state<HTMLDialogElement>();
	let sentHeading = $state<HTMLHeadingElement>();
	let nameInput = $state<HTMLInputElement>();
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
	/** True when the last submit had to shorten the note to fit the link. */
	let truncated = $state(false);

	// `required` accepts a name of only spaces; this does not. An empty name
	// keeps the browser's own "fill out this field" message.
	$effect(() => {
		nameInput?.setCustomValidity(name && !name.trim() ? fields.name.blankError : '');
	});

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
			truncated = false;
		}
		if (opener?.isConnected) opener.focus();
		opener = null;
	}

	function closeDialog(): void {
		dialog?.close();
	}

	/** True when the pointer is outside the dialog's box, so on the backdrop. */
	function onBackdrop(event: MouseEvent): boolean {
		// A press on the backdrop targets the dialog itself. The box test is
		// there as well so a press on anything inside (padding, a scrollbar) can
		// never count, whichever element the browser reports for it.
		if (!dialog || event.target !== dialog) return false;
		const box = dialog.getBoundingClientRect();
		return (
			event.clientX < box.left ||
			event.clientX > box.right ||
			event.clientY < box.top ||
			event.clientY > box.bottom
		);
	}

	/**
	 * Hands a `mailto:` to the visitor's email app without leaving this page.
	 *
	 * `location.href = mailto` replaces this tab with the compose page when a
	 * web mail handler is registered (Gmail in Chrome), so the visitor would
	 * never see the "press send" screen. A click on a real link with
	 * `target="_blank"` puts that compose page in a new tab instead, and a
	 * desktop mail app opens as before. It must run inside the submit event,
	 * before any `await`, or the popup blocker stops it.
	 *
	 * Trade-offs: Chrome closes the new tab again when a desktop app takes
	 * the link; Firefox and Safari may leave an empty tab behind in that case,
	 * and Firefox ignores the target for a web mail handler and still loads
	 * it in this tab (Mozilla bug 646552), which is no worse than before.
	 * `window.open(url, '_blank', 'noopener')` has the same trade-offs.
	 */
	function openEmailApp(url: string): void {
		if (!dialog) return;
		const link = document.createElement('a');
		link.href = url;
		link.target = '_blank';
		link.rel = 'noopener';
		link.hidden = true;
		// Inside the dialog: the rest of the page is inert while it is open.
		dialog.append(link);
		link.click();
		link.remove();
	}

	async function handleSubmit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		const inquiry = buildInquiryMailto({
			to: site.email,
			programLabel: getProgram(booking.programId).bookingLabel,
			name: name.trim(),
			email: email.trim(),
			preferred: preferred.trim(),
			goals: goals.trim()
		});
		truncated = inquiry.truncated;
		mailto = inquiry.url;
		openEmailApp(inquiry.url);
		// Move focus to the new screen's heading so it is announced.
		await tick();
		sentHeading?.focus();
	}

	async function backToForm(): Promise<void> {
		mailto = '';
		// The button that had focus is gone: without this, focus falls to <body>.
		await tick();
		nameInput?.focus();
	}
</script>

<!-- The dialog is a column that never outgrows the screen: the header stays
     put and the form or the "press send" screen scrolls beneath it. `flex` is
     applied only while open, so the closed dialog keeps `display: none`. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
	bind:this={dialog}
	id="booking-modal"
	aria-labelledby="booking-modal-title"
	class="m-auto w-[calc(100%-2rem)] max-w-lg max-h-[calc(100dvh-2rem)] overflow-hidden open:flex flex-col p-0 bg-alabaster text-charcoal rounded-4xl border border-sage-light shadow-2xl open:animate-fade-in backdrop:bg-charcoal/50 backdrop:backdrop-blur-xs"
	onclose={handleClose}
	onpointerdown={(event) => (pressedBackdrop = onBackdrop(event))}
	onclick={(event) => {
		// Close only when the press both began and ended on the backdrop.
		// Escape is handled natively.
		if (pressedBackdrop && onBackdrop(event)) closeDialog();
		pressedBackdrop = false;
	}}
>
	<div
		class="shrink-0 bg-linear-to-r from-sage-light to-tide-light px-6 py-5 border-b border-sage/15 flex items-center justify-between gap-4"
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
		<form
			class="flex-1 min-h-0 overflow-y-auto overscroll-contain p-6 sm:p-8 space-y-4"
			onsubmit={handleSubmit}
		>
			<p class="text-sm text-charcoal/80 bg-tide-light rounded-2xl px-4 py-3">
				{bookingForm.pickTime.question}
				<a
					href={site.bookingUrl}
					target="_blank"
					rel="noopener noreferrer"
					class="font-semibold text-charcoal underline underline-offset-4 decoration-tide-dark hover:text-tide-deep"
				>
					{bookingForm.pickTime.linkLabel}
					<span class="sr-only">{bookingForm.newTabNote}</span>
				</a>
			</p>

			<p class="text-xs text-charcoal/70">{bookingForm.requiredNote}</p>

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
						<span class="sr-only">({bookingForm.requiredLabel})</span>
					</label>
					<input
						type="text"
						id="booking-name"
						name="name"
						autocomplete="name"
						required
						maxlength="100"
						placeholder={fields.name.placeholder}
						bind:this={nameInput}
						bind:value={name}
						class={inputClass}
					/>
				</div>
				<div>
					<label for="booking-email" class={labelClass}>
						{fields.email.label}
						<span aria-hidden="true">*</span>
						<span class="sr-only">({bookingForm.requiredLabel})</span>
					</label>
					<input
						type="email"
						id="booking-email"
						name="email"
						autocomplete="email"
						required
						maxlength="254"
						placeholder={fields.email.placeholder}
						bind:value={email}
						class={inputClass}
					/>
				</div>
			</div>

			<div>
				<label for="booking-preferred" class={labelClass}>
					{fields.date.label}
					<span class="font-medium normal-case tracking-normal">({bookingForm.optionalLabel})</span>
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
					<span class="font-medium normal-case tracking-normal">({bookingForm.optionalLabel})</span>
				</label>
				<textarea
					id="booking-goals"
					name="goals"
					rows="3"
					autocomplete="off"
					maxlength="1200"
					placeholder={fields.goals.placeholder}
					aria-describedby="booking-goals-help"
					bind:value={goals}
					class={inputClass}
				></textarea>
				<p id="booking-goals-help" class="mt-1.5 text-xs text-charcoal/70 leading-relaxed">
					{fields.goals.helper}
				</p>
			</div>

			<button
				type="submit"
				class="w-full py-4 rounded-full bg-sage-dark hover:bg-sage-deep text-white font-semibold text-sm shadow-card transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-sage-deep"
			>
				{bookingForm.submitLabel}
			</button>
			<p class="text-xs text-charcoal/70 leading-relaxed text-center">{bookingForm.submitNote}</p>
		</form>
	{:else}
		<div class="flex-1 min-h-0 overflow-y-auto overscroll-contain p-8 text-center space-y-4">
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
				{confirmation.heading}
			</h3>
			<p class="text-sm text-charcoal/80 leading-relaxed max-w-md mx-auto">{confirmation.body}</p>
			{#if truncated}
				<p class="text-sm text-charcoal/80 leading-relaxed max-w-md mx-auto">
					{confirmation.truncatedNote}
				</p>
			{/if}
			<p class="text-sm text-charcoal/80 leading-relaxed max-w-md mx-auto">
				{confirmation.fallback.before}<a
					href={mailto}
					target="_blank"
					rel="noopener"
					class="font-semibold text-charcoal underline underline-offset-4 decoration-sage-dark select-all break-words"
					>{site.email}</a
				>{confirmation.fallback.between}<a
					href={site.bookingUrl}
					target="_blank"
					rel="noopener noreferrer"
					class="font-semibold text-charcoal underline underline-offset-4 decoration-tide-dark"
					>{confirmation.fallback.linkLabel}<span class="sr-only"> {bookingForm.newTabNote}</span></a
				>{confirmation.fallback.after}
			</p>
			<div class="pt-3 flex flex-col sm:flex-row items-center justify-center gap-3">
				<button
					type="button"
					class="px-8 py-3 rounded-full bg-tide-light hover:bg-tide-soft text-charcoal font-semibold text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tide-dark"
					onclick={closeDialog}
				>
					{confirmation.returnLabel}
				</button>
				<button
					type="button"
					class="px-4 py-3 text-sm font-semibold text-charcoal underline underline-offset-4 decoration-sage-dark focus:outline-none focus-visible:ring-2 focus-visible:ring-sage-dark rounded-full"
					onclick={backToForm}
				>
					{confirmation.editLabel}
				</button>
			</div>
		</div>
	{/if}
</dialog>
