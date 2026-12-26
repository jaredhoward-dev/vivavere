#!/usr/bin/env node
// Checks the built static site (./build, after `pnpm build`).
//
//   node scripts/check_build.mjs [buildDir]      (pnpm test:build)
//
// What it holds the build to:
//   1. Every prerendered page (build/**/index.html) has <html lang>, exactly
//      one non-empty <title> in <head>, one non-empty meta description, one
//      canonical link equal to ORIGIN + the page's path (trailing slash) and
//      exactly one <h1>. No id is used twice on a page.
//   2. build/404.html exists (CloudFront serves it for unknown paths).
//   3. The home page has an element for every id in `sectionIds`
//      (src/lib/site.ts).
//   4. Every internal href/src in every built HTML file resolves to a file in
//      the build (a directory resolves to its index.html), and every
//      #fragment on an internal link is an element id in the target page.
//   5. sitemap.xml lists exactly the prerendered pages.
//   6. Nothing loads from a third-party origin: no script, stylesheet, font,
//      image, frame, form target or other subresource in HTML, no absolute
//      URL in CSS, and no unexplained absolute URL in JS.
//   7. Every icon, manifest and social image named in <head> exists, and so
//      does every icon the web manifest lists.
//   8. The API prefix (/api/, which CloudFront routes to the booking form's
//      function, never to the bucket) is kept apart from the pages: a form
//      may post to it (action, formaction), nothing else in HTML may point
//      at it, and the build holds no file under api/ (it would be uploaded
//      and never served). A same-origin `fetch('/api/…')` in a bundle is a
//      relative path, so rule 6 has nothing to say about it.
//   9. Nothing of the dev-only API stand-in is in the build: no file
//      contains a DEV_ONLY_MARKERS string.
//
// The HTML is read with a small tokenizer, not a real parser. That is enough
// for SvelteKit's prerendered output; what it cannot see:
//   - anything JavaScript adds or changes after load (the booking modal, the
//     mobile menu, ids or links created at runtime);
//   - whether an element is visible: a hidden <h1>, or one inside <template>,
//     counts like any other;
//   - URLs a script builds at runtime (`'https://' + host`), and whether a
//     literal URL in a bundle is ever requested. JS is checked by listing its
//     absolute URL literals and failing on any that is not explained (see
//     explainJsUrl), which fails closed but proves nothing about behaviour;
//   - CSS image-set()/src() with a relative path (absolute URLs anywhere in
//     CSS are still caught);
//   - relative imports between JS chunks (Vite's job), response headers,
//     redirects and the content security policy (CloudFront, infra/site.tf);
//   - malformed HTML a browser would repair differently (unclosed tags,
//     misnested elements, a <head> closed implicitly).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Production origin. Stated here, not read from site.ts, so a wrong value there fails. */
export const ORIGIN = 'https://vivavere.com';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* ---------- HTML tokenizer ---------- */

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };

export function decodeEntities(text) {
	return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body) => {
		if (body[0] === '#') {
			const code =
				body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
			return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
		}
		return ENTITIES[body.toLowerCase()] ?? whole;
	});
}

// Elements whose content is text, not markup.
const RAW_TEXT = new Set(['script', 'style', 'title', 'textarea']);

/**
 * Removes comments, repeating until none is left: one pass over
 * `<!-<!-- x -->- y -->` would leave a new `<!--` behind.
 */
export function stripComments(source) {
	let out = source;
	let previous;
	do {
		previous = out;
		out = out.replace(/<!--[\s\S]*?-->/g, '');
	} while (out !== previous);
	return out;
}

/**
 * Reads the start tags of an HTML document.
 * Returns `tags` ({ name, attrs: Map, text?, inHead }) in document order;
 * `text` is the raw content of script/style/title/textarea elements.
 */
