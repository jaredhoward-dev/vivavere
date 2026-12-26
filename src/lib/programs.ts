// Pure filtering for the program cards. The filter tabs (Programs.svelte), the
// card grid and the retreat card (Retreat.svelte) all ask these functions what
// to show, so the rule lives in one place and is tested without a browser.

import {
	programs,
	retreat,
	type Program,
	type ProgramFilter,
	type ProgramId
} from '#lib/site.ts';

/** Whether a program belongs under a filter tab. `all` matches everything. */
export function matchesFilter(program: Pick<Program, 'category'>, filter: ProgramFilter): boolean {
	return filter === 'all' || program.category === filter;
}

/** Every program a filter tab shows, the retreat included, in data order. */
export function filterPrograms(
	filter: ProgramFilter,
	all: readonly Program[] = programs
): Program[] {
	return all.filter((program) => matchesFilter(program, filter));
}

/**
 * The programs drawn as grid cards under a filter. The retreat is never one of
 * them: it has its own full-width card.
 */
export function gridPrograms(
	filter: ProgramFilter,
	all: readonly Program[] = programs,
	retreatId: ProgramId = retreat.programId
): Program[] {
	return filterPrograms(filter, all).filter((program) => program.id !== retreatId);
}

/** Whether the full-width retreat card shows under a filter. */
export function isRetreatVisible(
	filter: ProgramFilter,
	all: readonly Program[] = programs,
	retreatId: ProgramId = retreat.programId
): boolean {
	return filterPrograms(filter, all).some((program) => program.id === retreatId);
}

/** How many programs a filter tab shows, the retreat included. */
export function countPrograms(filter: ProgramFilter, all: readonly Program[] = programs): number {
	return filterPrograms(filter, all).length;
}

/** A count in brackets at the end of a tab label: "All Offerings (5)". */
const TRAILING_COUNT = /\s*\(\d+\)\s*$/;

/**
 * A tab label with its count taken from the data. A label written with a count
 * ("All Offerings (5)") has that number replaced by `count`, so it cannot go
 * stale when a program is added; a label without one is returned unchanged.
 */
export function filterLabel(label: string, count: number): string {
	return TRAILING_COUNT.test(label) ? `${label.replace(TRAILING_COUNT, '')} (${count})` : label;
}
