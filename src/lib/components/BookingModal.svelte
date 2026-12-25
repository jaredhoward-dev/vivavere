<script lang="ts">
	// The inquiry form, rendered once in the layout and opened from any booking
	// button through the shared state in booking.svelte.ts.
	//
	// Submitting posts the request to the site's own inquiry API, which emails
	// it to the coach and a copy to the visitor. This component only draws and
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
	//
	// While a request is sending the fields turn sage-light to show they are
	// locked: on it charcoal text is 11.9:1, the placeholder 4.9:1 and the
	// border 4.4:1.
	//
	// The error red, #a3271f, is not a theme colour because nothing else on the
	// site reports an error. As text it is 7.1:1 on the dialog and 6.6:1 on the
	// failure notice's #fdf1ef (4.5:1 needed); as a field's border or the
	// notice's edge it is 7.3:1 on white and 7.1:1 on the dialog (3:1 needed).
	// Charcoal body text on the notice is 12.4:1, and 6.8:1 at 80%.
	const inputBase =
		'w-full px-4 py-3 rounded-2xl border text-sm text-charcoal placeholder:text-charcoal/70 focus:outline-none focus:ring-2';
	const labelClass = 'block text-xs font-bold uppercase tracking-wider text-charcoal/70 mb-1.5';
	const errorClass = 'mt-1.5 text-sm font-semibold text-[#a3271f] leading-snug';
	const noteLinkClass =
		'font-semibold text-charcoal underline underline-offset-4 decoration-tide-dark hover:text-tide-deep';

	/** Show the character count once this few characters are left. */
	const COUNTER_WITHIN = 200;
	const countFormat = new Intl.NumberFormat('en-US');

	let dialog = $state<HTMLDialogElement>();
	let formElement = $state<HTMLFormElement>();
	let sentHeading = $state<HTMLHeadingElement>();
	let failureNotice = $state<HTMLDivElement>();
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

	/** A control's classes: locked while sending, red-edged while it has an error. */
	function inputClass(field: InquiryField): string {
		const edge = form.errors[field]
			? 'border-[#a3271f] focus:ring-[#a3271f]'
			: 'border-sage-dark focus:ring-sage-dark';
		return `${inputBase} ${sending ? 'bg-sage-light' : 'bg-white'} ${edge}`;
	}

	/** The message under a field, or '' when it has no error. */
	function errorText(field: InquiryField): string {
		const reason = form.errors[field];
		return reason ? bookingForm.errors[field][reason] : '';
	}

	/** `aria-describedby` for a field: its fixed notes, then its error if any. */
	function describedBy(field: InquiryField, ...notes: (string | false)[]): string | undefined {
		const ids = notes.filter((id) => id !== false);
		if (form.errors[field]) ids.push(`${controlIds[field]}-error`);
		return ids.length > 0 ? ids.join(' ') : undefined;
	}

	/**
	 * Focuses the failure notice and scrolls the form so the notice sits in the
	 * middle of it (or starts at its top, when the notice is the taller), with
	 * its text and links in view. The form is scrolled by hand: `focus()` alone
	 * stops as soon as one edge shows, and `scrollIntoView` also scrolls the
	 * dialog itself, which slides the fixed header out of sight.
	 */
	function showFailureNotice(): void {
		if (!failureNotice || !formElement) return;
		failureNotice.focus({ preventScroll: true });
		const notice = failureNotice.getBoundingClientRect();
		const view = formElement.getBoundingClientRect();
		const fromTop = notice.top - view.top;
		formElement.scrollTop += fromTop - Math.max(0, (view.height - notice.height) / 2);
	}

	/**
	 * Puts focus where the form's state says the visitor should be: the
	 * "received" heading, the failure notice, or the first field with an
	 * error, so each is announced. Does nothing while the dialog is closed.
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

	/**
	 * Enter in a one-line field moves to the next field instead of submitting.
	 * A phone keyboard's Enter key is labelled "next" here (`enterkeyhint`), and
	 * a half-filled form sent by a stray Enter only earns the visitor a set of
	 * error messages. The submit button is the one way to send.
	 */
	function nextOnEnter(event: KeyboardEvent, next: InquiryField): void {
		// Enter that confirms an input-method composition is not a field change.
		if (event.key !== 'Enter' || event.isComposing) return;
		event.preventDefault();
		document.getElementById(controlIds[next])?.focus();
	}

	async function handleSubmit(event: SubmitEvent): Promise<void> {
		event.preventDefault();
		// The form ignores a second submit while one is on its way.
		await form.submit(booking.programId);
		await focusOutcome();
	}
</script>