export function parseHtml(source) {
	const html = stripComments(source);
	const lower = html.toLowerCase();
	const tags = [];
	const open = /<([a-zA-Z][^\s/>]*)/y;
	const attr = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/y;
	let inHead = false;
	let i = 0;

	while (i < html.length) {
		const lt = html.indexOf('<', i);
		if (lt === -1) break;
		if (lower.startsWith('</head', lt)) inHead = false;
		open.lastIndex = lt;
		const start = open.exec(html);
		if (!start) {
			i = lt + 1;
			continue;
		}
		const name = start[1].toLowerCase();
		const attrs = new Map();
		let p = open.lastIndex;
		while (p < html.length && html[p] !== '>') {
			if (/[\s/]/.test(html[p])) {
				p += 1;
				continue;
			}
			attr.lastIndex = p;
			const found = attr.exec(html);
			if (!found) {
				p += 1;
				continue;
			}
			const key = found[1].toLowerCase();
			// The first occurrence of an attribute wins, as in a browser.
			if (!attrs.has(key)) attrs.set(key, decodeEntities(found[2] ?? found[3] ?? found[4] ?? ''));
			p = attr.lastIndex;
		}
		p += 1; // past '>'
		const tag = { name, attrs, inHead };
		if (name === 'head') inHead = true;
		if (RAW_TEXT.has(name)) {
			const close = lower.indexOf(`</${name}`, p);
			const end = close === -1 ? html.length : close;
			tag.text = html.slice(p, end);
			p = end;
		}
		tags.push(tag);
		i = p;
	}
	return { tags };
}

/* ---------- Files ---------- */

function walk(dir) {
	const out = [];
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) out.push(...walk(full));
		else if (entry.isFile()) out.push(full);
	}
	return out.sort();
}

/** The site path an HTML file is served at: build/privacy/index.html → /privacy/. */
function servedPath(rel) {
	const posix = rel.split(path.sep).join('/');
	if (posix === 'index.html') return '/';
	if (posix.endsWith('/index.html')) return `/${posix.slice(0, -'index.html'.length)}`;
	return `/${posix}`;
}

/* ---------- URL handling ---------- */

const NON_NETWORK = /^(?:mailto|tel|sms|data|blob|javascript|about):/i;

/**
 * Classifies a URL reference found at `fromPath` (a site path):
 *   { kind: 'skip' }                         nothing to fetch or check
 *   { kind: 'external', url }                another origin
 *   { kind: 'internal', pathname, fragment } this site; fragment is null or a decoded string
 *   { kind: 'invalid' }                      not parseable
 */
export function classify(ref, fromPath) {
	const raw = ref.trim();
	if (raw === '' || NON_NETWORK.test(raw)) return { kind: 'skip' };
	let url;
	try {
		url = new URL(raw, ORIGIN + fromPath);
	} catch {
		return { kind: 'invalid' };
	}
	if (url.origin !== ORIGIN) return { kind: 'external', url: url.href };
	let pathname;
	let fragment = null;
	try {
		pathname = decodeURIComponent(url.pathname);
		if (raw.includes('#')) fragment = decodeURIComponent(url.hash.slice(1));
	} catch {
		return { kind: 'invalid' };
	}
	return { kind: 'internal', pathname, fragment };
}

/** The build file an internal site path is served from, or null. */
function resolveFile(buildDir, pathname) {
	const target = path.join(buildDir, ...pathname.split('/'));
	if (target !== buildDir && !target.startsWith(buildDir + path.sep)) return null;
	let stat;
	try {
		stat = fs.statSync(target);
	} catch {
		return null;
	}
	if (stat.isFile()) return target;
	if (stat.isDirectory()) {
		const index = path.join(target, 'index.html');
		return fs.existsSync(index) && fs.statSync(index).isFile() ? index : null;
	}
	return null;
}

function srcsetUrls(value) {
	return value
		.split(',')
		.map((candidate) => candidate.trim().split(/\s+/)[0])
		.filter(Boolean);
}

/* ---------- The API prefix and dev-only code ---------- */

/** Paths under this prefix are answered by the function, not by a file in the build. */
export const API_PREFIX = '/api/';

export function isApiPath(pathname) {
	return pathname === API_PREFIX.slice(0, -1) || pathname.startsWith(API_PREFIX);
}

// Strings that only the local stand-in for the function uses (the dev server
// answers /api/* itself when this variable is set). One in a built file means
// dev-only code was bundled into the site.
export const DEV_ONLY_MARKERS = ['INQUIRY_DEV_MODE'];

/* ---------- Third-party rules ---------- */

// XML namespace and schema identifiers: names, never fetched.
const NAMESPACES = new Set([
	'http://www.w3.org/2000/svg',
	'http://www.w3.org/1999/xhtml',
	'http://www.w3.org/1999/xlink',
	'http://www.w3.org/1998/Math/MathML',
	'http://www.w3.org/2000/xmlns/',
	'http://www.w3.org/XML/1998/namespace',
	'http://www.sitemaps.org/schemas/sitemap/0.9'
]);

// Text inside error messages the Svelte and SvelteKit runtimes throw or log
// ("https://svelte.dev/e/<code>"). Printed to the console, never requested.
const RUNTIME_DOC_PREFIXES = ['https://svelte.dev/e/'];

