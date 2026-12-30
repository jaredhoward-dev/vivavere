// Scroll motion for the home page. `use:reveal` marks an element that fades and
// rises into place the first time it scrolls into view; `index` staggers it
// behind its siblings. The hidden starting state lives in app.css under
// `html.motion-ready`, which only this module adds: without JavaScript, or
// with reduced motion asked for, everything is simply shown.
import type { Action } from 'svelte/action';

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

/** Starts the hidden-until-seen state and the ambient motion. */
export function startMotion(): void {
	const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	document.documentElement.classList.toggle('motion-ready', !reduced);
}
