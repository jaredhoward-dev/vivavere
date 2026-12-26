import type { ProgramFilter } from '#lib/site.ts';

// Shared state for the program filter tabs. Programs.svelte sets it and draws
// the grid from it; Retreat.svelte, a sibling on the page, reads it to hide
// its card when the active tab leaves the retreat out. What each tab shows is
// decided in programs.ts.
//
// `select` and `reset` are arrow properties so they keep `this` when passed
// to a handler.
class ProgramFilterState {
	active = $state<ProgramFilter>('all');

	select = (filter: ProgramFilter): void => {
		this.active = filter;
	};

	/** Back to every program: a link to a filtered-out section calls this. */
	reset = (): void => {
		this.active = 'all';
	};
}

export const programFilter = new ProgramFilterState();
