<script lang="ts">
	import LegalPage from '#lib/components/LegalPage.svelte';
	import { site } from '#lib/site.ts';

	const title = 'Disclaimer';
	const description = `${site.name} offers nutrition coaching: education and support, not medical advice, diagnosis or treatment. I am a nutrition coach, not a registered dietitian or physician.`;
	const updated = 'December 25, 2026';
	const updatedIso = '2026-12-25';
</script>

<LegalPage {title} {description} {updated} {updatedIso}>
	<h2>Coaching is not medical advice</h2>
	<p>
		{site.name} offers nutrition coaching. Coaching is education and support. It is not medical
		advice, diagnosis or treatment, and nothing on this website or in a coaching session should be
		taken as any of those.
	</p>

	<h2>Who I am, and who I am not</h2>
	<p>
		I am a nutrition coach. I am not a registered dietitian and I am not a physician. I do not
		diagnose or treat medical conditions, and I do not prescribe or change medication.
	</p>

	<h2>Talk to your doctor first</h2>
	<p>
		Please talk to your doctor before you change the way you eat. This matters most if you have a
		medical condition, take medication, or are pregnant or nursing. Coaching works alongside your
		medical care and does not replace it. Do not stop or change a treatment, or put off seeing
		your doctor, because of something you read here or heard in a session.
	</p>

	<h2>Results vary</h2>
	<p>
		Everyone’s body, history and circumstances are different. Results vary from person to person,
		and I do not guarantee any result.
	</p>

	<h2>In an emergency</h2>
	<p>
		This website and my coaching are not for emergencies. If you think you may be having a medical
		emergency, call your local emergency services right away.
	</p>

	<h2>Questions</h2>
	<p>
		If you are not sure whether coaching is right for your situation, write to me at
		<a href="mailto:{site.email}">{site.email}</a> before booking.
	</p>
</LegalPage>
