<script lang="ts">
	// The strip above the header. The underlined phrase is a real button, so it
	// is reachable by keyboard; it opens the inquiry form on the retreat.
	import { booking } from '#lib/booking.svelte.ts';
	import { announcement } from '#lib/site.ts';
</script>

<aside
	aria-label="Announcement"
	class="bg-sage-dark text-white text-xs sm:text-sm py-2.5 px-4 text-center tracking-wide"
>
	<p>
		<span
			aria-hidden="true"
			class="inline-block w-2 h-2 mr-1.5 rounded-full bg-tide-soft animate-pulse align-middle"
		></span>
		<!-- Kept on one line: the copy carries its own spaces around the button. -->
		{announcement.before}<button
			type="button"
			onclick={() => booking.open(announcement.programId)}
			class="font-semibold underline decoration-tide-soft underline-offset-4 cursor-pointer rounded-sm hover:decoration-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
			>{announcement.linkLabel}</button
		>{announcement.after}
	</p>
</aside>
