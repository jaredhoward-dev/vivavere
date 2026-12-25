import { describe, expect, it } from 'vitest';
import { programs } from '../../src/lib/site.ts';
import {
	clientConfirmation,
	escapeHtml,
	greetingName,
	MAX_SUBJECT_LENGTH,
	ownerNotification,
	sesAddress,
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
});

describe('greetingName', () => {
	it('accepts what reads as a name, in any script', () => {
		for (const name of ['Ada', 'Ada Example', "Siobhán O'Neil", 'Jean-Luc Picard', 'Dr. Ada Example', 'María José', '山田 太郎', 'Зоя', 'D’Arcy']) {
			expect(greetingName(name), name).toBe(name.normalize('NFC'));
		}
	});

	it('refuses digits, links, symbols, long values and the empty string', () => {
		for (const name of [
			'',
			'Ada 2',
			'Call 555 0100',
			'evil.com',
			'www.evil.example',
			'Visit evil.example now',
			'http://evil.example',
			'a@b.example',
			'Ada <b>',
			'Ada & Co',
			'Ada, send money',
			'Ada!',
			'Ada: click here',
			'Ada\nExample',
			'-Ada',
			'💸 Ada',
			'A'.repeat(41)
		]) {
			expect(greetingName(name), name).toBeNull();
		}
	});

	it('accepts exactly 40 characters', () => {
		expect(greetingName('A'.repeat(40))).toBe('A'.repeat(40));
	});
});

describe('ownerNotification', () => {
	it('carries the request in the subject and the text', () => {
		const mail = ownerNotification(inquiry, true);
		expect(mail.subject).toBe('Booking request: Introductory Consult — Free (Ada Example)');
		expect(mail.text).toBe(
			[
				'A new booking request came in through the website.',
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
	it('reads as the coach, names the program and greets a safe name', () => {
		const mail = clientConfirmation(inquiry);
		expect(mail.subject).toBe('Your booking request to Viva Vere');
		expect(mail.text).toBe(
			[
				'Hi Ada Example,',
				'',
				'Thank you for getting in touch. I received your booking request for:',
				'',
				'Introductory Consult — Free',
				'',
				'I will reply by email to talk through the next step with you. If there is anything you would like to add before then, just reply to this email and it will reach me.',
				'',
				'If you did not make this request, someone may have typed your address by mistake, and you can ignore this email.',
				'',
				'Warmly,',
				'Viva Vere',
				'Nutrition & Wellness',
				''
			].join('\n')
		);
	});

	it('uses a plain greeting when the name is not safe to repeat', () => {
		for (const name of ['Visit evil.example now', 'Ada 555 0100', '<b>Ada</b>', 'You won! Claim at https://evil.example']) {
			const mail = clientConfirmation({ programId: 'intro', name });
			expect(mail.text.startsWith('Hi there,\n')).toBe(true);
			for (const part of [mail.subject, mail.text, mail.html]) {
				expect(part).not.toContain('evil');
				expect(part).not.toContain('555');
				expect(part).not.toContain('won');
			}
		}
	});

	it('is the same email whatever else the visitor typed', () => {
		// The function takes only the program id and the name; with an unsafe
		// name, nothing of the visitor's is left in it at all.
		const a = clientConfirmation({ ...inquiry, name: 'x1' });
		const other: Inquiry = { ...inquiry, name: 'y2', email: 'other@example.net', preferred: 'zq-preferred', goals: 'zq-goals' };
		const b = clientConfirmation(other);
		expect(a).toEqual(b);
	});

	it('names every program by its label from the site data', () => {
		for (const program of programs) {
			const mail = clientConfirmation({ programId: program.id, name: 'Ada' });
			expect(mail.text).toContain(program.bookingLabel);
			expect(mail.html).toContain(escapeHtml(program.bookingLabel));
		}
	});

	it('is ready to send: no placeholders, no notes, nothing loaded from anywhere', () => {
		for (const program of programs) {
			const mail = clientConfirmation({ programId: program.id, name: 'Ada' });
			for (const part of [mail.subject, mail.text, mail.html]) {
				expect(part).not.toMatch(/TODO|FIXME|TBD|lorem|\[[^\]]*\]|\{\{|\}\}|\$\{|undefined|null|NaN|<name>|XXX/i);
			}
			expect(mail.html).not.toMatch(/<img|<script|<link|<iframe|<style|url\(|src=|href=|https?:/i);
			expect(mail.text).not.toMatch(/https?:/i);
			expect(mail.html).toContain('<html lang="en">');
		}
	});

	it('promises nothing about timing and makes no health claims', () => {
		const mail = clientConfirmation(inquiry);
		expect(`${mail.subject}\n${mail.text}`).not.toMatch(
			/within|hours?\b|days?\b|soon|shortly|asap|guarantee|available|availability|cure|treat|heal|diagnos|medical|weight/i
		);
	});
});