{#snippet fieldError(field: InquiryField)}
	{#if form.errors[field]}
		<p id="{controlIds[field]}-error" class={errorClass}>{errorText(field)}</p>
	{/if}
{/snippet}

<!-- The dialog is a column that never outgrows the screen: the header stays
     put and the form or the "received" screen scrolls beneath it. `flex` is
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
		<!-- 44px square: a comfortable target for a thumb. It works while a
		     request is sending too; closing then does not cancel the request. -->
		<button
			type="button"
			aria-label={bookingForm.closeLabel}
			class="shrink-0 w-11 h-11 rounded-full bg-white/80 hover:bg-white text-charcoal flex items-center justify-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-sage-dark"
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

	<!-- Always present, so a screen reader hears the text arrive. -->
	<p class="sr-only" role="status" aria-live="polite">
		{sending ? bookingForm.sendingStatus : ''}
	</p>

	{#if form.status !== 'sent'}
		<form
			bind:this={formElement}
			novalidate
			aria-busy={sending}
			class="flex-1 min-h-0 overflow-y-auto overscroll-contain p-6 sm:p-8 space-y-4"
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
				<!-- A select has no read-only state, so it is disabled while sending. -->
				<select
					id={controlIds.programId}
					name="program"
					disabled={sending}
					aria-invalid={form.errors.programId ? 'true' : undefined}
					aria-describedby={describedBy('programId')}
					bind:value={booking.programId}
					onchange={() => form.clearError('programId')}
					class="{inputClass('programId')} font-semibold disabled:opacity-100"
				>
					{#each programs as program (program.id)}
						<option value={program.id}>{program.bookingLabel}</option>
					{/each}
				</select>
				{@render fieldError('programId')}
			</div>

			<div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
				<div>
					<label for={controlIds.name} class={labelClass}>
						{fields.name.label}
						<span aria-hidden="true">*</span>
						<span class="sr-only">({bookingForm.requiredLabel})</span>
					</label>
					<input
						type="text"
						id={controlIds.name}
						name="name"
						autocomplete="name"
						autocapitalize="words"
						enterkeyhint="next"
						required
						readonly={sending}
						maxlength={INQUIRY_LIMITS.name}
						placeholder={fields.name.placeholder}
						aria-invalid={form.errors.name ? 'true' : undefined}
						aria-describedby={describedBy('name')}
						bind:value={form.name}
						oninput={() => form.clearError('name')}
						onkeydown={(event) => nextOnEnter(event, 'email')}
						class={inputClass('name')}
					/>
					{@render fieldError('name')}
				</div>
				<div>
					<label for={controlIds.email} class={labelClass}>
						{fields.email.label}
						<span aria-hidden="true">*</span>
						<span class="sr-only">({bookingForm.requiredLabel})</span>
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
						enterkeyhint="next"
						required
						readonly={sending}
						maxlength={INQUIRY_LIMITS.email}
						placeholder={fields.email.placeholder}
						aria-invalid={form.errors.email ? 'true' : undefined}
						aria-describedby={describedBy('email')}
						bind:value={form.email}
						oninput={() => form.clearError('email')}
						onkeydown={(event) => nextOnEnter(event, 'preferred')}
						class={inputClass('email')}
					/>
					{@render fieldError('email')}
				</div>
			</div>

			<div>
				<label for={controlIds.preferred} class={labelClass}>
					{fields.date.label}
					<span class="font-medium normal-case tracking-normal">({bookingForm.optionalLabel})</span>
				</label>
				<input
					type="text"
					id={controlIds.preferred}
					name="preferred"
					autocomplete="off"
					autocapitalize="sentences"
					enterkeyhint="next"
					readonly={sending}
					maxlength={INQUIRY_LIMITS.preferred}
					placeholder={fields.date.placeholder}
					aria-invalid={form.errors.preferred ? 'true' : undefined}
					aria-describedby={describedBy('preferred')}
					bind:value={form.preferred}
					oninput={() => form.clearError('preferred')}
					onkeydown={(event) => nextOnEnter(event, 'goals')}
					class={inputClass('preferred')}
				/>
				{@render fieldError('preferred')}
			</div>

			<div>
				<label for={controlIds.goals} class={labelClass}>
					{fields.goals.label}
					<span class="font-medium normal-case tracking-normal">({bookingForm.optionalLabel})</span>
				</label>
				<!-- No enterkeyhint: Enter is a new line here. -->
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
					class={inputClass('goals')}
				></textarea>
				{@render fieldError('goals')}
				<p id="booking-goals-help" class="mt-1.5 text-xs text-charcoal/70 leading-relaxed">
					{fields.goals.helper}
				</p>
				<!-- Quiet until the limit is near. Not a live region: read with the
				     field's description, not on every keystroke. -->
				{#if goalsCounterShown}
					<p id="booking-goals-count" class="mt-1 text-xs text-charcoal/70 text-right">
						{countFormat.format(form.goals.length)}{fields.goals.counter.of}{countFormat.format(
							INQUIRY_LIMITS.goals
						)}{fields.goals.counter.after}
					</p>
				{/if}
			</div>

			<!-- The honeypot: a field only automated submissions fill. It is moved
			     off-screen, not `display: none` (which the simplest bots skip), and
			     kept from keyboards, screen readers and autofill. -->
			<div aria-hidden="true" class="absolute -left-[9999px] w-px h-px overflow-hidden">
				<label for="booking-website">{fields.website.label}</label>
				<input
					type="text"
					id="booking-website"
					name="website"
					tabindex="-1"
					autocomplete="off"
					bind:value={form.website}
				/>
			</div>

			{#if failure}
				<!-- Focus moves here when a submit fails, so the notice is read out
				     and the ways forward are the next things reached. -->
				<div
					bind:this={failureNotice}
					role="alert"
					tabindex="-1"
					class="rounded-2xl border border-[#a3271f] bg-[#fdf1ef] px-4 py-3 space-y-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#a3271f]"
				>
					<p class="text-sm font-bold text-[#a3271f]">{failure.title}</p>
					<p class="text-sm text-charcoal leading-relaxed">{failure.body}</p>
					{#if emailFallback}
						<!-- Real links, so each is a 44px-tall target and the email link
						     behaves as the visitor's browser expects: `target="_blank"`
						     keeps this page (and the form) in place when a web mail
						     handler takes the `mailto:` (Gmail in Chrome), where a plain
						     link would replace this tab. Trade-offs: Chrome closes the
						     new tab again when a desktop app takes the link; Firefox and
						     Safari may leave an empty tab behind in that case, and
						     Firefox ignores the target for a web mail handler and loads
						     it in this tab (Mozilla bug 646552). -->
						<div class="flex flex-wrap gap-x-5">
							<a
								href={emailFallback.url}
								target="_blank"
								rel="noopener"
								class="min-h-11 inline-flex items-center text-sm font-semibold text-charcoal underline underline-offset-4 decoration-[#a3271f] rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#a3271f]"
							>
								{failureCopy.emailLabel}
							</a>
							<a
								href={site.bookingUrl}
								target="_blank"
								rel="noopener noreferrer"
								class="min-h-11 inline-flex items-center text-sm font-semibold text-charcoal underline underline-offset-4 decoration-[#a3271f] rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-[#a3271f]"
							>
								{failureCopy.bookingLabel}
								<span class="sr-only">&nbsp;{bookingForm.newTabNote}</span>
							</a>
						</div>
						<p class="text-xs text-charcoal/80 leading-relaxed">{failureCopy.emailNote}</p>
						{#if emailFallback.truncated}
							<p class="text-xs text-charcoal/80 leading-relaxed">
								{failureCopy.emailTruncatedNote}
							</p>
						{/if}
					{/if}
				</div>
			{/if}

			<!-- While sending, the button is `aria-disabled`, not `disabled`: a
			     disabled button drops keyboard focus to the top of the page. The
			     form state itself refuses the second submit. White on sage-dark is
			     5.0:1 in both states; the label changes, so the spinner (still
			     under reduced motion) is decoration only. -->
			<button
				type="submit"
				aria-disabled={sending}
				class="w-full py-4 rounded-full bg-sage-dark text-white font-semibold text-sm shadow-card transition-all inline-flex items-center justify-center gap-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-sage-deep {sending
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
		<div class="flex-1 min-h-0 overflow-y-auto overscroll-contain p-6 sm:p-8 text-center space-y-4">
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
			<h3
				bind:this={sentHeading}
				tabindex="-1"
				class="font-serif text-3xl font-bold text-charcoal focus:outline-none"
			>
				{success.heading}
			</h3>
			<p class="text-sm text-charcoal/80 leading-relaxed max-w-md mx-auto">
				{success.body.before}<strong class="font-semibold text-charcoal"
					>{getProgram(form.receipt.programId).name}</strong
				>{success.body.after}
			</p>
			<!-- Only when the copy was accepted for sending: never promise an email
			     that is not on its way. -->
			{#if form.receipt.confirmation === 'sent'}
				<p class="text-sm text-charcoal/80 leading-relaxed max-w-md mx-auto">
					{success.copySent.before}<strong class="font-semibold text-charcoal break-all"
						>{form.receipt.email}</strong
					>{success.copySent.after}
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
					class="px-8 py-3 rounded-full bg-tide-light hover:bg-tide-soft text-charcoal font-semibold text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-tide-dark"
					onclick={closeDialog}
				>
					{success.returnLabel}
				</button>
			</div>
		</div>
	{/if}
</dialog>
