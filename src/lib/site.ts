// All copy and data for the site. Components render what is here and hold no
// business facts of their own: a price, a program name or a sentence of copy
// changes in this file only.

/** Brand colour family a piece of UI leans on. */
export type Tone = 'sage' | 'tide';

/**
 * Copy with inline emphasis. A plain string is plain text; `{ strong }` and
 * `{ em }` render as <strong> and <em>.
 */
export type RichText = readonly (string | { strong: string } | { em: string })[];

/** Flattens RichText to its plain text (meta descriptions, tests). */
export function plainText(rich: RichText): string {
	return rich
		.map((part) => (typeof part === 'string' ? part : 'strong' in part ? part.strong : part.em))
		.join('');
}

/* ---------- Site-wide ---------- */

export const site = {
	name: 'Viva Vere',
	descriptor: 'Nutrition & Wellness Coaching',
	tagline: 'Living in Complete Alignment',
	/** Production origin, used for canonical links, Open Graph and the sitemap. */
	url: 'https://vivavere.com',
	email: 'contact@vivavere.com',
	bookingUrl: 'https://vivavere.setmore.com/services/2fae3875-84d8-46c6-9bd8-489cb43aaace',
	location: 'Mechanicsville & online',
	hours: 'Mon – Fri: 8:30 AM – 5:30 PM',
	disclaimer:
		'Nutrition coach, not a dietitian. Coaching is education, not medical advice; for medical needs, I work alongside your doctor.',
	title: 'Viva Vere | Nutrition & Wellness Coaching',
	description:
		'Whole-food, plant-based nutrition coaching in Mechanicsville and online. Start with a single consult, build daily structure with 3-month coaching, or join a full-day wellness retreat.',
	/** Social share image, served from /static (built by scripts/build_brand.sh). */
	ogImage: '/og.png',
	/** Every prerendered page, for the sitemap. */
	routes: ['/', '/privacy/', '/disclaimer/']
} as const;

/* ---------- Sections and navigation ---------- */

/** The `id` of each anchored section on the home page. */
export const sectionIds = {
	philosophy: 'philosophy',
	services: 'services',
	retreat: 'retreat',
	faq: 'faq'
} as const;

export type SectionId = (typeof sectionIds)[keyof typeof sectionIds];

export interface NavLink {
	href: `#${SectionId}`;
	/** Label in the desktop bar. */
	label: string;
	/** Label in the mobile dropdown. */
	mobileLabel: string;
}

export const nav: readonly NavLink[] = [
	{ href: '#philosophy', label: 'Philosophy', mobileLabel: 'My Philosophy' },
	{ href: '#services', label: 'Programs & Pricing', mobileLabel: 'Programs & Pricing' },
	{ href: '#retreat', label: 'Wellness Retreat', mobileLabel: 'Sun-Up to Sun-Down Retreat' },
	{ href: '#faq', label: 'FAQ', mobileLabel: 'Common Questions' }
];

/** The header's call to action; opens the inquiry form on the intro consult. */
export const headerCta = {
	programId: 'intro',
	label: 'Book Free Intro Consult',
	mobileLabel: 'Book Free Intro Consult',
	menuLabel: 'Toggle Menu'
} as const satisfies { programId: ProgramId; [key: string]: string };

/* ---------- Programs ---------- */

export type ProgramId = 'intro' | 'club' | 'foundations' | 'alignment' | 'retreat';
export type ProgramCategory = 'coaching' | 'community';

export interface Program {
	id: ProgramId;
	name: string;
	category: ProgramCategory;
	/** Pill at the top of the card. */
	badge: string;
	/** Small note beside the badge. */
	meta: string;
	price: string;
	priceNote: string;
	summary: string;
	features: readonly string[];
	/** Button label on the card. */
	cta: string;
	/** The highlighted card (accent border and ribbon). */
	featured: boolean;
	/** Ribbon text above a featured card. */
	ribbon?: string;
	/** Colour family for the card's badge, ticks and button. */
	tone: Tone;
	/** Option text in the inquiry form's program select. */
	bookingLabel: string;
	/** One-line entry in the footer's program list. */
	footerLabel: string;
}

