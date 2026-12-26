<script lang="ts">
	// The inquiry form, rendered once in the layout and opened from any booking
	// button through the shared state in booking.svelte.ts.
	//
	// Submitting posts the request to the site's own inquiry API, which emails
	// it to the coach and, when it can, a short note to the visitor. This component only draws and
	// moves focus: what is typed, the error under each field and the state of
	// a submit live in inquiryForm.svelte.ts, and the request itself is made by
	// inquirySubmit.ts. What the visitor types is held in memory only, never
	// written to storage, a cookie or a page URL, and is forgotten once sent.
	//
	// Validation is the form's own (`novalidate`), not the browser's: the
	// browser's bubbles word the same problem differently in each browser,
	// vanish after a few seconds, show one field at a time and cannot show what
	// the API refuses. Here every message is a sentence from site.ts that stays
	// under its field until the field is edited. `required` stays on the inputs
	// because assistive technology reads it.
	import { tick } from 'svelte';
	import { booking } from '#lib/booking.svelte.ts';
	import { buildInquiryMailto } from '#lib/inquiry.ts';
	import { INQUIRY_LIMITS, type InquiryField } from '#lib/inquiryContract.ts';
	import { inquiryForm as form } from '#lib/inquiryForm.svelte.ts';
	import { bookingForm, getProgram, programs, site } from '#lib/site.ts';

	// Every string shown here comes from `bookingForm` in site.ts.
	const fields = bookingForm.fields;
	const failureCopy = bookingForm.failure;
	const success = bookingForm.success;

	/** The id of each field's control, to label it and to focus it. */
	const controlIds: Record<InquiryField, string> = {
		programId: 'booking-program',
		name: 'booking-name',
		email: 'booking-email',
		preferred: 'booking-preferred',
		goals: 'booking-goals'
	};

	// Contrast (WCAG 2.2 AA), worked out from the hexes in app.css: the border
	// is 5.0:1 on the white field and 4.9:1 on the dialog (3:1 needed for a
	// control's edge, as for the focus ring, which is the same colour), and the
	// placeholder, which carries hint text, is 5.2:1 on white (4.5:1 needed).
	// Labels, helper text and notes (charcoal at 70%) are 5.1:1 on the dialog.
	//
	// While a request is sending the fields turn sage-light to show they are
	// locked: on it charcoal text is 11.9:1, the placeholder 4.9:1 and the
	// border 4.4:1.
	//
	// The error colours are `alert` and `alert-light` in app.css, where their
	// ratios are noted.
	//
	// Field text is 16px, never smaller: iOS Safari zooms the whole page in on
	// a focused field with smaller text and does not zoom back out.
	//
	// Wherever a ring replaces the outline the class is `outline-hidden`, which
	// keeps a transparent outline for Windows' forced-colours mode to paint. A
	// ring is a shadow, and forced colours drop shadows, so removing the
	// outline outright would leave no focus mark there at all.
	const inputBase =
		'w-full px-4 py-3 sm:py-2.5 rounded-2xl border text-base text-charcoal placeholder:text-charcoal/70 focus:outline-hidden focus:ring-2';
	const labelClass = 'block text-xs font-bold uppercase tracking-wider text-charcoal/70 mb-1.5';
	const optionalClass = 'font-medium normal-case tracking-normal';
	// A link inside a sentence is only as tall as its line of text. The
	// invisible `after` box makes it a 44px-tall target for a thumb without
	// moving the text or stretching the focus ring.
	const noteLinkClass =
		"relative font-semibold text-charcoal underline underline-offset-4 decoration-tide-dark hover:text-tide-deep rounded-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-sage-dark after:absolute after:inset-x-0 after:-inset-y-3.5 after:content-['']";
	// Each a 44px-tall target of its own.
	const failureLinkClass =
		'min-h-11 inline-flex items-center text-sm font-semibold text-charcoal underline underline-offset-4 decoration-alert rounded-sm focus:outline-hidden focus-visible:ring-2 focus-visible:ring-alert';

	/** Show the character count once this few characters are left. */
	const COUNTER_WITHIN = 200;
	const countFormat = new Intl.NumberFormat('en-US');

	let dialog = $state<HTMLDialogElement>();
	let formElement = $state<HTMLFormElement>();
	let sentHeading = $state<HTMLHeadingElement>();
	let failureNotice = $state<HTMLDivElement>();
	let submitButton = $state<HTMLButtonElement>();
	/** The element that had focus when the dialog opened (the booking button). */
	let opener: HTMLElement | null = null;
	/** True when the press began on the backdrop, so a text drag cannot close. */
	let pressedBackdrop = false;

	const sending = $derived(form.status === 'sending');
	const failure = $derived(
		form.failure === null
			? null
			: form.failure === 'rate_limited'
				? failureCopy.rateLimited
				: form.failure === 'offline'
					? failureCopy.offline
					: failureCopy.other
	);
	/**
	 * The fallback offered when sending fails: the request as a `mailto:` link,
	 * rebuilt as the visitor edits so it always carries what the form shows.
	 */
	const emailFallback = $derived(
		form.status === 'failed'
			? buildInquiryMailto({
					to: site.email,
					programLabel: getProgram(booking.programId).bookingLabel,
					name: form.name,
					email: form.email,
					preferred: form.preferred,
					goals: form.goals
				})
			: null
	);
	const goalsCounterShown = $derived(form.goals.length >= INQUIRY_LIMITS.goals - COUNTER_WITHIN);
	/** `maxlength` stops the typing without a word; the counter then says why. */
	const goalsFull = $derived(form.goals.length >= INQUIRY_LIMITS.goals);

	/** A control's classes: locked while sending, red-edged while it has an error. */
	function inputClass(field: InquiryField): string {
		const edge = form.errors[field]
			? 'border-alert focus:ring-alert'
			: 'border-sage-dark focus:ring-sage-dark';
		return `${inputBase} ${sending ? 'bg-sage-light' : 'bg-white'} ${edge}`;
	}

	/** The message under a field, or '' when it has no error. */
	function errorText(field: InquiryField): string {
		const reason = form.errors[field];
		return reason ? bookingForm.errors[field][reason] : '';
	}

	/**
	 * `aria-describedby` for a field: its error, if any, then its fixed notes.
	 * The error comes first because it is what the visitor was sent here to fix.
	 */
	function describedBy(field: InquiryField, ...notes: (string | false)[]): string | undefined {
		const ids = notes.filter((id) => id !== false);
		if (form.errors[field]) ids.unshift(`${controlIds[field]}-error`);
		return ids.length > 0 ? ids.join(' ') : undefined;
	}

	/**
	 * Focuses the failure notice and scrolls the form so the notice starts just
	 * under the header. Whatever fits below it shows too: on all but the
	 * shortest screens that is the whole notice and the button to try again.
	 * The form is scrolled by hand because `focus()` alone stops as soon as one
	 * edge of the notice shows.
	 */
	function showFailureNotice(): void {
		if (!failureNotice || !formElement) return;
		failureNotice.focus({ preventScroll: true });
		const fromTop =
			failureNotice.getBoundingClientRect().top - formElement.getBoundingClientRect().top;
		formElement.scrollTop += fromTop - 12;
	}

	/**
	 * Puts focus where the form's state says the visitor should be: the
	 * "received" heading, the failure notice, or the first field with an
	 * error. Moving focus is also how each result is announced, once: the
	 * heading and the notice are described (`aria-describedby`) by the text
	 * that goes with them, and neither is a live region as well, which would
	 * have a screen reader say the same thing twice. Does nothing while the
	 * dialog is closed.
	 */
	async function focusOutcome(): Promise<void> {
		await tick();
		if (!dialog?.open) return;
		if (form.status === 'sent') sentHeading?.focus();
		else if (form.status === 'failed') showFailureNotice();
		else if (form.firstInvalid) document.getElementById(controlIds[form.firstInvalid])?.focus();
	}

	// Keep the native dialog in step with the shared open/close state.
	$effect(() => {
		if (!dialog) return;
		if (booking.isOpen && !dialog.open) {
			opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
			dialog.showModal();
			document.body.style.overflow = 'hidden';
			form.opened();
			// A request that finished while the dialog was closed: show its result
			// as if it had just arrived.
			void focusOutcome();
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
		// A request still on its way carries on; the form keeps its result.
		form.closed();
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

	// Enter in a one-line field submits the form, as it does in any form on
	// the web: nothing here intercepts the key. A form sent early that way is
	// not lost or half-sent. It is validated like any other submit, each
	// problem gets its message and focus lands on the first one.
	async function handleSubmit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		// Enter pressed in a field leaves focus in that field, and a field that
		// is locked while sending says nothing useful to a screen reader. Focus
		// goes to the button, whose label says what is happening. (A click
		// already put it there.)
		const starting = form.status !== 'sending';
		// The form ignores a second submit while one is on its way.
		const settled = form.submit(booking.programId);
		if (starting && form.status === 'sending') submitButton?.focus({ preventScroll: true });
		await settled;
		await focusOutcome();
	}
</script>

<!-- An error is a sentence, in the alert colour, with a mark in front of it:
     never told by colour alone. -->
{#snippet fieldError(field: InquiryField)}
	{#if form.errors[field]}
		<p
			id="{controlIds[field]}-error"
			class="mt-1.5 flex gap-1.5 text-sm font-semibold text-alert leading-snug"
		>
			<svg class="shrink-0 w-4 h-4 mt-0.5" viewBox="0 0 16 16" fill="none" aria-hidden="true">
				<circle cx="8" cy="8" r="7" stroke="currentColor" stroke-width="1.5" />
				<path d="M8 4.5v4.25" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" />
				<circle cx="8" cy="11.25" r="1" fill="currentColor" />
			</svg>
			<span>{errorText(field)}</span>
		</p>
	{/if}
{/snippet}

<!-- The dialog is a column that never outgrows the screen: the header stays
     put and the form or the "received" screen scrolls beneath it. `flex` is
     applied only while open, so the closed dialog keeps `display: none`.

     The dialog itself must never scroll, or the header slides out of sight.
     `overflow-hidden` hides what overflows but still lets a focus move scroll
     to it, so the two scrolling areas below are `relative`: that keeps their
     visually hidden text (`sr-only`, the honeypot) positioned inside them,
     where it scrolls with them and cannot overflow the dialog. -->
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
		class="shrink-0 bg-linear-to-r from-sage-light to-tide-light px-5 py-4 sm:px-6 sm:py-5 [@media(max-height:32rem)]:py-2! border-b border-sage/15 flex items-center justify-between gap-4"
	>
		<!-- The header stays put, so it is kept small where height is scarce: a
		     smaller title on a phone, and on a screen under 32rem tall (a phone
		     on its side) no eyebrow either. -->
		<div class="min-w-0">
			<span
				class="text-[11px] font-bold uppercase tracking-widest text-sage-deep block [@media(max-height:32rem)]:hidden"
			>
				{bookingForm.eyebrow}
			</span>
			<h2
				id="booking-modal-title"
				class="font-serif text-xl sm:text-2xl leading-tight font-bold text-charcoal"
			>
				{bookingForm.heading}
			</h2>
		</div>
		<!-- 44px square: a comfortable target for a thumb. It works while a
		     request is sending too; closing then does not cancel the request. -->
		<button
			type="button"
			aria-label={bookingForm.closeLabel}
			class="shrink-0 w-11 h-11 rounded-full bg-white/80 hover:bg-white text-charcoal flex items-center justify-center transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-sage-dark"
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

	<!-- Always present, so a screen reader hears the text arrive. Only the
	     start of sending is said here; focus announces how it ended. -->
	<p class="sr-only" role="status" aria-live="polite">
		{sending ? bookingForm.sendingStatus : ''}
	</p>

	{#if form.status !== 'sent'}
		<form
			bind:this={formElement}
			novalidate
			aria-busy={sending}
			class="relative flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 sm:px-8 sm:py-6 space-y-4"
			onsubmit={handleSubmit}
		>
			<p class="text-sm text-charcoal/80 bg-tide-light rounded-2xl px-4 py-3">
				{bookingForm.pickTime.question}
				<a href={site.bookingUrl} target="_blank" rel="noopener noreferrer" class={noteLinkClass}>
					{bookingForm.pickTime.linkLabel}
					<span class="sr-only">{bookingForm.newTabNote}</span>
				</a>
			</p>

			<p class="text-xs text-charcoal/70">{bookingForm.requiredNote}</p>

			<div>
				<label for={controlIds.programId} class={labelClass}>{fields.program.label}</label>
				<!-- A select has no read-only state, so it is disabled while sending.
				     `truncate`: a label too long for a narrow phone ends in an
				     ellipsis, not mid-letter; the open list shows each in full. -->
				<select
					id={controlIds.programId}
					name="program"
					disabled={sending}
					aria-invalid={form.errors.programId ? 'true' : undefined}
					aria-describedby={describedBy('programId')}
					bind:value={booking.programId}
					onchange={() => form.clearError('programId')}
					class="{inputClass('programId')} font-semibold truncate disabled:opacity-100"
				>
					{#each programs as program (program.id)}
						<option value={program.id}>{program.bookingLabel}</option>
					{/each}
				</select>
				{@render fieldError('programId')}
			</div>

			<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
				<!-- The * is for the eye and hidden from assistive technology, which
				     reads `required` on the input itself; saying it in the label as
				     well would have it read twice. -->
				<div>
					<label for={controlIds.name} class={labelClass}>
						{fields.name.label}
						<span aria-hidden="true">*</span>
					</label>
					<input
						type="text"
						id={controlIds.name}
						name="name"
						autocomplete="name"
						autocapitalize="words"
						required
						readonly={sending}
						maxlength={INQUIRY_LIMITS.name}
						placeholder={fields.name.placeholder}
						aria-invalid={form.errors.name ? 'true' : undefined}
						aria-describedby={describedBy('name')}
						bind:value={form.name}
						oninput={() => form.clearError('name')}
						class={inputClass('name')}
					/>
					{@render fieldError('name')}
				</div>
				<div>
					<label for={controlIds.email} class={labelClass}>
						{fields.email.label}
						<span aria-hidden="true">*</span>
					</label>
					<input
						type="email"
						id={controlIds.email}
						name="email"
						autocomplete="email"
						inputmode="email"
						autocapitalize="none"
						autocorrect="off"
						spellcheck="false"
						required
						readonly={sending}
						maxlength={INQUIRY_LIMITS.email}
						placeholder={fields.email.placeholder}
						aria-invalid={form.errors.email ? 'true' : undefined}
						aria-describedby={describedBy('email')}
						bind:value={form.email}
						oninput={() => form.clearError('email')}
						class={inputClass('email')}
					/>
					{@render fieldError('email')}
				</div>
			</div>

			<div>
				<label for={controlIds.preferred} class={labelClass}>
					{fields.date.label}
					<span class={optionalClass}>({bookingForm.optionalLabel})</span>
				</label>
				<input
					type="text"
					id={controlIds.preferred}
					name="preferred"
					autocomplete="off"
					autocapitalize="sentences"
					readonly={sending}
					maxlength={INQUIRY_LIMITS.preferred}
					placeholder={fields.date.placeholder}
					aria-invalid={form.errors.preferred ? 'true' : undefined}
					aria-describedby={describedBy('preferred')}
					bind:value={form.preferred}
					oninput={() => form.clearError('preferred')}
					class={inputClass('preferred')}
				/>
				{@render fieldError('preferred')}
			</div>

			<div>
				<label for={controlIds.goals} class={labelClass}>
					{fields.goals.label}
					<span class={optionalClass}>({bookingForm.optionalLabel})</span>
				</label>
				<!-- Before the field, not after it: what to leave out should be read
				     before anything is typed. -->
				<p id="booking-goals-help" class="mb-2 text-xs text-charcoal/70 leading-relaxed">
					{fields.goals.helper}
				</p>
				<textarea
					id={controlIds.goals}
					name="goals"
					rows="3"
					autocomplete="off"
					autocapitalize="sentences"
					readonly={sending}
					maxlength={INQUIRY_LIMITS.goals}
					placeholder={fields.goals.placeholder}
					aria-invalid={form.errors.goals ? 'true' : undefined}
					aria-describedby={describedBy(
						'goals',
						'booking-goals-help',
						goalsCounterShown && 'booking-goals-count'
					)}
					bind:value={form.goals}
					oninput={() => form.clearError('goals')}
					class="{inputClass('goals')} block"
				></textarea>
				{@render fieldError('goals')}
				<!-- Quiet until the limit is near, plain once it is reached. Not a live
				     region: read with the field's description, not on every keystroke. -->
				{#if goalsCounterShown}
					<p
						id="booking-goals-count"
						class="mt-1.5 text-xs text-right {goalsFull
							? 'font-semibold text-charcoal'
							: 'text-charcoal/70'}"
					>
						{countFormat.format(form.goals.length)}{fields.goals.counter.of}{countFormat.format(
							INQUIRY_LIMITS.goals
						)}{fields.goals.counter.after}{goalsFull ? fields.goals.counter.atLimit : ''}
					</p>
				{/if}
			</div>

			<!-- The honeypot: a field only automated submissions fill. It is moved
			     off-screen, not `display: none` (which the simplest bots skip), and
			     kept from keyboards and screen readers.

			     A person can still fill it without knowing: a browser or password
			     manager filling in the form for them. The API would then drop a
			     real request in silence, so everything here discourages that. The
			     request names this value `website`, but the input does not (its
			     value reaches the request through the form's state, not its
			     `name`), its label names nothing a contact card holds, and it
			     carries the opt-out attribute each of the common password managers
			     reads (1Password, LastPass, Bitwarden, Dashlane). None of that is
			     a guarantee: a tool that fills every text input would still fill
			     this one. -->
			<div aria-hidden="true" class="absolute -left-[9999px] top-0 w-px h-px overflow-hidden">
				<label for="booking-extra">{fields.website.label}</label>
				<input
					type="text"
					id="booking-extra"
					name="booking-extra"
					tabindex="-1"
					autocomplete="off"
					data-1p-ignore
					data-lpignore="true"
					data-bwignore
					data-form-type="other"
					bind:value={form.website}
				/>
			</div>

			{#if failure}
				<!-- Focus moves here when a submit fails. As a named group it is read
				     out once, title then text, and the ways forward are the next
				     things reached. Not `role="alert"` as well: with the focus move
				     that would be read twice. -->
				<div
					bind:this={failureNotice}
					role="group"
					aria-labelledby="booking-failure-title"
					aria-describedby="booking-failure-body"
					tabindex="-1"
					class="rounded-2xl border border-alert bg-alert-light px-4 py-3 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-alert"
				>
					<p id="booking-failure-title" class="text-sm font-bold text-alert">{failure.title}</p>
					<p id="booking-failure-body" class="mt-1 text-sm text-charcoal leading-relaxed">
						{failure.body}
					</p>
					{#if emailFallback}
						<!-- Real links, so the email link behaves as the visitor's browser
						     expects: `target="_blank"` keeps this page (and the form) in
						     place when a web mail handler takes the `mailto:` (Gmail in
						     Chrome), where a plain link would replace this tab.
						     Trade-offs: Chrome closes the new tab again when a desktop app
						     takes the link; Firefox and Safari may leave an empty tab
						     behind in that case, and Firefox ignores the target for a web
						     mail handler and loads it in this tab (Mozilla bug 646552). -->
						<div class="flex flex-wrap gap-x-5">
							<a href={emailFallback.url} target="_blank" rel="noopener" class={failureLinkClass}>
								{failureCopy.emailLabel}
							</a>
							<a
								href={site.bookingUrl}
								target="_blank"
								rel="noopener noreferrer"
								class={failureLinkClass}
							>
								{failureCopy.bookingLabel}
								<span class="sr-only">&nbsp;{bookingForm.newTabNote}</span>
							</a>
						</div>
						<p class="text-xs text-charcoal/80 leading-relaxed">{failureCopy.emailNote}</p>
						{#if emailFallback.truncated}
							<p class="mt-1 text-xs text-charcoal/80 leading-relaxed">
								{failureCopy.emailTruncatedNote}
							</p>
						{/if}
					{/if}
				</div>
			{/if}

			<!-- While sending, the button is `aria-disabled`, not `disabled`: a
			     disabled button drops keyboard focus to the top of the page. The
			     form state itself refuses the second submit, so Enter and Space on
			     it do nothing then. White on sage-dark is
			     5.0:1 in both states; the label changes, so the spinner (still
			     under reduced motion) is decoration only. -->
			<button
				bind:this={submitButton}
				type="submit"
				aria-disabled={sending}
				class="w-full py-4 rounded-full bg-sage-dark text-white font-semibold text-base shadow-card transition-all inline-flex items-center justify-center gap-2.5 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-sage-deep {sending
					? 'cursor-progress'
					: 'hover:bg-sage-deep'}"
			>
				{#if sending}
					<span
						aria-hidden="true"
						class="w-4 h-4 rounded-full border-2 border-white/40 border-t-white animate-spin motion-reduce:animate-none"
					></span>
					{bookingForm.sendingLabel}
				{:else if form.status === 'failed'}
					{bookingForm.retryLabel}
				{:else}
					{bookingForm.submitLabel}
				{/if}
			</button>
			<p class="text-xs text-charcoal/70 leading-relaxed text-center">
				{bookingForm.submitNote.before}<a
					href="/privacy/"
					target="_blank"
					rel="noopener"
					class={noteLinkClass}
					>{bookingForm.submitNote.linkLabel}<span class="sr-only">
						{bookingForm.newTabNote}</span
					></a
				>{bookingForm.submitNote.after}
			</p>
		</form>
	{:else if form.receipt}
		<div
			class="relative flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 sm:p-8 text-center space-y-4"
		>
			<div
				class="w-16 h-16 rounded-full bg-sage-light text-sage-dark mx-auto flex items-center justify-center"
			>
				<svg class="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
					<path
						stroke-linecap="round"
						stroke-linejoin="round"
						stroke-width="2"
						d="M5 12.5l4.5 4.5L19 7.5"
					/>
				</svg>
			</div>
			<!-- Focus lands here, and the sentences below are its description, so
			     the whole outcome is read out and not the heading alone. -->
			<h3
				bind:this={sentHeading}
				tabindex="-1"
				aria-describedby={form.receipt.confirmation === 'sent'
					? 'booking-sent-body booking-sent-note'
					: 'booking-sent-body'}
				class="font-serif text-3xl font-bold text-charcoal focus:outline-hidden"
			>
				{success.heading}
			</h3>
			<p id="booking-sent-body" class="text-sm text-charcoal/80 leading-relaxed max-w-md mx-auto">
				{success.body.before}<strong class="font-semibold text-charcoal"
					>{getProgram(form.receipt.programId).name}</strong
				>{success.body.after}
			</p>
			<!-- Only when the note was accepted for sending: never promise an email
			     that is not on its way. Without it the screen is complete as it
			     stands; the API leaving the note out is an ordinary outcome.
			     `wrap-anywhere` breaks a long address only when it has to, where
			     `break-all` split short ones mid-word. -->
			{#if form.receipt.confirmation === 'sent'}
				<p id="booking-sent-note" class="text-sm text-charcoal/80 leading-relaxed max-w-md mx-auto">
					{success.noteSent.before}<strong class="font-semibold text-charcoal wrap-anywhere"
						>{form.receipt.email}</strong
					>{success.noteSent.after}
				</p>
			{/if}
			<p class="text-sm text-charcoal/80 bg-tide-light rounded-2xl px-4 py-3">
				{success.pickTime.question}
				<a href={site.bookingUrl} target="_blank" rel="noopener noreferrer" class={noteLinkClass}>
					{success.pickTime.linkLabel}
					<span class="sr-only">{bookingForm.newTabNote}</span>
				</a>
			</p>
			<div class="pt-1">
				<button
					type="button"
					class="px-8 py-3 rounded-full bg-tide-light hover:bg-tide-soft text-charcoal font-semibold text-sm transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-tide-dark"
					onclick={closeDialog}
				>
					{success.returnLabel}
				</button>
			</div>
		</div>
	{/if}
</dialog>
