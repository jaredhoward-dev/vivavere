import { describe, expect, it } from 'vitest';
import type { InquiryField, InquiryFieldError } from './inquiryContract.ts';
import * as siteModule from './site.ts';
import {
	bookingForm,
	getProgram,
	nav,
	programs,
	sectionIds,
	site,
	type ProgramId
} from './site.ts';

/** Every string reachable from a value: array items, object values, nested. */
function collectStrings(value: unknown, out: string[] = []): string[] {
	if (typeof value === 'string') {
		out.push(value);
	} else if (Array.isArray(value)) {
		for (const item of value) collectStrings(item, out);
	} else if (value !== null && typeof value === 'object') {
		for (const item of Object.values(value)) collectStrings(item, out);
	}
	return out;
}

const allStrings = collectStrings(Object.values(siteModule));

describe('programs', () => {
	it('has the five programs', () => {
		expect(programs).toHaveLength(5);
		expect(programs.map((p) => p.id).sort()).toEqual(
			(['alignment', 'club', 'foundations', 'intro', 'retreat'] satisfies ProgramId[]).sort()
		);
	});

	it('has unique ids', () => {
		const ids = programs.map((p) => p.id);
		expect(new Set(ids).size).toBe(ids.length);
	});

	it('gives every program the fields a card and the inquiry form need', () => {
		for (const p of programs) {
			expect(p.name, p.id).not.toBe('');
			expect(p.price, p.id).toMatch(/^(\$\d+|Free)$/);
			expect(p.features.length, p.id).toBeGreaterThan(0);
			expect(p.cta, p.id).not.toBe('');
			expect(p.bookingLabel, p.id).toContain(p.price);
			expect(getProgram(p.id)).toBe(p);
		}
	});

	it('keeps the prices the owner set', () => {
		expect(Object.fromEntries(programs.map((p) => [p.id, p.price]))).toEqual({
			intro: 'Free',
			club: '$39',
			foundations: '$150',
			alignment: '$225',
			retreat: '$500'
		});
	});
});

describe('nav', () => {
	it('lists the four section anchors', () => {
		expect(nav.map((link) => link.href)).toEqual(['#philosophy', '#services', '#retreat', '#faq']);
	});

	it('points every href at a section id constant', () => {
		const ids: readonly string[] = Object.values(sectionIds);
		for (const link of nav) {
			expect(link.href.startsWith('#'), link.href).toBe(true);
			expect(ids, link.href).toContain(link.href.slice(1));
		}
	});
});

describe('site', () => {
	it('carries only the public contact details', () => {
		expect(site.email).toBe('contact@vivavere.com');
		expect(site.bookingUrl).toBe(
			'https://vivavere.setmore.com/services/2fae3875-84d8-46c6-9bd8-489cb43aaace'
		);
		const addresses = allStrings.join('\n').match(/[\w.+-]+@[\w-]+\.[\w.]+/g) ?? [];
		// The form's placeholder is a reserved example.com address, not a real one.
		expect(new Set(addresses)).toEqual(new Set(['contact@vivavere.com', 'you@example.com']));
	});

	it('lists every route with a leading and trailing slash', () => {
		for (const route of site.routes) expect(route).toMatch(/^\/(.*\/)?$/);
	});
});

describe('copy', () => {
	it('collects a meaningful amount of copy to check', () => {
		expect(allStrings.length).toBeGreaterThan(100);
	});

	it('never uses the working name', () => {
		for (const s of allStrings) {
			expect(s).not.toContain('Sage');
			expect(s.toLowerCase()).not.toContain('sageandtide');
			expect(s.toLowerCase()).not.toContain('sage & tide');
		}
	});

	// The owner is a coach, not a dietitian or clinician.
	it.each([
		'clinical',
		'biomarker',
		'science-backed',
		'evidence',
		'metabolism',
		'anti-inflammatory',
		'nervous-system',
		'blood-sugar',
		'protocol',
		'health history'
	])('makes no clinical or scientific claim: "%s"', (term) => {
		for (const s of allStrings) expect(s.toLowerCase()).not.toContain(term);
	});

	// Coaching builds habits; the copy may not promise an outcome, call a habit
	// easy, or cite other clients.
	it.each([
		'transformation',
		'transformative',
		'blueprint',
		'bio-individual',
		'many clients',
		'effortless',
		'second nature'
	])('makes no outcome or ease promise: "%s"', (term) => {
		for (const s of allStrings) expect(s.toLowerCase()).not.toContain(term);
	});

	it('still names the 3-month programs, so the bans above have copy to check', () => {
		expect(allStrings.some((s) => s.includes('3-Month Coaching Programs'))).toBe(true);
	});
});

