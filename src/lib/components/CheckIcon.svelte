<script lang="ts">
	// The tick beside each feature in a program card. Decorative: the feature
	// text carries the meaning. Colour comes from the caller's text class.
	let { class: className = '' }: { class?: string } = $props();
</script>

<svg
	class="w-4 h-4 shrink-0 mt-0.5 {className}"
	fill="none"
	stroke="currentColor"
	viewBox="0 0 24 24"
	aria-hidden="true"
	focusable="false"
>
	<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M5 13l4 4L19 7" />
</svg>
