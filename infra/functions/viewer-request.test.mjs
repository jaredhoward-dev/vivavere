// Unit tests for viewer-request.js. Run from the repo root:
//
//   node --test infra/functions/viewer-request.test.mjs
//
// No dependencies: Node's built-in test runner only. The function file is a
// CloudFront Function, not a module (the runtime has no `export`), so it is
// read as text and evaluated in an empty sandbox, which also proves it touches
// no Node global. Node is far more permissive than cloudfront-js-2.0, so this
// checks the logic, not runtime compatibility.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('./viewer-request.js', import.meta.url), 'utf8');
const sandbox = vm.createContext({});
vm.runInContext(source, sandbox);
const handler = sandbox.handler;

function event(host, uri, querystring = {}) {
	return {
		version: '1.0',
		context: { eventType: 'viewer-request' },
		viewer: { ip: '198.51.100.1' },
		request: {
			method: 'GET',
			uri,
			querystring,
			headers: { host: { value: host } },
			cookies: {}
		}
	};
}

function location(result) {
	assert.equal(result.statusCode, 301);
	return result.headers.location.value;
}

test('the source stays a CloudFront Function: a top-level handler, no module syntax', () => {
	assert.equal(typeof handler, 'function');
	assert.doesNotMatch(source, /^\s*(export|import)\s/m);
	assert.doesNotMatch(source, /module\.exports|require\(/);
});

test('root is rewritten to /index.html without a redirect', () => {
	const result = handler(event('vivavere.com', '/'));
	assert.equal(result.statusCode, undefined);
	assert.equal(result.uri, '/index.html');
});

test('a directory URL is rewritten to its index.html', () => {
	assert.equal(handler(event('vivavere.com', '/about/')).uri, '/about/index.html');
	assert.equal(handler(event('vivavere.com', '/a/b/')).uri, '/a/b/index.html');
});

test('a dotted directory with a trailing slash is still a directory', () => {
	assert.equal(handler(event('vivavere.com', '/v1.2/')).uri, '/v1.2/index.html');
});

test('files pass through untouched', () => {
	for (const uri of ['/404.html', '/robots.txt', '/sitemap.xml', '/_app/immutable/chunks/a.B1c2.js', '/.well-known/security.txt']) {
		const result = handler(event('vivavere.com', uri));
		assert.equal(result.statusCode, undefined, uri);
		assert.equal(result.uri, uri);
	}
});

test('everything under /.well-known/ passes through untouched, extension or not', () => {
	for (const uri of [
		'/.well-known/security.txt',
		'/.well-known/x',
		'/.well-known/apple-app-site-association',
		'/.well-known/acme-challenge/token',
		'/.well-known/'
	]) {
		const result = handler(event('vivavere.com', uri));
		assert.equal(result.statusCode, undefined, uri);
		assert.equal(result.uri, uri);
	}
});

test('www under /.well-known/ still redirects to the apex, with the path unchanged', () => {
	assert.equal(location(handler(event('www.vivavere.com', '/.well-known/x'))), 'https://vivavere.com/.well-known/x');
	assert.equal(
		location(handler(event('www.vivavere.com', '/.well-known/security.txt'))),
		'https://vivavere.com/.well-known/security.txt'
	);
});

test('only a leading /.well-known/ segment is exempt', () => {
	assert.equal(location(handler(event('vivavere.com', '/a/.well-known/x'))), 'https://vivavere.com/a/.well-known/x/');
	assert.equal(location(handler(event('vivavere.com', '/.well-knownx/y'))), 'https://vivavere.com/.well-knownx/y/');
});

test('an extensionless path redirects to the trailing-slash form', () => {
	assert.equal(location(handler(event('vivavere.com', '/about'))), 'https://vivavere.com/about/');
	assert.equal(location(handler(event('vivavere.com', '/a/b'))), 'https://vivavere.com/a/b/');
});

test('www redirects to the apex, keeping the path', () => {
	assert.equal(location(handler(event('www.vivavere.com', '/'))), 'https://vivavere.com/');
	assert.equal(location(handler(event('www.vivavere.com', '/about/'))), 'https://vivavere.com/about/');
	assert.equal(location(handler(event('www.vivavere.com', '/robots.txt'))), 'https://vivavere.com/robots.txt');
});

test('www and a missing slash are fixed in one redirect, not two', () => {
	assert.equal(location(handler(event('www.vivavere.com', '/about'))), 'https://vivavere.com/about/');
});

test('redirects keep the query string, repeated keys and bare keys included', () => {
	const querystring = {
		utm_source: { value: 'news' },
		tag: { value: 'a', multiValue: [{ value: 'a' }, { value: 'b%20c' }] },
		flag: { value: '' }
	};
	assert.equal(
		location(handler(event('www.vivavere.com', '/about', querystring))),
		'https://vivavere.com/about/?utm_source=news&tag=a&tag=b%20c&flag'
	);
});

test('a rewrite leaves the query string alone', () => {
	const querystring = { q: { value: '1' } };
	const result = handler(event('vivavere.com', '/about/', querystring));
	assert.equal(result.uri, '/about/index.html');
	assert.deepEqual(result.querystring, querystring);
});

test('a double-slash path cannot become an off-site redirect', () => {
	const target = location(handler(event('vivavere.com', '//example')));
	assert.equal(target, 'https://vivavere.com//example/');
	assert.equal(new URL(target).host, 'vivavere.com');
});

test('only a leading www. label is stripped', () => {
	assert.equal(handler(event('wwwx.vivavere.com', '/')).statusCode, undefined);
	assert.equal(location(handler(event('www.www.vivavere.com', '/'))), 'https://www.vivavere.com/');
});

test('redirects are cacheable for a bounded time', () => {
	const result = handler(event('www.vivavere.com', '/'));
	assert.equal(result.headers['cache-control'].value, 'public, max-age=3600');
});

test('a request with no Host header is served, not redirected', () => {
	const e = event('vivavere.com', '/about');
	delete e.request.headers.host;
	assert.equal(handler(e).uri, '/about');
});
