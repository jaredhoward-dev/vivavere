<script lang="ts">
	// The leaf-and-wave mark. `color` is the header version (sage leaf, tide
	// waves); `light` is the single-colour version for dark grounds (footer).
	// Decorative: the brand name always sits beside it as text.
	interface Props {
		class?: string;
		tone?: 'color' | 'light';
	}

	let { class: className = 'w-6 h-6', tone = 'color' }: Props = $props();
</script>

<svg
	class={className}
	viewBox="0 0 32 32"
	fill="none"
	xmlns="http://www.w3.org/2000/svg"
	aria-hidden="true"
	focusable="false"
>
	{#if tone === 'light'}
		<path
			d="M16 4C11 9 9 15 11 21C16 19 20 14 21 7C19.5 5.5 17.5 4.5 16 4Z"
			fill="#D8E8EE"
			fill-opacity="0.4"
			stroke="#D8E8EE"
			stroke-width="1.8"
		/>
		<path
			d="M5 24C8.5 21.5 12.5 21.5 16 24C19.5 26.5 23.5 26.5 27 24"
			stroke="#D8E8EE"
			stroke-width="2"
			stroke-linecap="round"
		/>
	{:else}
		<path
			d="M16 4C11 9 9 15 11 21C16 19 20 14 21 7C19.5 5.5 17.5 4.5 16 4Z"
			fill="#7C9082"
			fill-opacity="0.35"
			stroke="#5F7464"
			stroke-width="1.8"
			stroke-linecap="round"
			stroke-linejoin="round"
		/>
		<path
			d="M5 24C8.5 21.5 12.5 21.5 16 24C19.5 26.5 23.5 26.5 27 24"
			stroke="#6B9AC4"
			stroke-width="2"
			stroke-linecap="round"
		/>
		<path
			d="M7 27.5C10 25.8 13 25.8 16 27.5C19 29.2 22 29.2 25 27.5"
			stroke="#6B9AC4"
			stroke-width="1.5"
			stroke-linecap="round"
			stroke-opacity="0.65"
		/>
	{/if}
</svg>
