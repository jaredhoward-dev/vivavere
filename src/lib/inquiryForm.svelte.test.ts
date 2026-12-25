import { describe, expect, it, vi } from 'vitest';
import { INQUIRY_LIMITS, INQUIRY_MIN_ELAPSED_MS, type InquiryRequest } from './inquiryContract.ts';
import { InquiryForm, type InquiryFormDeps } from './inquiryForm.svelte.ts';
import type { SubmitOutcome } from './inquirySubmit.ts';

const SENT: SubmitOutcome = { kind: 'sent', confirmation: 'sent' };

/** A clock the test moves by hand; `sleep` moves it too, as waiting would. */
function fakeTime(start = 1000) {
	let now = start;
	const sleeps: number[] = [];
	return {
		now: () => now,
		advance: (ms: number) => {
			now += ms;
		},
		sleep: async (ms: number) => {
			sleeps.push(ms);
			now += ms;
		},
		sleeps
	};
}

/** A sender whose answer the test gives later, to hold a request "on its way". */
function deferred() {
	let settle!: (outcome: SubmitOutcome) => void;
	const send = vi.fn(
		(_request: InquiryRequest) => new Promise<SubmitOutcome>((resolve) => (settle = resolve))
	);
	return { send, settle: (outcome: SubmitOutcome) => settle(outcome) };
}

/** A form, opened ten seconds ago, with the required fields filled in. */
function filledForm(outcome: SubmitOutcome = SENT, deps: InquiryFormDeps = {}) {
	const time = fakeTime();
	const send = vi.fn(async (_request: InquiryRequest) => outcome);
	const form = new InquiryForm({ send, now: time.now, sleep: time.sleep, ...deps });
	form.opened();
	time.advance(10_000);
	form.name = 'Ada Example';
	form.email = 'ada@example.com';
	form.preferred = 'Tuesday morning';
	form.goals = 'More energy';
	return { form, send, time };
}

describe('a new form', () => {
	it('is empty and ready to edit', () => {
		const form = new InquiryForm();
		expect(form.status).toBe('editing');
		expect([form.name, form.email, form.preferred, form.goals, form.website]).toEqual([
			'',
			'',
			'',
			'',
			''
		]);
		expect(form.errors).toEqual({});
		expect(form.failure).toBeNull();
		expect(form.receipt).toBeNull();
		expect(form.firstInvalid).toBeNull();
	});

	it('exports one shared form for the page', async () => {
		const { inquiryForm } = await import('./inquiryForm.svelte.ts');
		expect(inquiryForm).toBeInstanceOf(InquiryForm);
		expect(inquiryForm.status).toBe('editing');
	});
});

describe('validation on submit', () => {
	it('reports each missing required field and sends nothing', async () => {
		const { form, send } = filledForm();
		form.name = '   ';
		form.email = '';
		await form.submit('intro');
		expect(form.errors).toEqual({ name: 'required', email: 'required' });
		expect(form.firstInvalid).toBe('name');
		expect(form.status).toBe('editing');
		expect(send).not.toHaveBeenCalled();
	});

	it('refuses an address that does not look like one', async () => {
		const { form, send } = filledForm();
		form.email = 'ada@example';
		await form.submit('intro');
		expect(form.errors).toEqual({ email: 'invalid' });
		expect(form.firstInvalid).toBe('email');
		expect(send).not.toHaveBeenCalled();
	});

	it('refuses text past a limit', async () => {
		const { form, send } = filledForm();
		form.goals = 'x'.repeat(INQUIRY_LIMITS.goals + 1);
		await form.submit('intro');
		expect(form.errors).toEqual({ goals: 'too_long' });
		expect(send).not.toHaveBeenCalled();
	});

	it('refuses a program the site does not offer', async () => {
		const { form, send } = filledForm();
		await form.submit('yoga' as never);
		expect(form.errors).toEqual({ programId: 'invalid' });
		expect(form.firstInvalid).toBe('programId');
		expect(send).not.toHaveBeenCalled();
	});

	it('accepts padded values, validating what would be sent', async () => {
		const { form, send } = filledForm();
		form.email = '  ada@example.com ';
		await form.submit('intro');
		expect(form.status).toBe('sent');
		expect(send.mock.calls[0][0].email).toBe('ada@example.com');
	});

	it('does not validate before a submit', () => {
		const { form } = filledForm();
		form.email = 'not an address';
		expect(form.errors).toEqual({});
	});

	it('clears one field’s error when that field is edited, and leaves the rest', async () => {
		const { form } = filledForm();
		form.name = '';
		form.email = 'nope';
		await form.submit('intro');
		expect(form.errors).toEqual({ name: 'required', email: 'invalid' });
		form.clearError('name');
		expect(form.errors).toEqual({ email: 'invalid' });
		expect(form.firstInvalid).toBe('email');
		form.clearError('name');
		form.clearError('goals');
		expect(form.errors).toEqual({ email: 'invalid' });
	});

	it('replaces old errors with the next submit’s', async () => {
		const { form } = filledForm();
		form.name = '';
		await form.submit('intro');
		form.name = 'Ada';
		form.email = '';
		await form.submit('intro');
		expect(form.errors).toEqual({ email: 'required' });
	});
});

