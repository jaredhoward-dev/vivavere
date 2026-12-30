<script lang="ts">
	// Dev-only switcher for comparing motion levels on localhost. The layout
	// renders it only under `pnpm dev`; it is removed once a level is chosen.
	import { onMount } from 'svelte';
	import {
		applyMotion,
		motionLevels,
		saveMotion,
		savedMotion,
		startParallax,
		type MotionLevel
	} from '#lib/motion.ts';

	let level = $state<MotionLevel>('lively');
	let stopParallax: (() => void) | undefined;

	// Reload so the new level's entrances replay from the top.
	function choose(next: MotionLevel): void {
		saveMotion(next);
		window.scrollTo(0, 0);
		location.reload();
	}

	onMount(() => {
		level = savedMotion();
		return () => stopParallax?.();
	});

	$effect(() => {
		applyMotion(level);
		stopParallax?.();
		stopParallax = level === 'bold' ? startParallax() : undefined;
	});
</script>

<div
	class="fixed bottom-4 left-4 z-50 flex items-center gap-1 p-1 rounded-full bg-charcoal/90 text-white text-xs shadow-card backdrop-blur-sm"
>
	<span class="px-2 font-semibold opacity-70">Motion</span>
	{#each motionLevels as option (option)}
		<button
			type="button"
			onclick={() => choose(option)}
			class={[
				'px-3 py-1.5 rounded-full capitalize transition-colors',
				option === level ? 'bg-white text-charcoal' : 'hover:bg-white/15'
			]}>{option}</button
		>
	{/each}
</div>
