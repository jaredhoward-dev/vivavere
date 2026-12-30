// Scroll motion for the home page. `use:reveal` marks an element that fades and
// rises into place the first time it scrolls into view; `index` staggers it
// behind its siblings. The hidden starting state lives in app.css under
// `html.motion-ready`, which only this module adds: without JavaScript, or
// with reduced motion asked for, everything is simply shown.
import type { Action } from 'svelte/action';

/** How much the page moves. Chosen in the dev-only switcher while comparing. */
export type MotionLevel = 'off' | 'gentle' | 'lively' | 'bold';
export const motionLevels: readonly MotionLevel[] = ['off', 'gentle', 'lively', 'bold'];
export const defaultMotion: MotionLevel = 'lively';

const storageKey = 'vv-motion-preview';

let observer: IntersectionObserver | undefined;

function getObserver(): IntersectionObserver {
	observer ??= new IntersectionObserver(
		(entries) => {
			for (const entry of entries) {
				if (!entry.isIntersecting) continue;
				entry.target.classList.add('is-in');
				observer?.unobserve(entry.target);
			}
		},
		{ rootMargin: '0px 0px -8% 0px', threshold: 0.12 }
	);
	return observer;
}

export const reveal: Action<HTMLElement, number | undefined> = (node, index = 0) => {
	node.dataset.reveal = '';
	node.style.setProperty('--reveal-i', String(index));
	if (typeof IntersectionObserver === 'undefined') {
		node.classList.add('is-in');
		return;
	}
	getObserver().observe(node);
	return {
		destroy() {
			observer?.unobserve(node);
		}
	};
};

/** Applies a level to <html> and starts the hidden-until-seen state. */
export function applyMotion(level: MotionLevel): void {
	const root = document.documentElement;
	root.dataset.motion = level;
	const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	root.classList.toggle('motion-ready', level !== 'off' && !reduced);
}

export function savedMotion(): MotionLevel {
	const saved = localStorage.getItem(storageKey);
	return motionLevels.includes(saved as MotionLevel) ? (saved as MotionLevel) : defaultMotion;
}

export function saveMotion(level: MotionLevel): void {
	localStorage.setItem(storageKey, level);
}

/** Bold only: background shapes drift against the scroll. */
export function startParallax(): () => void {
	let frame = 0;
	const update = () => {
		frame = 0;
		document.documentElement.style.setProperty('--scroll-y', String(window.scrollY));
	};
	const onScroll = () => {
		if (!frame) frame = requestAnimationFrame(update);
	};
	window.addEventListener('scroll', onScroll, { passive: true });
	update();
	return () => {
		window.removeEventListener('scroll', onScroll);
		if (frame) cancelAnimationFrame(frame);
	};
}
