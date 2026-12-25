import {
	INQUIRY_MAX_BODY_BYTES,
	INQUIRY_MIN_ELAPSED_MS,
	validateInquiryFields,
	type InquiryField,
	type InquiryRequest
} from '#lib/inquiryContract.ts';
import {
	buildInquiryRequest,
	inquiryBodyBytes,
	submitInquiry,
	type InquiryFieldErrors,
	type InquiryValues,
	type SubmitOutcome
} from '#lib/inquirySubmit.ts';
import { programs, type ProgramId } from '#lib/site.ts';

// State of the inquiry form: what the visitor typed, the error under each
// field, and where a submit stands. It lives here, not in BookingModal, for
// two reasons: it is unit-tested without a DOM (inquiryForm.svelte.test.ts),
// and a submit outlives the dialog. A visitor who closes the dialog while a
// request is on its way finds the result waiting when they open it again.
//
// What is typed stays in this module's memory only. Nothing is written to
// storage, a cookie or the URL, and it is forgotten once a request is sent.

/**
 * Where the form stands.
 *
 *   editing  the form is showing and can be changed
 *   sending  a request is on its way; a second submit is ignored
 *   sent     the request was accepted; `receipt` describes it
 *   failed   the request was not sent; `failure` says why, the values are kept
 */
export type InquiryStatus = 'editing' | 'sending' | 'sent' | 'failed';

/** Why a request was not sent, as far as the visitor's next step differs. */
export type InquiryFailure = 'rate_limited' | 'offline' | 'failed';

/** What the "request received" screen needs once the typed values are gone. */
export interface InquiryReceipt {
	programId: ProgramId;
	/** The address the visitor gave, shown when a copy is on its way to it. */
	email: string;
	/** Whether the copy to the visitor was accepted for sending. */
	confirmation: 'sent' | 'failed';
}

/** What the form takes from its surroundings; tests replace them. */
export interface InquiryFormDeps {
	/** Sends a request. Defaults to the real client (inquirySubmit.ts). */
	send?: (request: InquiryRequest) => Promise<SubmitOutcome>;
	/** A millisecond clock. Only differences are used, so any origin will do. */
	now?: () => number;
	/** Resolves after `ms` milliseconds. */
	sleep?: (ms: number) => Promise<void>;
	/** The program ids the site offers. */
	programIds?: readonly string[];
}

/**
 * A failed try shows "sending" for at least this long. A failure can come back
 * at once (no connection, a refusal from the CDN), and a second try that fails
 * as fast would redraw the same notice with nothing seeming to have happened.
 */
export const FAILURE_MIN_SENDING_MS = 500;

/** Field order on screen, so "the first invalid field" means the top one. */
const FIELD_ORDER: readonly InquiryField[] = ['programId', 'name', 'email', 'preferred', 'goals'];

export class InquiryForm {
	name = $state('');
	email = $state('');
	preferred = $state('');
	goals = $state('');
	/** The honeypot. No person sees the input, so no person fills it. */
	website = $state('');

	/** The error under each field; a field with none has no key. */
	errors = $state<InquiryFieldErrors>({});
	status = $state<InquiryStatus>('editing');
	/** Set while `status` is 'failed'. */
	failure = $state<InquiryFailure | null>(null);
	/** Set while `status` is 'sent'. */
	receipt = $state<InquiryReceipt | null>(null);

	readonly #send: (request: InquiryRequest) => Promise<SubmitOutcome>;
	readonly #now: () => number;
	readonly #sleep: (ms: number) => Promise<void>;
	readonly #programIds: readonly string[];
	#openedAt: number;

	constructor(deps: InquiryFormDeps = {}) {
		this.#send = deps.send ?? ((request) => submitInquiry(request));
		this.#now = deps.now ?? (() => performance.now());
		this.#sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
		this.#programIds = deps.programIds ?? programs.map((program) => program.id);
		this.#openedAt = this.#now();
	}

	/** The first field, in screen order, that has an error. */
	get firstInvalid(): InquiryField | null {
		return FIELD_ORDER.find((field) => this.errors[field] !== undefined) ?? null;
	}

	/**
	 * The dialog opened. The time-to-submit count starts again when the form
	 * is empty. A form that still holds what was typed (closed and opened
	 * again, perhaps after a failure) keeps its first opening time: restarting
	 * it would make a prompt second try wait out the minimum for no reason.
	 */
	opened = (): void => {
		const values = this.#values();
		const empty = Object.values(values).every((value) => value === '');
		if (empty && this.status !== 'sending') this.#openedAt = this.#now();
	};

