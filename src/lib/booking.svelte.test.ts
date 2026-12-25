import { beforeEach, describe, expect, it } from 'vitest';
import { booking } from './booking.svelte.ts';

describe('booking', () => {
	beforeEach(() => {
		booking.open('intro');
		booking.close();
	});

	it('starts closed', () => {
		expect(booking.isOpen).toBe(false);
	});

	it('opens on the program asked for', () => {
		booking.open('retreat');
		expect(booking.isOpen).toBe(true);
		expect(booking.programId).toBe('retreat');
	});

	it('switches program when opened again', () => {
		booking.open('club');
		booking.open('alignment');
		expect(booking.isOpen).toBe(true);
		expect(booking.programId).toBe('alignment');
	});

	it('closes and keeps the last program', () => {
		booking.open('foundations');
		booking.close();
		expect(booking.isOpen).toBe(false);
		expect(booking.programId).toBe('foundations');
	});

	it('works when its methods are passed as bare handlers', () => {
		const { open, close } = booking;
		open('club');
		expect(booking.isOpen).toBe(true);
		expect(booking.programId).toBe('club');
		close();
		expect(booking.isOpen).toBe(false);
	});
});
