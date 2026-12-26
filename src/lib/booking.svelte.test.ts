import { beforeEach, describe, expect, it, vi } from 'vitest';

// `booking` is a module-level singleton, so every test loads its own copy of
// the module: nothing a test does leaks into the next, and the initial state
// is the one a visitor's page starts with, not one a previous test left.
async function freshBooking() {
	const { booking } = await import('./booking.svelte.ts');
	return booking;
}

describe('booking', () => {
	beforeEach(() => {
		vi.resetModules();
	});

	it('starts closed, preselected to the intro consult', async () => {
		const booking = await freshBooking();
		expect(booking.isOpen).toBe(false);
		expect(booking.programId).toBe('intro');
	});

	it('gives each fresh module its own state', async () => {
		const first = await freshBooking();
		first.open('retreat');
		vi.resetModules();
		const second = await freshBooking();
		expect(second).not.toBe(first);
		expect(second.isOpen).toBe(false);
		expect(second.programId).toBe('intro');
	});

	it('opens on the program asked for', async () => {
		const booking = await freshBooking();
		booking.open('retreat');
		expect(booking.isOpen).toBe(true);
		expect(booking.programId).toBe('retreat');
	});

	it('switches program when opened again while open', async () => {
		const booking = await freshBooking();
		booking.open('club');
		booking.open('alignment');
		expect(booking.isOpen).toBe(true);
		expect(booking.programId).toBe('alignment');
	});

	it('closes and keeps the last program', async () => {
		const booking = await freshBooking();
		booking.open('foundations');
		booking.close();
		expect(booking.isOpen).toBe(false);
		expect(booking.programId).toBe('foundations');
	});

	it('reopens on another program after a close', async () => {
		const booking = await freshBooking();
		booking.open('foundations');
		booking.close();
		booking.open('club');
		expect(booking.isOpen).toBe(true);
		expect(booking.programId).toBe('club');
	});

	it('stays closed when closed twice or before any open', async () => {
		const booking = await freshBooking();
		booking.close();
		expect(booking.isOpen).toBe(false);
		expect(booking.programId).toBe('intro');
		booking.open('club');
		booking.close();
		booking.close();
		expect(booking.isOpen).toBe(false);
	});

	it('works when its methods are passed as bare handlers', async () => {
		const booking = await freshBooking();
		const { open, close } = booking;
		open('club');
		expect(booking.isOpen).toBe(true);
		expect(booking.programId).toBe('club');
		close();
		expect(booking.isOpen).toBe(false);
	});
});
