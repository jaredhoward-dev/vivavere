<script lang="ts">
	// The microgreens mark (brand/sprout.svg, served as /sprout.svg). It is
	// drawn in full colour and sits on a pastel blue tile in the header and
	// footer. Decorative: the brand name always sits beside it as text.
	interface Props {
		class?: string;
	}

	let { class: className = 'w-6 h-6' }: Props = $props();
</script>

<img src="/sprout.svg" alt="" class={className} width="200" height="200" decoding="async" />
