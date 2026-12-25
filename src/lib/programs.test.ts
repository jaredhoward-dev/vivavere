import { describe, expect, it } from 'vitest';
import {
	countPrograms,
	filterLabel,
	filterPrograms,
	gridPrograms,
	isRetreatVisible,
	matchesFilter
} from './programs.ts';
import { programs, programsSection, retreat, type Program } from './site.ts';

const ids = (list: readonly Program[]) => list.map((program) => program.id);

describe('gridPrograms and isRetreatVisible', () => {
	it('all: four grid cards and the retreat', () => {
		expect(ids(gridPrograms('all'))).toEqual(['intro', 'club', 'foundations', 'alignment']);
		expect(isRetreatVisible('all')).toBe(true);
	});

	it('coaching: intro, foundations and alignment; the retreat is hidden', () => {
		expect(ids(gridPrograms('coaching'))).toEqual(['intro', 'foundations', 'alignment']);
		expect(isRetreatVisible('coaching')).toBe(false);
	});

	it('community: the club; the retreat is shown', () => {
		expect(ids(gridPrograms('community'))).toEqual(['club']);
		expect(isRetreatVisible('community')).toBe(true);
	});

	it('never puts the retreat in the grid', () => {
		for (const { id } of programsSection.filters) {
			expect(ids(gridPrograms(id))).not.toContain(retreat.programId);
		}
	});

	it('shows every program under exactly one category filter', () => {
		for (const program of programs) {
			const shownUnder = (['coaching', 'community'] as const).filter((filter) =>
				matchesFilter(program, filter)
			);
			expect(shownUnder).toHaveLength(1);
		}
	});
});

describe('filterPrograms and countPrograms', () => {
	it('all keeps every program in data order', () => {
		expect(filterPrograms('all')).toEqual([...programs]);
		expect(countPrograms('all')).toBe(programs.length);
	});

	it('counts the retreat with its category', () => {
		expect(countPrograms('coaching')).toBe(3);
		expect(countPrograms('community')).toBe(2);
		expect(countPrograms('all')).toBe(5);
		// The retreat is a community program, and it is counted.
		expect(programs.find((program) => program.id === retreat.programId)?.category).toBe('community');
		expect(countPrograms('community')).toBe(gridPrograms('community').length + 1);
		expect(countPrograms('coaching')).toBe(gridPrograms('coaching').length);
	});

	it('follows the list it is given', () => {
		const fewer = programs.filter((program) => program.id !== 'club');
		expect(countPrograms('all', fewer)).toBe(4);
		expect(ids(gridPrograms('community', fewer))).toEqual([]);
		expect(isRetreatVisible('community', fewer)).toBe(true);
		expect(isRetreatVisible('all', fewer, 'intro')).toBe(true);
		expect(ids(gridPrograms('all', fewer, 'intro'))).not.toContain('intro');
	});
});

describe('filterLabel', () => {
	it('replaces a written count with the real one', () => {
		expect(filterLabel('All Offerings (5)', 7)).toBe('All Offerings (7)');
	});

	it('leaves a label without a count alone', () => {
		expect(filterLabel('Club & Retreat', 2)).toBe('Club & Retreat');
		expect(filterLabel('1-on-1 & 3-Month Programs', 3)).toBe('1-on-1 & 3-Month Programs');
	});

	it('only touches a count at the end', () => {
		expect(filterLabel('Top (3) Picks', 9)).toBe('Top (3) Picks');
	});

	it('gives every tab in site.ts a label that agrees with the data', () => {
		// Counted here with a plain filter, not with the functions under test.
		const expected = {
			all: programs.length,
			coaching: programs.filter((program) => program.category === 'coaching').length,
			community: programs.filter((program) => program.category === 'community').length
		};
		expect(expected.all).toBe(expected.coaching + expected.community);
		expect(programsSection.filters.map((filter) => filter.id).sort()).toEqual(
			Object.keys(expected).sort()
		);

		for (const { id, label } of programsSection.filters) {
			expect(countPrograms(id)).toBe(expected[id]);
			const shown = filterLabel(label, countPrograms(id));
			const name = label.replace(/\s*\(\d+\)\s*$/, '');
			expect(name.length).toBeGreaterThan(0);
			// A label written with a count shows the real one; any other is untouched.
			expect(shown).toBe(name === label ? label : `${name} (${expected[id]})`);
		}
	});

	it('corrects a stale count written on a tab', () => {
		const stale = programs.length + 3;
		expect(filterLabel(`Everything (${stale})`, countPrograms('all'))).toBe(
			`Everything (${programs.length})`
		);
	});
});