export const programs: readonly Program[] = [
	{
		id: 'intro',
		name: 'Introductory Consult',
		category: 'coaching',
		badge: 'Single Session',
		meta: '60 Mins',
		price: 'Free',
		priceNote: '/ one-time session',
		summary:
			'A focused, personalized 1-on-1 deep dive into your current habits and goals, and your immediate wellness priorities.',
		features: [
			'Review of your eating habits and routine',
			'Personalized health goal mapping',
			'3 immediate, actionable nutrition shifts',
			'Custom next-step program recommendation'
		],
		cta: 'Book Intro Consult',
		featured: false,
		tone: 'tide',
		bookingLabel: 'Introductory Consult — Free',
		footerLabel: 'Introductory Consult — Free'
	},
	{
		id: 'club',
		name: 'Nutrition Club',
		category: 'community',
		badge: 'Monthly Membership',
		meta: 'Cancel Anytime',
		price: '$39',
		priceNote: '/ month',
		summary:
			'Ongoing inspiration, seasonal recipes, and uplifting community accountability to keep your healthy habits going year-round.',
		features: [
			'Monthly seasonal meal & recipe collections',
			'Live monthly group Q&A & nutrition workshops',
			'Guided monthly wellness & hydration challenges',
			'Private member resource library access'
		],
		cta: 'Join Nutrition Club',
		featured: false,
		tone: 'sage',
		bookingLabel: 'Nutrition Club — $39 / month',
		footerLabel: 'Nutrition Club — $39 / month'
	},
	{
		id: 'foundations',
		name: 'Foundations',
		category: 'coaching',
		badge: '3-Month Consults',
		meta: '90 Days',
		price: '$150',
		priceNote: '/ month (3 mos)',
		summary:
			'A structured 3-month consultation program designed to build steadier eating habits and meal confidence.',
		features: [
			'Bi-weekly 1-on-1 nutrition consults (6 total)',
			'A balanced-plate guide tailored to your routine',
			'Grocery guides & simple meal-prep templates',
			'Monthly progress & habit review'
		],
		cta: 'Apply for Foundations',
		featured: false,
		tone: 'tide',
		bookingLabel: 'Foundations (3-Month Consult) — $150 / mo',
		footerLabel: 'Foundations (3-Mo Consult) — $150 / mo'
	},
	{
		id: 'alignment',
		name: 'Alignment',
		category: 'coaching',
		badge: '3-Month Coaching',
		meta: 'High-Touch',
		price: '$225',
		priceNote: '/ month (3 mos)',
		summary:
			'My signature high-touch 3-month coaching experience aligning nutrition, mindset, stress resilience, and daily rhythms.',
		features: [
			'Weekly 1-on-1 private coaching calls (12 total)',
			'Direct weekday messaging & meal feedback',
			'Personalized nutrition, sleep & stress habits',
			'Includes complimentary Nutrition Club access'
		],
		cta: 'Start Alignment Coaching',
		featured: true,
		ribbon: 'Most Comprehensive',
		tone: 'sage',
		bookingLabel: 'Alignment (3-Month Coaching) — $225 / mo',
		footerLabel: 'Alignment (3-Mo Coaching) — $225 / mo'
	},
	{
		id: 'retreat',
		name: 'Sun-Up to Sun-Down Wellness Retreat',
		category: 'community',
		badge: 'Signature Immersive Experience',
		meta: 'Intimate group size • All materials & meals included',
		price: '$500',
		priceNote: 'all-inclusive one-day retreat',
		summary:
			'Step away from the noise of daily life for a restorative, full-day sanctuary from sunrise to sunset.',
		features: [
			'Chef-prepared whole-food meals',
			'Hands-on culinary & nutrition labs',
			'Personal goal-setting worksheet',
			'Take-home wellness workbook'
		],
		cta: 'Reserve Your Retreat Spot — $500',
		featured: false,
		tone: 'sage',
		bookingLabel: 'Wellness Retreat (Sun-Up to Sun-Down) — $500',
		footerLabel: 'Sun-Up to Sun-Down Retreat — $500'
	}
];

/** Looks a program up by id. Every ProgramId has an entry (site.test.ts). */
export function getProgram(id: ProgramId): Program {
	const program = programs.find((p) => p.id === id);
	if (!program) throw new Error(`Unknown program id: ${id}`);
	return program;
}

/** Heading block and filter tabs above the program cards. */
export const programsSection = {
	eyebrow: 'Offers & Programs',
	heading: 'Choose the support that fits your season.',
	body: 'Transparent pricing and thoughtfully structured pathways—whether you want a single deep-dive consult, ongoing monthly inspiration, 3-month coaching, or an immersive retreat day.',
	filters: [
		{ id: 'all', label: 'All Offerings (5)' },
		{ id: 'coaching', label: '1-on-1 & 3-Month Programs' },
		{ id: 'community', label: 'Club & Retreat' }
	]
} as const satisfies {
	eyebrow: string;
	heading: string;
	body: string;
	filters: readonly { id: 'all' | ProgramCategory; label: string }[];
};