describe('sending', () => {
	it('sends the typed values with the program, an empty honeypot and the elapsed time', async () => {
		const { form, send } = filledForm();
		await form.submit('foundations');
		expect(send).toHaveBeenCalledTimes(1);
		expect(send.mock.calls[0][0]).toEqual({
			programId: 'foundations',
			name: 'Ada Example',
			email: 'ada@example.com',
			preferred: 'Tuesday morning',
			goals: 'More energy',
			website: '',
			elapsedMs: 10_000
		});
	});

	it('passes a filled honeypot through for the API to judge', async () => {
		const { form, send } = filledForm();
		form.website = 'http://spam.example';
		await form.submit('intro');
		expect(send.mock.calls[0][0].website).toBe('http://spam.example');
	});

	it('is "sending" while the request is on its way and ignores a second submit', async () => {
		const { send, settle } = deferred();
		const { form } = filledForm(SENT, { send });
		const first = form.submit('intro');
		expect(form.status).toBe('sending');
		await form.submit('intro');
		await form.submit('club');
		expect(form.status).toBe('sending');
		settle(SENT);
		await first;
		expect(send).toHaveBeenCalledTimes(1);
		expect(form.status).toBe('sent');
	});

	it('treats a sender that throws as a failure', async () => {
		const send = vi.fn(async () => {
			throw new Error('boom');
		});
		const { form } = filledForm(SENT, { send });
		await expect(form.submit('intro')).resolves.toBeUndefined();
		expect(form.status).toBe('failed');
		expect(form.failure).toBe('failed');
	});
});

describe('elapsed time', () => {
	it('counts from the dialog opening', async () => {
		const time = fakeTime();
		const send = vi.fn(async (_request: InquiryRequest) => SENT);
		const form = new InquiryForm({ send, now: time.now, sleep: time.sleep });
		time.advance(60_000);
		form.opened();
		time.advance(7_300);
		form.name = 'Ada';
		form.email = 'ada@example.com';
		await form.submit('intro');
		expect(send.mock.calls[0][0].elapsedMs).toBe(7_300);
		expect(time.sleeps).toEqual([]);
	});

	it('starts again when the dialog reopens', async () => {
		const { form, send, time } = filledForm({ kind: 'failed' });
		await form.submit('intro');
		expect(send.mock.calls[0][0].elapsedMs).toBe(10_000);
		form.closed();
		time.advance(500_000);
		form.opened();
		time.advance(3_000);
		await form.submit('intro');
		expect(send.mock.calls[1][0].elapsedMs).toBe(3_000);
	});

	it('holds a submit made sooner than a person could type until the minimum has passed', async () => {
		const time = fakeTime();
		const send = vi.fn(async (_request: InquiryRequest) => SENT);
		const form = new InquiryForm({ send, now: time.now, sleep: time.sleep });
		form.opened();
		time.advance(600);
		form.name = 'Ada';
		form.email = 'ada@example.com';
		await form.submit('intro');
		expect(time.sleeps).toEqual([INQUIRY_MIN_ELAPSED_MS - 600]);
		expect(send.mock.calls[0][0].elapsedMs).toBe(INQUIRY_MIN_ELAPSED_MS);
	});

	it('waits again when a timer fires early, and reports the real time', async () => {
		const time = fakeTime();
		const send = vi.fn(async (_request: InquiryRequest) => SENT);
		let first = true;
		const sleep = async (ms: number) => {
			// The first wait comes back 5 ms short.
			time.advance(first ? ms - 5 : ms + 2);
			first = false;
		};
		const form = new InquiryForm({ send, now: time.now, sleep });
		form.opened();
		form.name = 'Ada';
		form.email = 'ada@example.com';
		await form.submit('intro');
		expect(send.mock.calls[0][0].elapsedMs).toBe(INQUIRY_MIN_ELAPSED_MS + 2);
	});
});