	/**
	 * The dialog closed, so the visitor has seen whatever it was showing. A
	 * sent request's screen is done with; a failure notice is dropped but what
	 * was typed stays for another try. A request still on its way is left
	 * alone: its result arrives after this and is shown at the next open.
	 */
	closed = (): void => {
		if (this.status === 'sent') {
			this.receipt = null;
			this.status = 'editing';
		} else if (this.status === 'failed') {
			this.failure = null;
			this.status = 'editing';
		}
	};

	/** The visitor changed a field: its error no longer describes it. */
	clearError = (field: InquiryField): void => {
		if (this.errors[field] === undefined) return;
		const { [field]: _cleared, ...rest } = this.errors;
		this.errors = rest;
	};

	#values(): InquiryValues {
		return {
			name: this.name,
			email: this.email,
			preferred: this.preferred,
			goals: this.goals,
			website: this.website
		};
	}

	#forgetValues(): void {
		this.name = this.email = this.preferred = this.goals = this.website = '';
		this.errors = {};
	}

	/**
	 * Validates and, if every field passes, sends. Resolves when the form has
	 * settled: field errors set, or `status` at 'sent' or 'failed'. Never
	 * rejects. A call made while a request is on its way does nothing, and
	 * neither does one made while the "received" screen is up: there is no
	 * form on screen to submit then.
	 */
	submit = async (programId: ProgramId): Promise<void> => {
		if (this.status === 'sending' || this.status === 'sent') return;

		// The exact values that would be sent are the ones validated.
		const draft = buildInquiryRequest(programId, this.#values(), 0);
		const errors = validateInquiryFields(draft, this.#programIds);
		// The limits count characters and the API caps the body in bytes. A long
		// note in a script that takes three bytes a character, or pasted text
		// full of control characters, can pass the first and fail the second.
		// The API would answer that with a plain refusal and every retry would
		// fail the same way, so it is caught here and laid at the one field long
		// enough to cause it.
		if (
			draft.goals !== undefined &&
			errors.goals === undefined &&
			inquiryBodyBytes(draft) > INQUIRY_MAX_BODY_BYTES
		) {
			errors.goals = 'too_long';
		}
		this.failure = null;
		this.errors = errors;
		if (Object.keys(errors).length > 0) {
			this.status = 'editing';
			return;
		}

		this.status = 'sending';
		const startedAt = this.#now();
		let outcome: SubmitOutcome;
		try {
			// The API quietly drops anything submitted sooner than a person could
			// type it. A person can still be that quick (a browser that fills the
			// form in, or a second try straight after reopening), so the request
			// is held until the minimum has truly passed and reports the real time.
			//
			// The hold cannot hang. The opening time is read once, so opening the
			// dialog again mid-hold changes nothing. A clock that reads earlier
			// than the opening counts as no time passed, so no single wait is
			// longer than the minimum. And the waits stop once they add up to
			// twice the minimum, whatever the clock says: by then that long has
			// really gone by, so the minimum is what is reported.
			const openedAt = this.#openedAt;
			const sinceOpened = (): number => Math.max(0, this.#now() - openedAt);
			let elapsed = sinceOpened();
			let waited = 0;
			while (elapsed < INQUIRY_MIN_ELAPSED_MS && waited < 2 * INQUIRY_MIN_ELAPSED_MS) {
				const wait = Math.max(1, INQUIRY_MIN_ELAPSED_MS - elapsed);
				await this.#sleep(wait);
				waited += wait;
				elapsed = sinceOpened();
			}
			outcome = await this.#send({
				...draft,
				elapsedMs: Math.round(Math.max(elapsed, Math.min(waited, INQUIRY_MIN_ELAPSED_MS)))
			});
		} catch {
			outcome = { kind: 'failed' };
		}

		if (outcome.kind !== 'sent' && outcome.kind !== 'invalid') {
			// One wait, no loop: an odd clock can add half a second at most.
			const shown = Math.max(0, this.#now() - startedAt);
			if (shown < FAILURE_MIN_SENDING_MS) await this.#sleep(FAILURE_MIN_SENDING_MS - shown);
		}

		switch (outcome.kind) {
			case 'sent':
				this.receipt = {
					programId,
					email: draft.email,
					confirmation: outcome.confirmation
				};
				// Goals may mention health: nothing typed is kept once it is sent.
				this.#forgetValues();
				this.status = 'sent';
				break;
			case 'invalid':
				this.errors = outcome.fields;
				this.status = 'editing';
				break;
			default:
				this.failure = outcome.kind;
				this.status = 'failed';
		}
	};
}

export const inquiryForm = new InquiryForm();
