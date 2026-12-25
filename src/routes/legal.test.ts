import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { site } from '#lib/site.ts';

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
			expect(source).toContain("const updated = 'December 25, 2026'");
			expect(source).toContain("const updatedIso = '2026-12-25'");
			expect(source).toMatch(/<LegalPage \{title\} \{description\} \{updated\} \{updatedIso\}>/);
		});

		it(`${name}: takes the contact address from site.ts, never hard-coded`, () => {
			expect(source).toContain('mailto:{site.email}');
			expect(source).not.toContain(site.email);
		});

		it(`${name}: speaks in the first person singular`, () => {
			const prose = source.slice(source.indexOf('<LegalPage'));
			// "we" is allowed: it only ever means the reader and me together.
			expect(prose).not.toMatch(/\b(our|ours|us)\b/i);
		});
	}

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
			'opens your own email app',
			'Linktree',
			'I do not sell your information',
			'not a healthcare provider',
			'do not email me medical records'
		]) {
			expect(text, phrase).toContain(phrase);
		}
	});

	it('disclaimer: says the things the page exists to say', () => {
		const text = pages.disclaimer.replace(/\s+/g, ' ');
		for (const phrase of [
			'not medical advice, diagnosis or treatment',
			'not a registered dietitian',
			'not a physician',
			'talk to your doctor',
			'do not guarantee any result',
			'emergency services'
		]) {
			expect(text, phrase).toContain(phrase);
		}
	});
});
