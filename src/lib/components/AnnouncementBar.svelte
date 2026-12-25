<script lang="ts">
	// The strip above the header. The underlined phrase is a real button, so it
	// is reachable by keyboard; it opens the inquiry form on the retreat.
	import { booking } from '#lib/booking.svelte.ts';
	import { announcement } from '#lib/site.ts';
</script>

<aside
	aria-label="Announcement"
	class="bg-sage-dark text-white text-xs sm:text-sm py-2.5 px-4 text-center sm:tracking-wide"
>
	<p class="text-balance">
		<span
			aria-hidden="true"
			class="hidden sm:inline-block w-2 h-2 mr-1.5 rounded-full bg-tide-soft animate-pulse align-middle"
		></span>
		<!-- On a phone the sentence is three phrases, one per line: the button is
		     an inline-block and cannot wrap, so the browser's own breaks left a
		     stray word. From sm it is one sentence again; the copy carries its own
		     spaces around the button, so the tags stay tight against it. -->
		<span class="block sm:inline">{announcement.before}</span><button
			type="button"
			onclick={() => booking.open(announcement.programId)}
			class="font-semibold underline decoration-tide-soft underline-offset-4 cursor-pointer rounded-sm hover:decoration-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
			>{announcement.linkLabel}</button
		><span class="block sm:inline">{announcement.after}</span>
	</p>
</aside>
