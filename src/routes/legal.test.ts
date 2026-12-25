import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { legal, site } from '#lib/site.ts';

// The legal pages go in front of the public as written, so their source may
// not carry drafting leftovers or claims the site cannot back. This reads the
// source files (no component is rendered; the suite runs in node).
const read = (path: string): string =>
	readFileSync(new URL(path, import.meta.url), 'utf8');

const pages = {
	privacy: read('./privacy/+page.svelte'),
	disclaimer: read('./disclaimer/+page.svelte')
};
const shell = read('../lib/components/LegalPage.svelte');

const banned: readonly [string, RegExp][] = [
	['TODO', /todo/i],
	['FIXME', /fixme/i],
	['lorem ipsum', /lorem/i],
	['an empty checkbox', /\[\s?\]/],
	['a bracketed placeholder', /\[placeholder/i],
	['XXX', /xxx/i],
	['TBD', /\bTBD\b/i],
	['the working name', /Sage/],
	['the working name', /Tide\b/],
	['a legal-regime claim (GDPR)', /GDPR/i],
	['a legal-regime claim (HIPAA)', /HIPAA/i],
	['a legal-regime claim (CCPA)', /CCPA/i],
	['a compliance claim', /compliant/i]
];

describe('legal pages', () => {
	for (const [name, source] of Object.entries({ ...pages, 'LegalPage shell': shell })) {
		for (const [what, pattern] of banned) {
			it(`${name}: has no ${what} (${pattern})`, () => {
				expect(source).not.toMatch(pattern);
			});
		}
	}

	for (const [name, source] of Object.entries(pages)) {
		it(`${name}: shows the last-updated date and sets its own head`, () => {
			// The date and head copy live in site.ts (`legal`); the page only passes
			// them on, and never hard-codes a date of its own.
			expect(source).toContain(`const { title, description } = legal.${name};`);
			expect(source).toContain('const { updated, updatedIso } = legal;');
			expect(source).toMatch(/<LegalPage \{title\} \{description\} \{updated\} \{updatedIso\}>/);
			expect(source).not.toMatch(/\b20\d\d\b/);
		});

		it(`${name}: takes the contact address from site.ts, never hard-coded`, () => {
			expect(source).toContain('mailto:{site.email}');
			expect(source).not.toContain(site.email);
		});

		it(`${name}: speaks in the first person singular`, () => {
			const prose = source.slice(source.indexOf('<LegalPage'));
			expect(prose).not.toMatch(/\b(we|our|ours|us)\b/i);
			expect(prose).toMatch(/\bI\b/);
		});
	}

	it('site.ts carries the last-updated date, the same day in both forms', () => {
		expect(legal.updated).toBe('December 25, 2026');
		expect(legal.updatedIso).toBe('2026-12-25');
		const shown = new Date(`${legal.updatedIso}T00:00:00Z`).toLocaleDateString('en-US', {
			year: 'numeric',
			month: 'long',
			day: 'numeric',
			timeZone: 'UTC'
		});
		expect(legal.updated).toBe(shown);
	});

	it('site.ts carries each page’s title and meta description', () => {
		expect(legal.privacy.title).toBe('Privacy');
		expect(legal.disclaimer.title).toBe('Disclaimer');
		expect(legal.privacy.description).toContain('no cookies');
		// The form now sends through the site, so the description may not say
		// that email the visitor chooses to send is the only way anything arrives.
		expect(legal.privacy.description).toContain('The booking form sends your request to me by email');
		expect(legal.privacy.description).toContain('keeps no database of requests');
		expect(legal.privacy.description).not.toMatch(/only by email you choose to send/i);
		expect(legal.disclaimer.description).toContain('not medical advice, diagnosis or treatment');
		for (const page of [legal.privacy, legal.disclaimer]) {
			expect(page.description).toContain(site.name);
			expect(page.description).not.toMatch(/\b(we|our|ours|us)\b/i);
			for (const [what, pattern] of banned) {
				expect(page.description, what).not.toMatch(pattern);
			}
		}
	});

	it('neither page uses waiver or release wording, or promises a deadline', () => {
		for (const source of Object.values(pages)) {
			expect(source).not.toMatch(/waive|release|liabilit|indemnif|hold harmless|assume the risk/i);
			expect(source).not.toMatch(/within \d+|\d+ (business )?days/i);
		}
	});

	it('the shell sets the title, description and visible date', () => {
		expect(shell).toContain('<title>{title} | {site.name}</title>');
		expect(shell).toContain('<meta name="description" content={description} />');
		expect(shell).toContain('Last updated: <time datetime={updatedIso}>{updated}</time>');
	});

	it('privacy: says the things the page exists to say', () => {
		const text = pages.privacy.replace(/\s+/g, ' ');
		for (const phrase of [
			'no cookies',
			'Amazon Web Services',
			'CloudFront',
			'IP address',
			'Linktree',
			'I do not sell your information or share it for advertising',
			'not a healthcare provider',
			'do not email me medical records',
			'beyond the standard request information my hosting provider needs to deliver pages',
			'If you become a client',
			'records of payment',
			'Only I have access',
			'not encrypted end to end',
			'I will reply as soon as I reasonably can'
		]) {
			expect(text, phrase).toContain(phrase);
		}
	});

	it('privacy: describes the booking form as it works now', () => {
		const text = pages.privacy.replace(/\s+/g, ' ');
		for (const phrase of [
			// What the form sends, and where it goes.
			'when you submit the booking form',
			'the program you chose',
			'your name',
			'your email address',
			'your preferred start date or session time',
			'what you wrote about your goals',
			'in the United States',
			'a confirmation to the email address you gave',
			'does not repeat what you wrote',
			'keeps no database of booking requests',
			'an email in my mailbox',
			// Spam protection, including the counters derived from the IP address.
			'a hidden field that people never see',
			'how quickly the form was filled in',
			'short-lived counters',
			'one-way code made from your IP address',
			'or from the email address you gave',
			'does not save the IP address itself',
			'set to expire after about a day',
			'usually within a few days after that',
			'no CAPTCHA and no outside anti-spam service',
			// Logs, suppression, processors, retention.
			'It does not contain your name, your email address or anything you wrote',
			'deleted automatically after thirty days',
			'do-not-send list',
			'My email hosting provider stores the messages in my mailbox',
			'I do not give your booking request to anyone else, except the two companies above',
			'until it is taken off',
			'for as long as I need them to reply to you and to work with you',
			// Health details stay out of the form.
			'leave diagnoses, medications and medical history out of the form',
			'email is not a secure way to send health details'
		]) {
			expect(text, phrase).toContain(phrase);
		}
	});

	it('privacy: no longer describes the form that opened an email app', () => {
		const text = pages.privacy.replace(/\s+/g, ' ');
		expect(text).not.toMatch(/email app/i);
		expect(text).not.toMatch(/runs entirely in your browser/i);
		expect(text).not.toMatch(/does not (send|store|receive) (that message|anything you type)/i);
		expect(text).not.toMatch(/only if you press send/i);
		// "Collects nothing" is still true of reading the site, and only of that.
		expect(text).not.toMatch(/This website collects nothing/);
	});

	it('privacy: carries no bracketed blanks, operator notes or statute citations', () => {
		const prose = pages.privacy.slice(pages.privacy.indexOf('<LegalPage'));
		// Square brackets appear nowhere in the page's prose.
		expect(prose).not.toMatch(/[[\]]/);
		expect(prose).not.toMatch(/\b(note to|owner:|operator|placeholder|fill in|insert)\b/i);
		expect(prose).not.toMatch(/§|\bU\.S\.C\b|\bC\.F\.R\b|\bCiv\. Code\b|CAN-SPAM|CPRA/i);
	});

	it('disclaimer: says the things the page exists to say', () => {
		const text = pages.disclaimer.replace(/\s+/g, ' ');
		for (const phrase of [
			'not medical advice, diagnosis or treatment',
			'not a registered dietitian',
			'not a physician',
			'talk to your doctor',
			'do not guarantee any result',
			'emergency services',
			'does not create a doctor–patient or dietitian–client relationship',
			'allergies or dietary restrictions',
			'your doctor or pharmacist',
			'at your own pace'
		]) {
			expect(text, phrase).toContain(phrase);
		}
	});
});
