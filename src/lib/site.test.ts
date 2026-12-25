import { describe, expect, it } from 'vitest';
import * as siteModule from './site.ts';
import { getProgram, nav, programs, sectionIds, site, type ProgramId } from './site.ts';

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
			expect(p.price, p.id).toMatch(/^\$\d+$/);
			expect(p.features.length, p.id).toBeGreaterThan(0);
			expect(p.cta, p.id).not.toBe('');
			expect(p.bookingLabel, p.id).toContain(p.price);
			expect(getProgram(p.id)).toBe(p);
		}
	});

	it('keeps the prices the owner set', () => {
		expect(Object.fromEntries(programs.map((p) => [p.id, p.price]))).toEqual({
			intro: '$80',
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
		expect(site.bookingUrl).toBe('https://linktr.ee/koanutritioncoaching');
		const addresses = allStrings.join('\n').match(/[\w.+-]+@[\w-]+\.[\w.]+/g) ?? [];
		// The form's placeholder is a reserved example.com address, not a real one.
		expect(new Set(addresses)).toEqual(new Set(['contact@vivavere.com', 'maya@example.com']));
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
		'blood-sugar'
	])('makes no clinical or scientific claim: "%s"', (term) => {
		for (const s of allStrings) expect(s.toLowerCase()).not.toContain(term);
	});
});