describe('after a request is sent', () => {
	it('keeps a receipt and forgets everything typed', async () => {
		const { form } = filledForm();
		form.website = 'x';
		await form.submit('retreat');
		expect(form.status).toBe('sent');
		expect(form.receipt).toEqual({
			programId: 'retreat',
			email: 'ada@example.com',
			confirmation: 'sent'
		});
		expect([form.name, form.email, form.preferred, form.goals, form.website]).toEqual([
			'',
			'',
			'',
			'',
			''
		]);
		expect(form.errors).toEqual({});
		expect(form.failure).toBeNull();
	});

	it('records when the visitor’s copy could not be sent', async () => {
		const { form } = filledForm({ kind: 'sent', confirmation: 'failed' });
		await form.submit('intro');
		expect(form.receipt?.confirmation).toBe('failed');
	});

	it('returns to an empty form once the dialog closes', async () => {
		const { form } = filledForm();
		await form.submit('intro');
		form.closed();
		expect(form.status).toBe('editing');
		expect(form.receipt).toBeNull();
		expect(form.name).toBe('');
	});
});

describe('after a request fails', () => {
	it.each(['rate_limited', 'offline', 'failed'] as const)(
		'%s: says why and keeps everything typed',
		async (kind) => {
			const { form } = filledForm({ kind });
			await form.submit('intro');
			expect(form.status).toBe('failed');
			expect(form.failure).toBe(kind);
			expect(form.receipt).toBeNull();
			expect([form.name, form.email, form.preferred, form.goals]).toEqual([
				'Ada Example',
				'ada@example.com',
				'Tuesday morning',
				'More energy'
			]);
		}
	);

	it('can be tried again, and succeeds when the API does', async () => {
		const send = vi
			.fn<(request: InquiryRequest) => Promise<SubmitOutcome>>()
			.mockResolvedValueOnce({ kind: 'failed' })
			.mockResolvedValueOnce(SENT);
		const { form } = filledForm(SENT, { send });
		await form.submit('intro');
		expect(form.status).toBe('failed');
		await form.submit('intro');
		expect(send).toHaveBeenCalledTimes(2);
		expect(form.status).toBe('sent');
		expect(form.failure).toBeNull();
	});

	it('drops the notice when the dialog closes, and still keeps what was typed', async () => {
		const { form } = filledForm({ kind: 'offline' });
		await form.submit('intro');
		form.closed();
		expect(form.status).toBe('editing');
		expect(form.failure).toBeNull();
		expect(form.goals).toBe('More energy');
	});
});

describe('field errors from the API', () => {
	it('land under the same fields as the form’s own', async () => {
		const { form } = filledForm({ kind: 'invalid', fields: { email: 'invalid', goals: 'too_long' } });
		await form.submit('intro');
		expect(form.status).toBe('editing');
		expect(form.errors).toEqual({ email: 'invalid', goals: 'too_long' });
		expect(form.firstInvalid).toBe('email');
		expect(form.failure).toBeNull();
		expect(form.name).toBe('Ada Example');
		form.clearError('email');
		expect(form.errors).toEqual({ goals: 'too_long' });
	});
});

describe('closing the dialog while a request is on its way', () => {
	it('lets the request finish and shows the result at the next open', async () => {
		const { send, settle } = deferred();
		const { form } = filledForm(SENT, { send });
		const pending = form.submit('club');
		form.closed();
		expect(form.status).toBe('sending');
		settle({ kind: 'sent', confirmation: 'failed' });
		await pending;
		expect(form.status).toBe('sent');
		form.opened();
		expect(form.status).toBe('sent');
		expect(form.receipt).toEqual({
			programId: 'club',
			email: 'ada@example.com',
			confirmation: 'failed'
		});
		form.closed();
		expect(form.status).toBe('editing');
	});

	it('keeps a failure, and what was typed, for the next open', async () => {
		const { send, settle } = deferred();
		const { form } = filledForm(SENT, { send });
		const pending = form.submit('intro');
		form.closed();
		settle({ kind: 'rate_limited' });
		await pending;
		form.opened();
		expect(form.status).toBe('failed');
		expect(form.failure).toBe('rate_limited');
		expect(form.name).toBe('Ada Example');
	});

	it('still refuses a second submit after reopening mid-request', async () => {
		const { send, settle } = deferred();
		const { form } = filledForm(SENT, { send });
		const pending = form.submit('intro');
		form.closed();
		form.opened();
		await form.submit('intro');
		expect(send).toHaveBeenCalledTimes(1);
		settle(SENT);
		await pending;
	});
});
