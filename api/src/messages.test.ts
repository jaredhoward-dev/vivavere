import { describe, expect, it } from 'vitest';
import { programs } from '../../src/lib/site.ts';
import {
	clientConfirmation,
	escapeHtml,
	MAX_SUBJECT_LENGTH,
	ownerNotification,
	sesAddress,
	UNVERIFIED_NOTICE,
	type Inquiry
} from './messages.ts';

const inquiry: Inquiry = {
	programId: 'intro',
	name: 'Ada Example',
	email: 'ada@example.org',
	preferred: 'Tuesday mornings',
	goals: 'More energy\nand better sleep'
};

describe('escapeHtml', () => {
	it('escapes the five characters that matter in text and attributes', () => {
		expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe('&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
	});
});

describe('sesAddress', () => {
	it('keeps an ASCII address as it is', () => {
		expect(sesAddress('ada+tag@example.org')).toBe('ada+tag@example.org');
	});

	it('writes a domain in another script in its ASCII form', () => {
		expect(sesAddress('ada@bücher.example')).toBe('ada@xn--bcher-kva.example');
	});

	it('returns null for a local part outside ASCII, or no address at all', () => {
		expect(sesAddress('zoë@example.org')).toBeNull();
		expect(sesAddress('@example.org')).toBeNull();
		expect(sesAddress('nobody')).toBeNull();
	});

	it('keeps the local part exactly as typed, tag, dots and capitals included', () => {
		expect(sesAddress('V.Ictim+1@gmail.com')).toBe('V.Ictim+1@gmail.com');
		expect(sesAddress('a/b?c#d%e@example.org')).toBe('a/b?c#d%e@example.org');
		expect(sesAddress('ada@Example.ORG')).toBe('ada@example.org');
		expect(sesAddress('ada@xn--bcher-kva.example')).toBe('ada@xn--bcher-kva.example');
	});

	// A domain is read the way a URL's host is, which stops at `/`, `?` and `#`
	// and decodes `%`: the address sent to would not be the one typed.
	it.each([
		'jane@evil.example#.gmail.com',
		'jane@evil.example/.gmail.com',
		'jane@evil.example?.gmail.com',
		'a@ex%61mple.com',
		'a@bücher.example#.example.org',
		'a@b%C3%BCcher.example',
		'a@example.com:25',
		'a@exam\tple.com',
		'a@exam\nple.com',
		'a@example.com\\x',
		'a@1.22'
	])('returns null for %j: the domain would not be sent to as typed', (address) => {
		expect(sesAddress(address)).toBeNull();
	});
});

describe('ownerNotification', () => {
	it('carries the request in the subject and the text', () => {
		const mail = ownerNotification(inquiry, true);
		expect(mail.subject).toBe('Booking request: Introductory Consult — Free (Ada Example)');
		expect(mail.text).toBe(
			[
				'A new booking request came in through the website.',
				'The details below were typed by a visitor to the website and have not been checked.',
				'',
				'Program: Introductory Consult — Free',
				'Name: Ada Example',
				'Email: ada@example.org',
				'Preferred time: Tuesday mornings',
				'',
				'Goals:',
				'More energy',
				'and better sleep',
				'',
				'Reply to this email to answer: your reply goes to the address above.',
				''
			].join('\n')
		);
	});

	it('says up front, in both parts, that a visitor typed the details and nobody checked them', () => {
		const mail = ownerNotification(inquiry, true);
		expect(mail.text.split('\n')[1]).toBe(UNVERIFIED_NOTICE);
		expect(mail.text.indexOf(UNVERIFIED_NOTICE)).toBeLessThan(mail.text.indexOf('Program:'));
		expect(mail.html).toContain(UNVERIFIED_NOTICE);
		expect(mail.html.indexOf(UNVERIFIED_NOTICE)).toBeLessThan(mail.html.indexOf('<table'));
	});

	it('keeps the full booking label, price included', () => {
		const mail = ownerNotification({ ...inquiry, programId: 'foundations' }, true);
		expect(mail.subject).toContain('Foundations (3-Month Consult) — $150 / mo');
		expect(mail.text).toContain('Program: Foundations (3-Month Consult) — $150 / mo');
	});

	it('leaves out the optional fields when they are empty', () => {
		const mail = ownerNotification({ ...inquiry, preferred: '', goals: '' }, true);
		expect(mail.text).not.toContain('Preferred time');
		expect(mail.text).not.toContain('Goals');
		expect(mail.html).not.toContain('Preferred time');
		expect(mail.html).not.toContain('Goals');
	});

	it('says so when a reply would not reach the visitor', () => {
		const mail = ownerNotification(inquiry, false);
		expect(mail.text).toContain('Replying to this email will not reach them');
		expect(mail.text).not.toContain('Reply to this email to answer');
	});

	it('escapes every visitor value in the HTML part', () => {
		const hostile = '<script>alert("x")</script> & <img src=x onerror=\'y\'>';
		const mail = ownerNotification({ ...inquiry, name: hostile, preferred: hostile, goals: `${hostile}\n</p><a href="https://evil.example">x</a>` }, true);
		expect(mail.html).not.toMatch(/<script|<img|<a |onerror='/);
		expect(mail.html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &lt;img src=x onerror=&#39;y&#39;&gt;');
		expect(mail.html).toContain('&lt;/p&gt;&lt;a href=&quot;https://evil.example&quot;&gt;x&lt;/a&gt;');
		// Only the template's own tags are left.
		const tags = new Set(Array.from(mail.html.matchAll(/<\/?([a-z0-9!]+)/gi), (match) => match[1].toLowerCase()));
		expect([...tags].sort()).toEqual(['!doctype', 'body', 'br', 'head', 'html', 'meta', 'p', 'table', 'td', 'th', 'title', 'tr']);
	});

	it('keeps the goals’ line breaks in the HTML part', () => {
		expect(ownerNotification(inquiry, true).html).toContain('More energy<br>\nand better sleep');
	});

	it('keeps the subject to one capped line', () => {
		const long = ownerNotification({ ...inquiry, name: `${'N'.repeat(200)} 🌱` }, true).subject;
		expect(long.length).toBeLessThanOrEqual(MAX_SUBJECT_LENGTH);
		expect(long.endsWith('…)')).toBe(true);
		const broken = ownerNotification({ ...inquiry, name: 'Ada\r\nBcc: victim@example.net' }, true).subject;
		expect(broken).not.toMatch(/[\r\n]/);
		for (const program of programs) {
			const subject = ownerNotification({ ...inquiry, programId: program.id, name: 'N'.repeat(120) }, true).subject;
			expect(subject.length).toBeLessThanOrEqual(MAX_SUBJECT_LENGTH);
			expect(subject).toContain(program.bookingLabel);
		}
	});

	it('never cuts a surrogate pair in half', () => {
		const subject = ownerNotification({ ...inquiry, name: '🌱'.repeat(100) }, true).subject;
		expect(subject.isWellFormed()).toBe(true);
	});
});

describe('clientConfirmation', () => {
	it('reads as the coach, names the program plainly and greets everyone the same way', () => {
		const mail = clientConfirmation(inquiry);
		expect(mail.subject).toBe('Your booking request to Viva Vere');
		expect(mail.text).toBe(
			[
				'Hello,',
				'',
				'Thank you for getting in touch. I received your booking request for:',
				'',
				'Introductory Consult',
				'',
				'I will reply by email to talk through the next step with you. If there is anything you would like to add before then, just reply to this email and it will reach me.',
				'',
				'If you did not make this request, someone may have typed your address by mistake, and you can ignore this email.',
				'',
				'Warmly,',
				'Viva Vere',
				'Nutrition & Wellness Coaching',
				''
			].join('\n')
		);
		expect(mail.html).toContain('>Hello,</p>');
	});

	it('names every program by its plain name, never the booking label or a price', () => {
		for (const program of programs) {
			const mail = clientConfirmation({ programId: program.id });
			expect(mail.text.split('\n')[4]).toBe(program.name);
			expect(mail.html).toContain(`>${escapeHtml(program.name)}</p>`);
			// No amount, no digit at all, in what is read as text.
			expect(`${mail.subject}\n${mail.text}`).not.toMatch(/\d/);
			for (const part of [mail.subject, mail.text, mail.html]) {
				expect(part).not.toMatch(/[$€£]|\bfree\b|\/ ?mo\b|per month|price|cost/i);
				// Where the label differs from the name, the label is not there.
				if (program.bookingLabel !== program.name) expect(part).not.toContain(escapeHtml(program.bookingLabel));
				if (program.price) expect(part).not.toContain(program.price);
			}
		}
	});

	it('carries nothing the visitor typed, however it is typed', () => {
		const baseline = clientConfirmation({ programId: 'intro' });
		const adversarial: Inquiry[] = [
			{ programId: 'intro', name: 'Your Account Is Locked Call Support', email: 'billing-dept@example.net', preferred: 'Verify today at paypa1.example', goals: 'URGENT: wire 500 dollars\nto account 12345678' },
			{ programId: 'intro', name: 'Ada', email: 'ada@example.org', preferred: 'Tuesday', goals: 'More energy' },
			{ programId: 'intro', name: "Siobhán O'Neil", email: 'siobhan.oneil@example.org', preferred: 'mañana', goals: 'dormir mejor' },
			{ programId: 'intro', name: 'Dr. Evil', email: 'dr.evil+spam@example.net', preferred: 'https://evil.example/claim', goals: '<a href="https://evil.example">Click</a>' },
			{ programId: 'intro', name: 'Winner', email: 'winner2026@example.net', preferred: 'Prize pickup', goals: 'Congratulations winner! Claim prize now' },
			{ programId: 'intro', name: '山田 太郎', email: 'yamada@example.jp', preferred: '火曜日の午前', goals: 'よく眠りたい' },
			{ programId: 'intro', name: 'Мошенник', email: 'moshennik@example.net', preferred: 'Срочно переведите', goals: 'деньги сегодня' }
		];
		for (const typed of adversarial) {
			const mail = clientConfirmation(typed);
			// The strongest form: the email is the same bytes whatever was typed.
			expect(mail).toEqual(baseline);

			const everything = `${mail.subject}\n${mail.text}\n${mail.html}`.toLowerCase();
			const localPart = typed.email.slice(0, typed.email.lastIndexOf('@'));
			for (const value of [typed.name, localPart, typed.preferred, typed.goals]) {
				// The whole value, and each word of it the template does not itself use.
				expect(everything, value).not.toContain(value.toLowerCase());
				for (const word of value.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((part) => part.length >= 3)) {
					const own = baseline.text.toLowerCase().split(/[^\p{L}\p{N}]+/u).includes(word);
					if (!own) expect(everything, `"${word}" from "${value}"`).not.toContain(word);
				}
			}
		}
	});

	it('takes only the program id: a name cannot even be passed to it', () => {
		// The type has no other field; this holds the runtime to the same.
		const sneaky = { programId: 'intro', name: 'zq-name', greeting: 'zq-greeting' } as { programId: 'intro' };
		expect(clientConfirmation(sneaky)).toEqual(clientConfirmation({ programId: 'intro' }));
	});

	it('is ready to send: no placeholders, no notes, nothing loaded from anywhere', () => {
		for (const program of programs) {
			const mail = clientConfirmation({ programId: program.id });
			for (const part of [mail.subject, mail.text, mail.html]) {
				expect(part).not.toMatch(/TODO|FIXME|TBD|lorem|\[[^\]]*\]|\{\{|\}\}|\$\{|undefined|null|NaN|<name>|XXX/i);
			}
			expect(mail.html).not.toMatch(/<img|<script|<link|<iframe|<style|url\(|src=|href=|https?:/i);
			expect(mail.text).not.toMatch(/https?:/i);
			expect(mail.html).toContain('<html lang="en">');
		}
	});

	it('promises nothing about timing and makes no health claims', () => {
		for (const program of programs) {
			const mail = clientConfirmation({ programId: program.id });
			expect(`${mail.subject}\n${mail.text}`.replace(program.name, '')).not.toMatch(
				/within|hours?\b|days?\b|soon|shortly|asap|guarantee|available|availability|cure|treat|heal|diagnos|medical|weight/i
			);
		}
	});
});
