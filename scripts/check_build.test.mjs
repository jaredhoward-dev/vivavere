// Tests for the built-site checker's API-prefix and dev-only rules
// (check_build.mjs, rules 6, 8 and 9), on small made-up builds.
//
//   node --test scripts/check_build.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

import { API_PREFIX, DEV_ONLY_MARKERS, ORIGIN, checkBuild, isApiPath, scanJs } from './check_build.mjs';

const made = [];
after(() => {
	for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

function page(at, body = '') {
	return [
		'<!doctype html>',
		'<html lang="en">',
		'<head>',
		'<title>Page</title>',
		'<meta name="description" content="A page.">',
		`<link rel="canonical" href="${ORIGIN}${at}">`,
		'</head>',
		`<body><h1 id="top">Page</h1>${body}</body>`,
		'</html>'
	].join('\n');
}

/**
 * Writes a build that passes every rule, plus `extra` ({ relative path: content }),
 * and returns the checker's errors for it. `homeBody` is added to the home page.
 */
function errorsFor({ homeBody = '', extra = {} } = {}) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-build-'));
	made.push(dir);
	const build = path.join(dir, 'build');
	const files = {
		'index.html': page('/', homeBody),
		'privacy/index.html': page('/privacy/'),
		'404.html': '<!doctype html><html lang="en"><head><title>Not found</title></head><body></body></html>',
		'sitemap.xml': `<urlset><url><loc>${ORIGIN}/</loc></url><url><loc>${ORIGIN}/privacy/</loc></url></urlset>`,
		...extra
	};
	for (const [rel, content] of Object.entries(files)) {
		const file = path.join(build, ...rel.split('/'));
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, content);
	}
	const site = path.join(dir, 'site.ts');
	fs.writeFileSync(site, "export const sectionIds = { top: 'top' };\n");
	return checkBuild(build, site).errors;
}

test('the made-up build passes as it is', () => {
	assert.deepEqual(errorsFor(), []);
});

test('isApiPath: the prefix and everything under it, nothing beside it', () => {
	assert.equal(API_PREFIX, '/api/');
	for (const yes of ['/api', '/api/', '/api/inquiry', '/api/health']) assert.equal(isApiPath(yes), true, yes);
	for (const no of ['/', '/apiary/', '/privacy/', '/docs/api/']) assert.equal(isApiPath(no), false, no);
});

test('a same-origin fetch of the API in a bundle passes', () => {
	const js = "const r = await fetch('/api/inquiry', { method: 'POST', body });";
	assert.deepEqual(scanJs(js, new Set()), []);
	assert.deepEqual(errorsFor({ extra: { '_app/immutable/chunk.js': js } }), []);
});

test('an absolute third-party URL in a bundle still fails', () => {
	const js = "await fetch('https://forms.example.com/api/inquiry', { method: 'POST', body });";
	assert.deepEqual(scanJs(js, new Set()), ['third-party URL in script: https://forms.example.com/api/inquiry']);
	assert.deepEqual(errorsFor({ extra: { '_app/immutable/chunk.js': js } }), [
		'_app/immutable/chunk.js: third-party URL in script: https://forms.example.com/api/inquiry'
	]);
	assert.deepEqual(scanJs("fetch('//forms.example.com/api/inquiry')", new Set()), [
		'protocol-relative URL in script: //forms.example.com/api/inquiry'
	]);
});

test('a form may post to the API, by action or formaction', () => {
	const homeBody =
		'<form method="post" action="/api/inquiry"><button formaction="/api/inquiry">Send</button></form>';
	assert.deepEqual(errorsFor({ homeBody }), []);
});

test('a form posting to another origin still fails', () => {
	const errors = errorsFor({ homeBody: '<form method="post" action="https://forms.example.com/api/inquiry"></form>' });
	assert.deepEqual(errors, [
		'index.html: <form> action loads from a third-party origin: https://forms.example.com/api/inquiry'
	]);
});

test('a link, script or image pointing at the API fails: it is not a page or a file', () => {
	const errors = errorsFor({
		homeBody: '<a href="/api/inquiry">x</a><script src="/api/x.js"></script><img src="/api/health" alt="">'
	});
	assert.deepEqual(errors, [
		'index.html: <a> href "/api/inquiry" points at the API (/api/), which is not a page or a file',
		'index.html: <script> src "/api/x.js" points at the API (/api/), which is not a page or a file',
		'index.html: <img> src "/api/health" points at the API (/api/), which is not a page or a file'
	]);
});

test('a link to a page that is not there is still a broken link', () => {
	assert.deepEqual(errorsFor({ homeBody: '<a href="/apiary/">x</a><a href="/privacy/">y</a>' }), [
		'index.html: <a> href "/apiary/" does not resolve to a file in the build'
	]);
});

test('a file under api/ in the build fails: CloudFront would never serve it', () => {
	assert.deepEqual(errorsFor({ extra: { 'api/health': '{"ok":true}' } }), [
		'api/health: is under /api/, which CloudFront routes to the function: this file would never be served'
	]);
});

test('a dev-only marker anywhere in the build fails', () => {
	assert.ok(DEV_ONLY_MARKERS.includes('INQUIRY_DEV_MODE'));
	const errors = errorsFor({
		homeBody: '<script type="application/json">{"INQUIRY_DEV_MODE":"1"}</script>',
		extra: { '_app/immutable/chunk.js': 'if (env.INQUIRY_DEV_MODE) mock();' }
	});
	assert.deepEqual(errors, [
		'_app/immutable/chunk.js: contains "INQUIRY_DEV_MODE": dev-only code is in the build',
		'index.html: contains "INQUIRY_DEV_MODE": dev-only code is in the build'
	]);
});
