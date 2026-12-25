import type { ProgramFilter } from '#lib/site.ts';

// Shared state for the program filter tabs. Programs.svelte sets it and draws
// the grid from it; Retreat.svelte, a sibling on the page, reads it to hide
// its card when the active tab leaves the retreat out. What each tab shows is
// decided in programs.ts.
//
// `select` is an arrow property so it keeps `this` when passed to a handler.
class ProgramFilterState {
	active = $state<ProgramFilter>('all');

	select = (filter: ProgramFilter): void => {
		this.active = filter;
	};
}

export const programFilter = new ProgramFilterState();
