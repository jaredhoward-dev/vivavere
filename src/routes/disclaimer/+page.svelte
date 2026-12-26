<script lang="ts">
	import LegalPage from '#lib/components/LegalPage.svelte';
	import { legal, site } from '#lib/site.ts';

	const { title, description } = legal.disclaimer;
	const { updated, updatedIso } = legal;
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
		diagnose or treat medical conditions, and I do not prescribe or change medication. Coaching
		with me does not create a doctor–patient or dietitian–client relationship.
	</p>

	<h2>Talk to your doctor first</h2>
	<p>
		Please talk to your doctor before you change the way you eat. This matters most if you have a
		medical condition, take medication, or are pregnant or nursing. Coaching works alongside your
		medical care and does not replace it. Do not stop or change a treatment, or put off seeing
		your doctor, because of something you read here or heard in a session.
	</p>

	<h2>Food, allergies and movement</h2>
	<p>
		In-person sessions and retreats can include food, herbal teas and gentle movement.
	</p>
	<ul>
		<li>
			Please tell me about any allergies or dietary restrictions before any event where food is
			served.
		</li>
		<li>
			If you are pregnant, nursing or taking medication, check with your doctor or pharmacist
			about herbal teas before you drink them.
		</li>
		<li>Take part in movement at your own pace, and stop if something does not feel right.</li>
	</ul>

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