export type ProgramFilter = (typeof programsSection.filters)[number]['id'];

/* ---------- Announcement bar ---------- */

export const announcement = {
	before: 'Now enrolling for my next ',
	/** The underlined part; opens the inquiry form on `programId`. */
	linkLabel: 'Sun-Up to Sun-Down Wellness Retreat ($500)',
	after: ' — Saturday, May 22, 2027. Limited to 14 guests.',
	programId: 'retreat'
} as const satisfies { programId: ProgramId; [key: string]: string };

/* ---------- Hero ---------- */

/** A hero action either jumps to a section or opens the inquiry form. */
export type HeroAction =
	| { label: string; href: `#${SectionId}` }
	| { label: string; programId: ProgramId; /** Shown after the arrow icon, e.g. a price. */ suffix?: string };

export interface QuickGlanceRow {
	number: string;
	title: string;
	detail: string;
	tone: Tone;
	action: HeroAction;
}

export const hero = {
	eyebrow: 'Holistic Nutrition & Mindful Living',
	/** Rendered as `before` + <em>`italic`</em> + `after`. */
	headline: {
		before: 'Nourish your body with ',
		italic: 'clarity',
		after: ', rhythm, and steady balance.'
	},
	body: 'Move beyond restrictive diets. Whether you are taking your first step with a single consultation, building daily structure through 3-month coaching, or immersing yourself in my full-day wellness retreat, I meet you right where you are.',
	primaryCta: { label: 'Explore All Programs', href: '#services' } as HeroAction,
	secondaryCta: { label: 'Book Intro Consult', suffix: 'Free', programId: 'intro' } as HeroAction,
	trustPillars: [
		{ value: 'Personal', label: 'Built Around Your Routine', tone: 'sage' },
		{ value: '5 Pathways', label: 'From $39/mo to Retreats', tone: 'tide' },
		{ value: 'Sustainable', label: 'No Crash Dieting', tone: 'sage' }
	] as readonly { value: string; label: string; tone: Tone }[],
	/** Caption under the botanical illustration. */
	illustrationCaption: 'Seasonal Balance • Mindful Habit Design',
	quickGlance: [
		{
			number: '01',
			title: 'Start with Clarity',
			detail: 'Introductory Consult • Free',
			tone: 'sage',
			action: { label: 'Book →', programId: 'intro' }
		},
		{
			number: '02',
			title: '3-Month Coaching Programs',
			detail: 'Foundations ($150/mo) & Alignment ($225/mo)',
			tone: 'tide',
			action: { label: 'Compare', href: '#services' }
		}
	] as readonly QuickGlanceRow[]
} as const;

/* ---------- Philosophy ---------- */

export const philosophy = {
	eyebrow: 'My Guiding Philosophy',
	heading: 'Where grounded nutrition meets peaceful daily living.',
	body: 'True wellness isn’t built in extremes. I combine practical nutritional guidance with calming accountability so healthy choices become easier to keep.'
} as const;

export interface Pillar {
	title: string;
	body: string;
	/** Which line icon the card shows. */
	icon: 'book' | 'heart' | 'sun';
	tone: Tone;
}

export const pillars: readonly Pillar[] = [
	{
		title: 'Personal Clarity',
		body: 'Your schedule, preferences, and health goals are uniquely yours. In place of generic templates, I build practical nutrition frameworks tailored to your real life.',
		icon: 'book',
		tone: 'sage'
	},
	{
		title: 'Gentle Accountability',
		body: 'Habits take root in supportive rhythms. From monthly community check-ins to weekly 1-on-1 coaching, you never have to navigate your health alone.',
		icon: 'heart',
		tone: 'tide'
	},
	{
		title: 'Whole-Life Alignment',
		body: 'Food is deeply connected to sleep, stress, movement, and mindset. My programs and sun-up to sun-down retreat align every pillar of your daily wellbeing.',
		icon: 'sun',
		tone: 'sage'
	}
];

/* ---------- Retreat ---------- */

export interface TimelineEntry {
	time: string;
	phase: string;
	title: string;
	body: string;
	tone: Tone;
}

/**
 * The full-width retreat card. Name, price, badge and button label come from
 * the `retreat` entry in `programs`; this holds what only the card shows.
 */
