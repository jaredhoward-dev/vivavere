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
	descriptor: 'Nutrition & Wellness',
	tagline: 'Living in Complete Alignment',
	/** Production origin, used for canonical links, Open Graph and the sitemap. */
	url: 'https://vivavere.com',
	email: 'contact@vivavere.com',
	bookingUrl: 'https://linktr.ee/koanutritioncoaching',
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
	{ href: '#philosophy', label: 'Philosophy', mobileLabel: 'Our Philosophy' },
	{ href: '#services', label: 'Programs & Pricing', mobileLabel: 'Programs & Pricing' },
	{ href: '#retreat', label: 'Wellness Retreat', mobileLabel: 'Sun-Up to Sun-Down Retreat' },
	{ href: '#faq', label: 'FAQ', mobileLabel: 'Common Questions' }
];

/** The header's call to action; opens the inquiry form on the intro consult. */
export const headerCta = {
	programId: 'intro',
	label: 'Book Intro Consult',
	mobileLabel: 'Book Intro Consult ($80)',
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
		price: '$80',
		priceNote: '/ one-time session',
		summary:
			'A focused, personalized 1-on-1 deep dive into your current habits, health history, and immediate wellness priorities.',
		features: [
			'Full nutritional & lifestyle intake review',
			'Personalized health goal mapping',
			'3 immediate, actionable nutrition shifts',
			'Custom next-step program recommendation'
		],
		cta: 'Book Intro Consult',
		featured: false,
		tone: 'tide',
		bookingLabel: 'Introductory Consult — $80',
		footerLabel: 'Introductory Consult — $80'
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
			'Ongoing inspiration, seasonal recipes, and uplifting community accountability to keep your healthy habits effortless year-round.',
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
			'A structured 3-month consultation program designed to rebuild your nutritional baseline, energy, and meal confidence.',
		features: [
			'Bi-weekly 1-on-1 nutrition consults (6 total)',
			'Customized balanced plate & macro blueprint',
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
			'Our signature high-touch 3-month coaching experience aligning nutrition, mindset, stress resilience, and daily rhythms.',
		features: [
			'Weekly 1-on-1 private coaching calls (12 total)',
			'Direct weekday messaging & meal feedback',
			'Bespoke nutrition, sleep & stress protocols',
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
			'Step away from the noise of daily life for a transformative, full-day sanctuary from sunrise to sunset.',
		features: [
			'Chef-prepared whole-food meals',
			'Hands-on culinary & nutrition labs',
			'Personal health goal blueprint',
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
	eyebrow: 'Offerings & Investment',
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
	before: 'Now enrolling for our next ',
	/** The underlined part; opens the inquiry form on `programId`. */
	linkLabel: 'Sun-Up to Sun-Down Wellness Retreat ($500)',
	after: ' — Limited to 14 guests.',
	programId: 'retreat'
} as const satisfies { programId: ProgramId; [key: string]: string };

/* ---------- Hero ---------- */

/** A hero action either jumps to a section or opens the inquiry form. */
export type HeroAction =
	| { label: string; href: `#${SectionId}` }
	| { label: string; programId: ProgramId };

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
		after: ', rhythm, and lasting balance.'
	},
	body: 'Move beyond restrictive diets. Whether you are taking your first step with a single consultation, building daily structure through 3-month coaching, or immersing yourself in our full-day wellness retreat, we meet you right where you are.',
	primaryCta: { label: 'Explore All Programs', href: '#services' } as HeroAction,
	secondaryCta: { label: 'Book Intro Consult — $80', programId: 'intro' } as HeroAction,
	trustPillars: [
		{ value: '100%', label: 'Personalized Protocols', tone: 'sage' },
		{ value: '5 Pathways', label: 'From $39/mo to Retreats', tone: 'tide' },
		{ value: 'Sustainable', label: 'No Crash Dieting', tone: 'sage' }
	] as readonly { value: string; label: string; tone: Tone }[],
	/** Caption under the botanical illustration. */
	illustrationCaption: 'Seasonal Balance • Mindful Habit Design',
	quickGlance: [
		{
			number: '01',
			title: 'Start with Clarity',
			detail: 'Introductory Consult • $80',
			tone: 'sage',
			action: { label: 'Book →', programId: 'intro' }
		},
		{
			number: '02',
			title: '3-Month Transformation',
			detail: 'Foundations ($150/mo) & Alignment ($225/mo)',
			tone: 'tide',
			action: { label: 'Compare', href: '#services' }
		}
	] as readonly QuickGlanceRow[]
} as const;

/* ---------- Philosophy ---------- */

export const philosophy = {
	eyebrow: 'Our Guiding Philosophy',
	heading: 'Where grounded nutrition meets peaceful daily living.',
	body: 'True wellness isn’t built in extremes. We combine practical nutritional guidance with calming accountability so healthy choices become second nature.'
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
		title: 'Bio-Individual Clarity',
		body: 'Your schedule, preferences, and health goals are uniquely yours. We replace generic templates with practical nutrition frameworks tailored to your real life.',
		icon: 'book',
		tone: 'sage'
	},
	{
		title: 'Gentle Accountability',
		body: 'Lasting change happens in supportive rhythms. From monthly community check-ins to weekly 1-on-1 coaching, you never have to navigate your health alone.',
		icon: 'heart',
		tone: 'tide'
	},
	{
		title: 'Whole-Life Alignment',
		body: 'Food is deeply connected to sleep, stress, movement, and mindset. Our programs and sun-up to sun-down retreat align every pillar of your daily wellbeing.',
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
	narrative: [
		'Step away from the noise of daily life for a transformative, full-day sanctuary from sunrise to sunset. Spend the day ',
		{ strong: 'learning, implementing, and participating in hands-on workshops' },
		' designed to align you with living a healthy, balanced life and achieving your personal health goals.'
	] as RichText,
	inclusions: [
		{ label: 'Chef-prepared whole-food meals', tone: 'sage' },
		{ label: 'Hands-on culinary & nutrition labs', tone: 'tide' },
		{ label: 'Personal health goal blueprint', tone: 'tide' },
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
			body: 'Roll up your sleeves to prepare nutrient-dense, nourishing meals while mastering effortless meal architecture.',
			tone: 'sage'
		},
		{
			time: '2:30 PM',
			phase: 'Personal Alignment',
			title: '90-Day Health Goal Mapping & Habit Architecture Workshop',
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
			' is our structured consult track featuring bi-weekly 1-on-1 consultations, personalized nutrition frameworks, and meal templates—ideal if you are self-motivated and want clear direction. ',
			{ strong: 'Alignment ($225/month for 3 months)' },
			' is our comprehensive coaching partnership with ',
			{ em: 'weekly' },
			' 1-on-1 coaching calls, direct weekday messaging support, deeper mindset and stress-alignment work, plus full access to the Nutrition Club.'
		]
	},
	{
		question:
			'Can I start with the $80 Introductory Consult and apply it toward a 3-month program?',
		answer: [
			'Yes! Many clients start with the $80 Introductory Consult to experience our approach and map out their health goals. If you decide to enroll in either Foundations or Alignment within 14 days of your consult, we happily credit your $80 toward your first month.'
		]
	},
	{
		question: 'What happens inside the $39/month Nutrition Club?',
		answer: [
			'The Nutrition Club is our welcoming monthly membership for ongoing education and inspiration. Every month you receive seasonal nourishing recipe guides, shopping lists, a live group Q&A workshop, and gentle habit challenges—with zero long-term commitment.'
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

export const bookingForm = {
	eyebrow: 'Reserve Your Spot',
	heading: 'Begin Your Wellness Journey',
	closeLabel: 'Close modal',
	fields: {
		program: { label: 'Selected Program / Service' },
		name: { label: 'Full Name', placeholder: 'Maya Lin' },
		email: { label: 'Email Address', placeholder: 'maya@example.com' },
		date: {
			label: 'Preferred Start Date or Session Window',
			placeholder: 'e.g., Next Tuesday morning, or Upcoming Retreat'
		},
		goals: {
			label: 'Your Primary Health & Balance Goals',
			placeholder:
				'Tell us a bit about your energy, nutrition habits, or what you’re hoping to achieve...'
		}
	},
	submitLabel: 'Request Booking & Confirmation',
	confirmation: {
		heading: 'We’ve Received Your Request',
		returnLabel: 'Return to Viva Vere'
	}
} as const;
