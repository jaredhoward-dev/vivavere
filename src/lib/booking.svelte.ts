import type { ProgramId } from '#lib/site.ts';

// Shared state for the inquiry form: any button on the page opens it on a
// program, and BookingModal (rendered once, in the layout) reads it.
//
// `open` and `close` are arrow properties so they can be passed straight to an
// event handler (`onclick={booking.close}`) without losing `this`.
class Booking {
	isOpen = $state(false);
	/** The program the form is preselected to; kept after close. */
	programId = $state<ProgramId>('intro');

	open = (id: ProgramId): void => {
		this.programId = id;
		this.isOpen = true;
	};

	close = (): void => {
		this.isOpen = false;
	};
}

export const booking = new Booking();