export const retreat = {
	programId: 'retreat',
	/** The next retreat's day, as shown and as YYYY-MM-DD for <time>. */
	date: 'Saturday, May 22, 2027',
	dateIso: '2027-05-22',
	narrative: [
		'Step away from the noise of daily life for a restorative, full-day sanctuary from sunrise to sunset. Spend the day ',
		{ strong: 'learning, implementing, and participating in hands-on workshops' },
		' designed to align you with living a healthy, balanced life and achieving your personal health goals.'
	] as RichText,
	inclusions: [
		{ label: 'Chef-prepared whole-food meals', tone: 'sage' },
		{ label: 'Hands-on culinary & nutrition labs', tone: 'tide' },
		{ label: 'Personal goal-setting worksheet', tone: 'tide' },
		{ label: 'Take-home wellness workbook', tone: 'sage' }
	] as readonly { label: string; tone: Tone }[],
	timelineHeading: 'Your Sun-Up to Sun-Down Rhythm',
	timeline: [
		{
			time: '7:30 AM',
			phase: 'Sun-Up Awakening',
			title: 'Sunrise Breathwork, Gentle Movement & Grounding Breakfast',
			body: 'Begin with gentle centering movement followed by a balanced botanical breakfast.',
			tone: 'tide'
		},
		{
			time: '11:00 AM',
			phase: 'Learn & Implement',
			title: 'Interactive Nutrition Lab & Mindful Culinary Workshop',
			body: 'Roll up your sleeves to prepare nutrient-dense, nourishing meals while learning simple meal planning.',
			tone: 'sage'
		},
		{
			time: '2:30 PM',
			phase: 'Personal Alignment',
			title: '90-Day Goal Mapping & Habit Workshop',
			body: 'Guided journaling and 1-on-1 breakouts to translate your personal health goals into a realistic daily routine.',
			tone: 'tide'
		},
		{
			time: '6:00 PM',
			phase: 'Sun-Down Integration',
			title: 'Sunset Nourishing Dinner & Intention Closing Circle',
			body: 'Celebrate your clarity over a seasonal harvest dinner and depart with your personalized alignment toolkit.',
			tone: 'sage'
		}
	] as readonly TimelineEntry[]
} as const;

/* ---------- FAQ ---------- */

export const faqSection = {
	eyebrow: 'Questions & Answers',
	heading: 'Everything you need to know before beginning.'
} as const;

export interface Faq {
	question: string;
	answer: RichText;
}

export const faqs: readonly Faq[] = [
	{
		question:
			'What is the difference between the Foundations ($150/mo) and Alignment ($225/mo) 3-month programs?',
		answer: [
			{ strong: 'Foundations ($150/month for 3 months)' },
			' is my structured consult track featuring bi-weekly 1-on-1 consultations, personalized nutrition frameworks, and meal templates—ideal if you are self-motivated and want clear direction. ',
			{ strong: 'Alignment ($225/month for 3 months)' },
			' is my comprehensive coaching partnership with ',
			{ em: 'weekly' },
			' 1-on-1 coaching calls, direct weekday messaging support, deeper mindset and stress-alignment work, plus full access to the Nutrition Club.'
		]
	},
	{
		question:
			'Can I start with the free Introductory Consult before choosing a 3-month program?',
		answer: [
			'Yes. The Introductory Consult is free. It is a chance to experience my approach and map out your goals before you decide whether Foundations or Alignment is right for you.'
		]
	},
	{
		question: 'What happens inside the $39/month Nutrition Club?',
		answer: [
			'The Nutrition Club is my welcoming monthly membership for ongoing education and inspiration. Every month you receive seasonal nourishing recipe guides, shopping lists, a live group Q&A workshop, and gentle habit challenges—with zero long-term commitment.'
		]
	},
	{
		question:
			'What should I bring to the One-Day Sun-Up to Sun-Down Wellness Retreat ($500)?',
		answer: [
			'Simply bring comfortable clothing for light morning movement, a reusable water bottle, and an open mind. All organic meals, herbal teas, culinary workshop ingredients, printed goal-alignment workbooks, and take-home wellness gifts are completely covered in your $500 retreat tuition.'
		]
	}
];

/* ---------- Footer ---------- */