// One coach runs the business, so the whole site speaks as "I", never "we".
describe('voice', () => {
	const plural = /\b(?:we|our|ours|us|ourselves)\b|\bwe['’](?:ve|re|ll|d)\b/i;

	it('the pattern catches the plural and leaves look-alike words alone', () => {
		for (const s of ['We meet you', 'our retreat', 'Tell us more', 'We’ve Received', "we're here"]) {
			expect(s, s).toMatch(plural);
		}
		for (const s of ['focus on your house', 'various courses', 'a bonus hour', 'Weekly welcome']) {
			expect(s, s).not.toMatch(plural);
		}
	});

	it('uses the first person singular in every string', () => {
		for (const s of allStrings) expect(s, s).not.toMatch(plural);
	});

	it('does speak as "I" and "my"', () => {
		expect(allStrings.some((s) => /\bI\b/.test(s))).toBe(true);
		expect(allStrings.some((s) => /\bmy\b/i.test(s))).toBe(true);
	});
});

describe('inquiry form copy', () => {
	const formStrings = collectStrings(bookingForm);

	it('says a request was received, never that a spot is booked or confirmed', () => {
		// The form sends a request; the coach still has to agree a time.
		for (const s of formStrings) {
			expect(s, s).not.toMatch(/confirmed|confirmation|booked|reserved|guaranteed/i);
		}
		expect(bookingForm.success.heading).toBe('Request Received');
	});

	it('promises no reply time', () => {
		for (const s of formStrings) {
			expect(s, s).not.toMatch(
				/\b(?:within|hours?|minutes?|days?|shortly|soon|right away|immediately|promptly)\b/i
			);
		}
	});

	it('says in every failure notice what became of the request, and that what was typed is kept', () => {
		const { rateLimited, offline, other } = bookingForm.failure;
		for (const notice of [rateLimited, offline, other]) {
			expect(notice.title, notice.title).not.toBe('');
			expect(notice.body, notice.title).toContain('What you typed is still here');
		}
		// Refused, or never tried: certainly not sent.
		expect(rateLimited.body).toContain('not sent');
		expect(offline.body).toContain('not sent');
		// A request that timed out may have arrived, so this one must not say it did not.
		expect(other.body).toContain('may not have reached me');
		expect(other.body).not.toContain('not sent');
	});

	it('keeps each failure notice short enough for a phone screen', () => {
		const { rateLimited, offline, other, emailNote } = bookingForm.failure;
		for (const text of [rateLimited.body, offline.body, other.body, emailNote]) {
			expect(text.length, text).toBeLessThanOrEqual(110);
		}
	});

	it('never calls the note to the visitor a copy, and never promises it', () => {
		// It leaves out what they typed, and the API may not send it at all.
		for (const s of formStrings) {
			if (s === bookingForm.failure.emailTruncatedNote) continue;
			expect(s, s).not.toMatch(/\bcopy\b/i);
		}
		expect(bookingForm.submitNote.before).toContain('normally');
		expect(bookingForm.success.noteSent.before).toContain('should reach');
		expect(bookingForm.success.noteSent.after).toContain('I still have your request');
	});

	it('says what happens next in the words of the email the visitor is sent', () => {
		expect(bookingForm.success.body.after).toContain(
			'I will reply by email to talk through the next step with you.'
		);
	});

	it('has a sentence for every field and every reason it can be refused', () => {
		const fields: InquiryField[] = ['programId', 'name', 'email', 'preferred', 'goals'];
		const reasons: InquiryFieldError[] = ['required', 'invalid', 'too_long'];
		expect(Object.keys(bookingForm.errors).sort()).toEqual([...fields].sort());
		for (const field of fields) {
			expect(Object.keys(bookingForm.errors[field]).sort()).toEqual([...reasons].sort());
			for (const reason of reasons) {
				expect(bookingForm.errors[field][reason], `${field}.${reason}`).toMatch(/(?:^|\. )Please/);
			}
		}
	});

	it('names what pressing the button does, and points at the privacy page', () => {
		expect(bookingForm.submitLabel).toBe('Send My Request');
		expect(bookingForm.submitNote.before).toContain('sent to me by email');
		expect(bookingForm.submitNote.before).not.toMatch(/email app|stores nothing/i);
		expect(bookingForm.submitNote.linkLabel).not.toBe('');
	});

	it('tells anyone who reaches the hidden field to leave it empty', () => {
		expect(bookingForm.fields.website.label).toMatch(/leave this field empty/i);
	});

	it('gives the hidden field a label no autofill would match', () => {
		expect(bookingForm.fields.website.label).not.toMatch(
			/website|url|name|email|phone|address|company/i
		);
	});

	it('asks visitors to keep medical details out of the goals field', () => {
		expect(bookingForm.fields.goals.label).toBe('Your Goals');
		expect(bookingForm.fields.goals.helper).toContain(
			'leave out diagnoses, medications and medical history'
		);
	});

	it('does not invite health detail in the goals placeholder', () => {
		expect(bookingForm.fields.goals.placeholder).not.toMatch(
			/eating|diet|health|medical|condition|weight|symptom/i
		);
	});

	it('uses neutral placeholders, not a named person', () => {
		expect(bookingForm.fields.name.placeholder).toBe('Your name');
		expect(bookingForm.fields.email.placeholder).toBe('you@example.com');
	});
});
