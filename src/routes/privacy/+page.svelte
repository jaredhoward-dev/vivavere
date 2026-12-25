<script lang="ts">
	import LegalPage from '#lib/components/LegalPage.svelte';
	import { legal, site } from '#lib/site.ts';

	const { title, description } = legal.privacy;
	const { updated, updatedIso } = legal;
</script>

<LegalPage {title} {description} {updated} {updatedIso}>
	<p>
		I am the nutrition coach behind {site.name}, and I run this website. This page explains, in
		plain terms, what happens to information about you when you visit the site or get in touch.
	</p>

	<h2>What this website collects</h2>
	<p>
		This website collects nothing about you beyond the standard request information my hosting
		provider needs to deliver pages, described below.
	</p>
	<ul>
		<li>It sets no cookies.</li>
		<li>It has no analytics, advertising or tracking scripts.</li>
		<li>It has no accounts and no sign-in.</li>
		<li>
			Its fonts and images are served from this site, so your browser is not sent to another
			company to load a page.
		</li>
	</ul>

	<h2>Hosting</h2>
	<p>
		The site is hosted with Amazon Web Services, using its CloudFront and S3 services. To deliver
		a page to you, the hosting provider processes standard request data such as your IP address,
		your browser’s user agent, the page you asked for and the time of the request. Standard access
		logs containing that data may be kept. I do not use them to identify or profile visitors.
	</p>

	<h2>The inquiry form</h2>
	<p>
		The booking inquiry form runs entirely in your browser. When you submit it, it opens your own
		email app with a message already written from what you typed. The website does not send that
		message and does not store or receive anything you type into the form. Your information
		reaches me only if you press send in your email app.
	</p>

	<h2>Email</h2>
	<p>
		When you email me, I receive your email address and whatever you choose to write. My email is
		handled by an email hosting provider, which stores those messages on my behalf.
	</p>
	<p>
		Ordinary email is not encrypted end to end, so please do not send sensitive medical details
		by email.
	</p>
	<p>
		{site.name} is a nutrition coaching business, not a healthcare provider. Please do not email
		me medical records.
	</p>

	<h2>Booking links</h2>
	<p>
		The link for picking a time takes you away from this site to Linktree, and from there to the
		scheduling tool it links to. Those are separate companies with their own privacy policies, and
		what you enter there is handled under their terms, not this page.
	</p>

	<h2>How I use what you send me</h2>
	<p>
		I use the information you email me to reply to you and, if you become a client, to coach
		you. I do not sell your information or share it for advertising.
	</p>

	<h2>If you become a client</h2>
	<p>
		To coach you, I keep what you share with me: your contact details, your goals, notes from
		sessions, and records of payment. I keep it for as long as I am coaching you and for a
		reasonable period afterwards for my records, and then I delete it. Only I have access to it.
		You can ask me at any time what I hold about you, or ask me to delete it.
	</p>

	<h2>Seeing or deleting your information</h2>
	<p>
		You can ask me what information I hold about you, or ask me to delete it, by writing to
		<a href="mailto:{site.email}">{site.email}</a>. I will reply as soon as I reasonably can.
	</p>

	<h2>Children</h2>
	<p>
		This site is intended for adults and is not directed at children. I do not knowingly collect
		information from children. If you believe a child has sent me personal information, please
		email me and I will delete it.
	</p>

	<h2>Changes to this page</h2>
	<p>
		If what this page describes changes, I will update the page and the date at the top.
	</p>

	<h2>Contact</h2>
	<p>
		Questions about any of this are welcome at
		<a href="mailto:{site.email}">{site.email}</a>.
	</p>
</LegalPage>