export const footer = {
	blurb:
		'Grounded, practical nutrition coaching, community support, and immersive retreats designed to help you live a balanced, energized life.',
	cta: { label: 'Schedule Your Consult', programId: 'intro' },
	programsHeading: 'Programs & Services',
	connectHeading: 'Connect',
	/** Follows "© <year> <site.name>." */
	rights: 'All rights reserved.'
} as const satisfies {
	cta: { label: string; programId: ProgramId };
	[key: string]: unknown;
};

/* ---------- Inquiry form (booking modal) ---------- */

/** A text input in the inquiry form. */
interface BookingField {
	label: string;
	placeholder: string;
}

/** The sentence shown under a field for each reason it can be refused. */
type BookingFieldErrors = Record<
	import('./inquiryContract.ts').InquiryField,
	Record<import('./inquiryContract.ts').InquiryFieldError, string>
>;

/** One notice shown when a request could not be sent. */
interface BookingFailure {
	title: string;
	body: string;
}

/**
 * Every string the inquiry form shows. The form posts to the site's own
 * inquiry API, which emails the request to the coach and, when it can, a short
 * note to the visitor saying it arrived. That note is not a copy of what they
 * typed and may not be sent at all, so no string here promises it. A request
 * is not a booking: the wording may say a request was received, never that a
 * spot is booked or confirmed, and it promises no reply time.
 */
export interface BookingFormCopy {
	eyebrow: string;
	heading: string;
	/** Accessible name of the close button. */
	closeLabel: string;
	/** The note above the fields that links to the booking page. */
	pickTime: { question: string; linkLabel: string };
	/** Screen-reader text after a link that opens a new tab. */
	newTabNote: string;
	/** Explains the * beside a required field's label. */
	requiredNote: string;
	/** Shown in brackets after the label of an optional field. */
	optionalLabel: string;
	fields: {
		program: { label: string };
		name: BookingField;
		email: BookingField;
		date: BookingField;
		/**
		 * `helper` sits between the label and the textarea, so it is read before
		 * anything is typed. `counter` appears near the length limit: <typed>
		 * `of` <limit> `after`, then `atLimit` once nothing more fits.
		 */
		goals: BookingField & {
			helper: string;
			counter: { of: string; after: string; atLimit: string };
		};
		/**
		 * The field no person sees (it catches automated submissions). The label
		 * is for someone who reaches it anyway, and names nothing a browser or
		 * password manager would offer to fill in.
		 */
		website: { label: string };
	};
	/** Inline messages, by the wire contract's field and reason. */
	errors: BookingFieldErrors;
	submitLabel: string;
	/** The submit button's label while a request is on its way. */
	sendingLabel: string;
	/** Announced to screen readers when sending starts. */
	sendingStatus: string;
	/** The submit button's label after a request could not be sent. */
	retryLabel: string;
	/** Under the button: `before` <privacy page link> `after`. */
	submitNote: { before: string; linkLabel: string; after: string };
	/** Shown when a request could not be sent; what was typed is kept. */
	failure: {
		rateLimited: BookingFailure;
		offline: BookingFailure;
		/**
		 * Anything else, a timed-out request included: the request may have
		 * arrived all the same, so this one does not say it was not sent.
		 */
		other: BookingFailure;
		/** Link that opens the visitor's email app with the request written out. */
		emailLabel: string;
		/** What that link does, for someone who has never used one. */
		emailNote: string;
		/** Shown only when the note is too long to fit that email in full. */
		emailTruncatedNote: string;
		/** Link to the booking page. */
		bookingLabel: string;
	};
	/** Shown in place of the form once a request has been accepted. */
	success: {
		heading: string;
		/**
		 * `before` <program name> `after`. Says what happens next in the same
		 * words as the email the visitor is sent (api/src/messages.ts).
		 */
		body: { before: string; after: string };
		/**
		 * Only when the note to the visitor was accepted for sending: `before`
		 * <their address> `after`. Left out otherwise, which is an ordinary
		 * outcome and reads as one.
		 */
		noteSent: { before: string; after: string };
		pickTime: { question: string; linkLabel: string };
		returnLabel: string;
	};
}

