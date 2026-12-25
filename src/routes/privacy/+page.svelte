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
		Reading this website collects nothing about you beyond the standard request information my
		hosting provider needs to deliver pages, described below. The site receives something you
		typed only when you submit the booking form, which has its own section below.
	</p>
	<ul>
		<li>It sets no cookies.</li>
		<li>It has no analytics, advertising or tracking scripts.</li>
		<li>It has no accounts and no sign-in.</li>
		<li>
			Its fonts, images and scripts are served from this site, so your browser is not sent to
			another company to load a page.
		</li>
	</ul>

	<h2>Hosting</h2>
	<p>
		The site is hosted with Amazon Web Services, using its CloudFront and S3 services. To deliver
		a page to you, the hosting provider processes standard request data such as your IP address,
		your browser’s user agent, the page you asked for and the time of the request. Standard access
		logs containing that data may be kept. I do not use them to identify or profile visitors.
	</p>

	<h2>The booking form</h2>
	<p>
		Nothing you type into the booking form leaves your browser until you submit it. When you do,
		the website sends me what you entered:
	</p>
	<ul>
		<li>the program you chose,</li>
		<li>your name,</li>
		<li>your email address,</li>
		<li>your preferred start date or session time, if you gave one,</li>
		<li>what you wrote about your goals, if you wrote anything.</li>
	</ul>
	<p>I ask for these so that I can reply to you and arrange your booking.</p>
	<p>
		The form goes to a small program that I run on Amazon Web Services in the United States. It
		checks the request and then sends two emails. One brings your request to me. The other is a
		confirmation to the email address you gave, so you know your request arrived. The confirmation
		does not repeat what you wrote; it names only the program you chose.
	</p>
	<p>
		This website keeps no database of booking requests. Once those emails are sent, your request
		exists as an email in my mailbox and as the confirmation in yours.
	</p>
	<p>
		Please leave diagnoses, medications and medical history out of the form. What you write
		there is sent to me by email, and email is not a secure way to send health details.
	</p>

	<h2>Spam protection</h2>
	<p>
		To keep automated spam out, the form has a hidden field that people never see, and it checks
		how quickly the form was filled in. A request that fails either check is discarded and is not
		sent to me.
	</p>
	<p>
		The site also limits how many requests can arrive from one internet connection, and how many
		confirmations can go to one email address, in a short time. To count them, it keeps
		short-lived counters, each labelled with a scrambled, one-way code made from your IP address
		or from the email address you gave. The form does not save the IP address itself. Each
		counter is set to expire after about a day, and the system removes expired counters
		automatically, usually within a few days after that.
	</p>
	<p>The form uses no CAPTCHA and no outside anti-spam service.</p>

	<h2>Technical logs</h2>
	<p>
		The program behind the form keeps a technical log so that I can tell it is working. An entry
		records that a request arrived, when, and whether it went through. It does not contain your
		name, your email address or anything you wrote. These logs are deleted automatically after
		thirty days.
	</p>

	<h2>Email</h2>
	<p>
		When you email me, or send me the booking form, I receive your email address and whatever
		you chose to write. My email is handled by an email hosting provider, which stores those
		messages on my behalf.
	</p>
	<p>
		Ordinary email is not encrypted end to end, so please do not send sensitive medical details
		by email.
	</p>
	<p>
		{site.name} is a nutrition coaching business, not a healthcare provider. Please do not email
		me medical records.
	</p>

	<h2>If an email cannot be delivered</h2>
	<p>
		If an email from this site to your address bounces because the address does not accept mail,
		or the sending service is told the email was marked as spam, it keeps that address on a
		do-not-send list for my account so that the site does not email it again. The address stays
		on that list, which Amazon Web Services keeps for my account, until it is taken off. If your
		address is on that list and you would like it removed, write to me.
	</p>

	<h2>Who handles your information</h2>
	<p>Two companies process information for me so that the site and my email work:</p>
	<ul>
		<li>
			Amazon Web Services hosts the site, runs the program behind the booking form, sends its
			emails and holds the counters and logs described above. The form’s program and its email
			sending run in the United States.
		</li>
		<li>My email hosting provider stores the messages in my mailbox.</li>
	</ul>
	<p>
		I do not give your booking request to anyone else, except the two companies above that
		handle it for me, or if the law requires me to.
	</p>

	<h2>Booking links</h2>
	<p>
		The link for picking a time takes you away from this site to Linktree, and from there to the
		scheduling tool it links to. Those are separate companies with their own privacy policies, and
		what you enter there is handled under their terms, not this page.
	</p>

	<h2>How I use what you send me</h2>
	<p>
		I use the information you send me, through the booking form or by email, to reply to you and,
		if you become a client, to coach you. I do not sell your information or share it for
		advertising.
	</p>

	<h2>How long I keep it</h2>
	<p>
		I keep booking requests and other emails from you for as long as I need them to reply to you
		and to work with you. I delete them sooner if you ask me to.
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
		<a href="mailto:{site.email}">{site.email}</a>. That includes a booking request you sent
		through the form. I will reply as soon as I reasonably can.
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