// <link rel> values that only point somewhere, like <a>; every other rel
// (stylesheet, preload, modulepreload, icon, manifest, preconnect, …) makes
// the browser contact the host.
const POINTER_RELS = new Set(['canonical', 'alternate', 'author', 'license', 'me', 'next', 'prev', 'help']);

// Attributes that hold a URL the browser may load or send data to.
const URL_ATTRS = ['href', 'xlink:href', 'src', 'poster', 'data', 'action', 'formaction'];

const ABSOLUTE_URL = /https?:\/\/[^\s"'`<>\\)]+/gi;
const stripTrailing = (url) => url.replace(/[.,;:!?]+$/, '');

function isOwnUrl(url) {
	try {
		return new URL(url).origin === ORIGIN;
	} catch {
		return false;
	}
}

/**
 * Why an absolute URL literal in a JS bundle is acceptable, or null if it is
 * not. `anchorHrefs` are the external URLs the prerendered pages link to with
 * a plain <a href>; the same literal in a bundle is that link's hydration copy.
 */
export function explainJsUrl(url, anchorHrefs) {
	if (isOwnUrl(url)) return 'own origin';
	if (NAMESPACES.has(url)) return 'XML namespace';
	if (RUNTIME_DOC_PREFIXES.some((prefix) => url.startsWith(prefix))) return 'runtime error-message link';
	if (anchorHrefs.has(url)) return 'a plain <a href> on a page';
	return null;
}

export function scanJs(text, anchorHrefs) {
	const problems = [];
	for (const match of text.matchAll(ABSOLUTE_URL)) {
		const url = stripTrailing(match[0]);
		if (!explainJsUrl(url, anchorHrefs)) problems.push(`third-party URL in script: ${url}`);
	}
	// A protocol-relative URL as a string literal: "//cdn.example.com/x.js".
	for (const match of text.matchAll(/(["'`])(\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:[:/][^"'`\s]*)?)\1/gi)) {
		problems.push(`protocol-relative URL in script: ${match[2]}`);
	}
	return problems;
}

/**
 * CSS has no reason to name another origin: any absolute or protocol-relative
 * URL outside a comment or a data: URL fails, except a namespace identifier.
 * Returns { problems, refs } where refs are the relative url()/@import targets.
 */
export function scanCss(text) {
	const problems = [];
	const refs = [];
	const css = text.replace(/\/\*[\s\S]*?\*\//g, '');
	const withoutData = css.replace(/url\(\s*(?:"data:[^"]*"|'data:[^']*'|data:[^)]*)\s*\)/gi, 'url()');
	for (const match of withoutData.matchAll(ABSOLUTE_URL)) {
		const url = stripTrailing(match[0]);
		if (!isOwnUrl(url) && !NAMESPACES.has(url)) problems.push(`third-party URL in CSS: ${url}`);
	}
	for (const match of withoutData.matchAll(/(?<=[\s("',])\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+[^\s"')]*/gi)) {
		problems.push(`protocol-relative URL in CSS: ${match[0]}`);
	}
	const targets = [
		...withoutData.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/gi),
		...withoutData.matchAll(/@import\s+(?:"([^"]*)"|'([^']*)')/gi)
	];
	for (const match of targets) {
		const ref = (match[1] ?? match[2] ?? match[3] ?? '').trim();
		if (ref && !ref.startsWith('#')) refs.push(ref);
	}
	return { problems, refs };
}

/* ---------- sectionIds from src/lib/site.ts ---------- */

/**
 * Reads the values of `export const sectionIds = { … }` from the TypeScript
 * source text.
 *
 * Why text and not `import`: this script must run as plain `node` on Node 22
 * and newer. Importing a .ts file needs --experimental-strip-types before
 * Node 22.18 and prints an ExperimentalWarning on 22.x after it, and site.ts
 * could later gain a `#lib/*` import or non-erasable syntax that Node's type
 * stripping does not handle. The object is a flat map of string literals, so
 * it is parsed strictly: anything else in it (a spread, a computed key, a
 * non-literal value) is an error, never a silently shorter list.
 */
export function readSectionIds(source) {
	const found = /export\s+const\s+sectionIds\s*=\s*\{([\s\S]*?)\}/.exec(source);
	if (!found) throw new Error('`export const sectionIds = { … }` not found');
	const body = found[1].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
	const ids = [];
	for (const part of body.split(',')) {
		const entry = part.trim();
		if (!entry) continue;
		const pair = /^(?:[A-Za-z_$][\w$]*|'[^']*'|"[^"]*")\s*:\s*(?:'([^']*)'|"([^"]*)")$/.exec(entry);
		if (!pair) throw new Error(`cannot read sectionIds entry \`${entry}\` (expected key: 'value')`);
		ids.push(pair[1] ?? pair[2]);
	}
	if (ids.length === 0) throw new Error('sectionIds is empty');
	return ids;
}

/* ---------- The check ---------- */

/**
 * Runs every check. Returns { errors: string[], pages: string[] } where each
 * error is "<file>: <what is wrong>".
 */
export function checkBuild(buildDirArg, siteSourcePath = path.join(rootDir, 'src/lib/site.ts')) {
	const buildDir = path.resolve(buildDirArg);
	const errors = [];
	const fail = (where, message) => errors.push(`${where}: ${message}`);

	if (!fs.existsSync(buildDir) || !fs.statSync(buildDir).isDirectory()) {
		return { errors: [`${buildDir}: not a directory; run \`pnpm build\` first`], pages: [] };
	}

	const files = walk(buildDir);
	const relOf = (file) => path.relative(buildDir, file).split(path.sep).join('/');

	// Parse every HTML file once.
	const htmlFiles = new Map(); // absolute file → { rel, at, tags, ids }
	for (const file of files.filter((f) => f.endsWith('.html'))) {
		const rel = relOf(file);
		const { tags } = parseHtml(fs.readFileSync(file, 'utf8'));
		const ids = new Set();
		for (const tag of tags) {
			const id = tag.attrs.get('id');
			if (id === undefined) continue;
			if (ids.has(id)) fail(rel, `id "${id}" is used more than once`);
			ids.add(id);
		}
		htmlFiles.set(file, { rel, at: servedPath(rel), tags, ids });
	}

	const pages = [...htmlFiles.values()].filter((doc) => doc.rel === 'index.html' || doc.rel.endsWith('/index.html'));
	if (pages.length === 0) fail('build', 'no prerendered page (index.html) found');

	// 2. The fallback page.
	if (!fs.existsSync(path.join(buildDir, '404.html'))) {
		fail('404.html', 'missing (CloudFront serves it for unknown paths)');
	}

	// 1. Head and heading rules for each prerendered page.
	for (const page of pages) {
		const { rel, tags, at } = page;
		const html = tags.filter((tag) => tag.name === 'html');
		if (html.length !== 1 || !(html[0].attrs.get('lang') ?? '').trim()) {
			fail(rel, '<html> has no lang attribute');
		}

		const titles = tags.filter((tag) => tag.name === 'title' && tag.inHead);
		if (titles.length !== 1) fail(rel, `expected exactly one <title> in <head>, found ${titles.length}`);
		else if (!decodeEntities(titles[0].text ?? '').trim()) fail(rel, '<title> is empty');

		const descriptions = tags.filter(
			(tag) => tag.name === 'meta' && (tag.attrs.get('name') ?? '').toLowerCase() === 'description'
		);
		if (descriptions.length !== 1) {
			fail(rel, `expected exactly one <meta name="description">, found ${descriptions.length}`);
		} else if (!(descriptions[0].attrs.get('content') ?? '').trim()) {
			fail(rel, '<meta name="description"> is empty');
		}

		const canonicals = tags.filter((tag) => tag.name === 'link' && relTokens(tag).includes('canonical'));
		const expected = ORIGIN + at;
		if (canonicals.length !== 1) {
			fail(rel, `expected exactly one <link rel="canonical">, found ${canonicals.length}`);
		} else if (canonicals[0].attrs.get('href') !== expected) {
			fail(rel, `canonical is "${canonicals[0].attrs.get('href') ?? ''}", expected "${expected}"`);
		}

		const h1 = tags.filter((tag) => tag.name === 'h1').length;
		if (h1 !== 1) fail(rel, `expected exactly one <h1>, found ${h1}`);
	}

	// 3. Section ids on the home page.
	const home = htmlFiles.get(path.join(buildDir, 'index.html'));
	if (!home) {
		fail('index.html', 'missing');
	} else {
		try {
			for (const id of readSectionIds(fs.readFileSync(siteSourcePath, 'utf8'))) {
				if (!home.ids.has(id)) fail('index.html', `no element with id "${id}" (sectionIds in src/lib/site.ts)`);
			}
		} catch (error) {
			fail(path.relative(rootDir, siteSourcePath), error.message);
		}
	}

	// External URLs the pages link to with a plain <a href>.
	const anchorHrefs = new Set();
	for (const { tags, at } of htmlFiles.values()) {
		for (const tag of tags) {
			if (tag.name !== 'a' && tag.name !== 'area') continue;
			const href = tag.attrs.get('href');
			if (href === undefined) continue;
			const target = classify(href, at);
			if (target.kind === 'external') {
				anchorHrefs.add(target.url);
				anchorHrefs.add(href.trim());
			}
		}
	}

	// Checks one internal reference: the file exists and the fragment is an id.
	const checkInternal = (rel, what, ref, target) => {
		const file = resolveFile(buildDir, target.pathname);
		if (!file) {
			fail(rel, `${what} "${ref}" does not resolve to a file in the build`);
			return;
		}
		if (target.fragment) {
			const doc = htmlFiles.get(file);
			if (doc && !doc.ids.has(target.fragment)) {
				fail(rel, `${what} "${ref}": no element with id "${target.fragment}" in ${doc.rel}`);
			}
		}
	};

	const checkCss = (rel, at, text, label) => {
		const { problems, refs } = scanCss(text);
		for (const problem of problems) fail(rel, `${label}${problem}`);
		for (const ref of refs) {
			const target = classify(ref, at);
			if (target.kind === 'internal') checkInternal(rel, `${label}CSS url`, ref, target);
			else if (target.kind === 'invalid') fail(rel, `${label}CSS url "${ref}" is not a valid URL`);
			// 'external' is already reported by scanCss.
		}
	};

	// 4, 6, 7. Every URL in every HTML file.
	for (const { rel, at, tags } of htmlFiles.values()) {
		for (const tag of tags) {
			const isAnchor = tag.name === 'a' || tag.name === 'area';
			const rels = relTokens(tag);
			const isPointerLink = tag.name === 'link' && rels.length > 0 && rels.every((r) => POINTER_RELS.has(r));
			const what = `<${tag.name}${tag.name === 'link' && rels.length ? ` rel="${rels.join(' ')}"` : ''}>`;

			const refs = [];
			for (const name of URL_ATTRS) {
				if (tag.attrs.has(name)) refs.push([name, tag.attrs.get(name)]);
			}
			for (const name of ['srcset', 'imagesrcset']) {
				if (tag.attrs.has(name)) for (const url of srcsetUrls(tag.attrs.get(name))) refs.push([name, url]);
			}
			if (tag.attrs.has('ping')) {
				for (const url of tag.attrs.get('ping').split(/\s+/).filter(Boolean)) refs.push(['ping', url]);
			}

			for (const [name, ref] of refs) {
				const target = classify(ref, at);
				if (target.kind === 'invalid') {
					fail(rel, `${what} ${name} "${ref}" is not a valid URL`);
				} else if (target.kind === 'external') {
					const plainLink = name === 'href' && (isAnchor || isPointerLink);
					if (!plainLink) fail(rel, `${what} ${name} loads from a third-party origin: ${ref}`);
				} else if (target.kind === 'internal') {
					if (isApiPath(target.pathname)) {
						// 8. Not a file: only a form's target may name the API.
						if (name !== 'action' && name !== 'formaction') {
							fail(rel, `${what} ${name} "${ref}" points at the API (${API_PREFIX}), which is not a page or a file`);
						}
					} else {
						checkInternal(rel, `${what} ${name}`, ref, target);
					}
				}
			}

			if (tag.name === 'meta') {
				const key = (tag.attrs.get('property') ?? tag.attrs.get('name') ?? '').toLowerCase();
				const content = tag.attrs.get('content') ?? '';
				// 7. Social images: an absolute URL on this origin, and the file exists.
				if (/^(?:og:image(?::url|:secure_url)?|twitter:image(?::src)?)$/.test(key)) {
					const target = classify(content, at);
					if (target.kind === 'internal' && /^https:\/\//i.test(content.trim())) {
						checkInternal(rel, `<meta ${key}>`, content, target);
					} else {
						fail(rel, `<meta ${key}> must be an absolute ${ORIGIN} URL, found "${content}"`);
					}
				}
				if ((tag.attrs.get('http-equiv') ?? '').toLowerCase() === 'refresh') {
					const url = /url\s*=\s*["']?([^"']+)/i.exec(content)?.[1];
					if (url && classify(url, at).kind === 'external') {
						fail(rel, `<meta http-equiv="refresh"> goes to a third-party origin: ${url}`);
					}
				}
			}

			if (tag.name === 'script' && !tag.attrs.has('src')) {
				const type = (tag.attrs.get('type') ?? '').toLowerCase();
				const isData = type !== '' && type !== 'module' && !/javascript|ecmascript/.test(type);
				if (!isData) for (const problem of scanJs(tag.text ?? '', anchorHrefs)) fail(rel, `inline ${problem}`);
			}
			if (tag.name === 'style') checkCss(rel, at, tag.text ?? '', 'inline <style>: ');
			if (tag.attrs.has('style')) checkCss(rel, at, tag.attrs.get('style'), 'style attribute: ');
		}
	}

	// 8. No file where the API is routed.
	for (const file of files) {
		const rel = relOf(file);
		if (isApiPath(`/${rel}`)) fail(rel, `is under ${API_PREFIX}, which CloudFront routes to the function: this file would never be served`);
	}

	// 9. No dev-only code. Every file is read as bytes, so images are covered too.
	for (const file of files) {
		const content = fs.readFileSync(file);
		for (const marker of DEV_ONLY_MARKERS) {
			if (content.includes(marker)) fail(relOf(file), `contains "${marker}": dev-only code is in the build`);
		}
	}

	// 6. CSS and JS files.
	for (const file of files) {
		const rel = relOf(file);
		if (/\.css$/i.test(file)) checkCss(rel, `/${rel}`, fs.readFileSync(file, 'utf8'), '');
		else if (/\.m?js$/i.test(file)) {
			for (const problem of scanJs(fs.readFileSync(file, 'utf8'), anchorHrefs)) fail(rel, problem);
		}
	}

	// 7. Icons the web manifest lists.
	for (const { rel, at, tags } of pages) {
		for (const tag of tags) {
			if (tag.name !== 'link' || !relTokens(tag).includes('manifest')) continue;
			const target = classify(tag.attrs.get('href') ?? '', at);
			const file = target.kind === 'internal' ? resolveFile(buildDir, target.pathname) : null;
			if (!file) continue; // already reported above
			const manifestRel = relOf(file);
			let manifest;
			try {
				manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
			} catch (error) {
				fail(manifestRel, `not valid JSON (${error.message}); linked from ${rel}`);
				continue;
			}
			for (const icon of Array.isArray(manifest.icons) ? manifest.icons : []) {
				const src = typeof icon?.src === 'string' ? icon.src : '';
				const iconTarget = classify(src, `/${manifestRel}`);
				const message = `icon "${src}" does not resolve to a file in the build`;
				const known = errors.includes(`${manifestRel}: ${message}`);
				if (!known && (iconTarget.kind !== 'internal' || !resolveFile(buildDir, iconTarget.pathname))) {
					fail(manifestRel, message);
				}
			}
		}
	}

	// 5. The sitemap lists exactly the prerendered pages.
	const sitemapPath = path.join(buildDir, 'sitemap.xml');
	if (!fs.existsSync(sitemapPath)) {
		fail('sitemap.xml', 'missing');
	} else {
		const xml = stripComments(fs.readFileSync(sitemapPath, 'utf8'));
		const listed = [...xml.matchAll(/<loc>\s*([^<]*?)\s*<\/loc>/g)].map((m) => decodeEntities(m[1]));
		const expected = new Set(pages.map((page) => ORIGIN + page.at));
		const seen = new Set();
		for (const loc of listed) {
			if (seen.has(loc)) fail('sitemap.xml', `lists ${loc} more than once`);
			seen.add(loc);
			if (!expected.has(loc)) fail('sitemap.xml', `lists ${loc}, which is not a prerendered page`);
		}
		for (const url of expected) {
			if (!seen.has(url)) fail('sitemap.xml', `does not list the prerendered page ${url}`);
		}
	}

	return { errors, pages: pages.map((page) => page.at).sort() };
}

function relTokens(tag) {
	return (tag.attrs.get('rel') ?? '').toLowerCase().split(/\s+/).filter(Boolean);
}

/* ---------- CLI ---------- */

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const buildDir = path.resolve(process.argv[2] ?? path.join(rootDir, 'build'));
	const { errors, pages } = checkBuild(buildDir);
	if (errors.length) {
		console.error(
			`Built-site check failed for ${buildDir} (${errors.length} issue${errors.length === 1 ? '' : 's'}):`
		);
		for (const error of errors) console.error(`  - ${error}`);
		process.exit(1);
	}
	console.log(`Built-site check passed: ${pages.length} pages (${pages.join(', ')}) in ${buildDir}.`);
}