export const bookingForm = {
	eyebrow: 'Request a Spot',
	heading: 'Begin Your Wellness Journey',
	closeLabel: 'Close',
	pickTime: {
		question: 'Prefer to pick a time now?',
		linkLabel: 'Open my booking page'
	},
	newTabNote: '(opens in a new tab)',
	requiredNote: 'Fields marked * are required.',
	optionalLabel: 'optional',
	fields: {
		program: { label: 'Selected Program / Service' },
		name: { label: 'Full Name', placeholder: 'Your name' },
		email: { label: 'Email Address', placeholder: 'you@example.com' },
		date: {
			label: 'Preferred Start Date or Session Window',
			placeholder: 'e.g., Next Tuesday morning'
		},
		goals: {
			label: 'Your Goals',
			placeholder: 'Tell me a bit about your routine and what you’re hoping to change.',
			helper:
				'Everyday words are best, like “more energy” or “easier weekday meals”. Please leave out diagnoses, medications and medical history; email isn’t private enough for those.',
			counter: {
				of: ' of ',
				after: ' characters used',
				atLimit: '. That is as much as this box can hold.'
			}
		},
		website: { label: 'Please leave this field empty' }
	},
	errors: {
		programId: {
			required: 'Please choose a program or service.',
			invalid: 'Please choose a program or service from the list.',
			too_long: 'Please choose a program or service from the list.'
		},
		name: {
			required: 'Please enter your name.',
			invalid: 'Please check your name.',
			too_long: 'That name is too long for this form. Please shorten it.'
		},
		email: {
			required: 'Please enter your email address.',
			invalid:
				'That doesn’t look like an email address. Please check it (for example: you@example.com).',
			too_long: 'That email address is too long for this form. Please check it.'
		},
		preferred: {
			required: 'Please enter a start date or session window.',
			invalid: 'Please check this and keep it to one short line.',
			too_long: 'That is too long for this form. Please shorten it.'
		},
		goals: {
			required: 'Please tell me a little about your goals.',
			invalid: 'Please check what you wrote here.',
			too_long: 'That is too long for this form. Please shorten it.'
		}
	},
	submitLabel: 'Send My Request',
	sendingLabel: 'Sending…',
	sendingStatus: 'Sending your request',
	retryLabel: 'Try Again',
	submitNote: {
		before:
			'When you press the button, your request is sent to me by email, and a short note normally goes to your address to say it arrived. ',
		linkLabel: 'How I handle your details',
		after: '.'
	},
	failure: {
		rateLimited: {
			title: 'Please try again later',
			body: 'This form has had too many requests in a short time, so yours was not sent. What you typed is still here.'
		},
		offline: {
			title: 'You appear to be offline',
			body: 'Your request was not sent. What you typed is still here. Please check your connection and try again.'
		},
		other: {
			title: 'Something went wrong',
			body: 'Your request may not have reached me. What you typed is still here, so please try again.'
		},
		emailLabel: 'Email me instead',
		emailNote:
			'“Email me instead” opens your email app with your request already written. Press send there.',
		emailTruncatedNote:
			'Your note is too long to pass along in full that way, so the email will hold a shortened copy. You can finish it there before you press send.',
		bookingLabel: 'Pick a time on my booking page'
	},
	success: {
		heading: 'Request Received',
		body: {
			before: 'Thank you. I have your request for ',
			after: '. I will reply by email to talk through the next step with you.'
		},
		noteSent: {
			before: 'A short email to say your request arrived should reach ',
			after: '. If you don’t see it, please check your spam folder; I still have your request.'
		},
		pickTime: {
			question: 'Want to pick a time now?',
			linkLabel: 'Open my booking page'
		},
		returnLabel: 'Return to Viva Vere'
	}
} as const satisfies BookingFormCopy;

/* ---------- Legal pages ---------- */

/** Head and heading copy of one legal page. */
interface LegalPageCopy {
	/** Page heading, also used in the browser title. */
	title: string;
	/** Meta description. */
	description: string;
}

/**
 * Titles, meta descriptions and the shared "last updated" date of the legal
 * pages. Their body text lives in the pages themselves (src/routes).
 */
export const legal = {
	/** Date shown to the reader. Change it whenever either page's text changes. */
	updated: 'December 30, 2026',
	/** The same date as YYYY-MM-DD, for the <time> element. */
	updatedIso: '2026-12-30',
	privacy: {
		title: 'Privacy',
		description: `What the ${site.name} website does and does not collect: no cookies, no analytics and no trackers. The booking form sends your request to me by email, and the site keeps no database of requests.`
	},
	disclaimer: {
		title: 'Disclaimer',
		description: `${site.name} offers nutrition coaching: education and support, not medical advice, diagnosis or treatment. I am a nutrition coach, not a registered dietitian or physician.`
	}
} as const satisfies {
	updated: string;
	updatedIso: string;
	privacy: LegalPageCopy;
	disclaimer: LegalPageCopy;
};
