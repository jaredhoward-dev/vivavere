// Unit tests for api-viewer-request.js. Run from the repo root:
//
//   node --test infra/functions/api-viewer-request.test.mjs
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

const source = readFileSync(new URL('./api-viewer-request.js', import.meta.url), 'utf8');
const sandbox = vm.createContext({});
vm.runInContext(source, sandbox);
const handler = sandbox.handler;

function event(ip, headers = {}, overrides = {}) {
	return {
		version: '1.0',
		context: { eventType: 'viewer-request' },
		viewer: { ip },
		request: {
			method: 'POST',
			uri: '/api/inquiry',
			querystring: {},
			headers: { host: { value: 'vivavere.com' }, ...headers },
			cookies: {},
			...overrides
		}
	};
}

// Objects made inside the sandbox have its prototypes, which deepStrictEqual
// tells apart from this realm's; a JSON round trip compares the data alone.
function plain(value) {
	return JSON.parse(JSON.stringify(value));
}

test('the source stays a CloudFront Function: a top-level handler, no module syntax', () => {
	assert.equal(typeof handler, 'function');
	assert.doesNotMatch(source, /^\s*(export|import)\s/m);
	assert.doesNotMatch(source, /module\.exports|require\(/);
});

test('the connection address is written to true-client-ip, IPv4 and IPv6', () => {
	assert.deepEqual(plain(handler(event('198.51.100.7')).headers['true-client-ip']), { value: '198.51.100.7' });
	assert.deepEqual(plain(handler(event('2001:db8:85a3::8a2e:370:7334')).headers['true-client-ip']), {
		value: '2001:db8:85a3::8a2e:370:7334'
	});
});

test('the value is the bare address: no port, no brackets', () => {
	assert.equal(handler(event('2001:db8::1')).headers['true-client-ip'].value, '2001:db8::1');
});

test('a true-client-ip the visitor sent is replaced, not kept or appended to', () => {
	const result = handler(event('198.51.100.7', { 'true-client-ip': { value: '203.0.113.50' } }));
	assert.deepEqual(plain(result.headers['true-client-ip']), { value: '198.51.100.7' });
});

test('a repeated true-client-ip from the visitor leaves no second value behind', () => {
	const sent = {
		'true-client-ip': {
			value: '203.0.113.50',
			multiValue: [{ value: '203.0.113.50' }, { value: '203.0.113.51' }]
		}
	};
	const result = handler(event('198.51.100.7', sent));
	assert.deepEqual(plain(result.headers['true-client-ip']), { value: '198.51.100.7' });
	assert.equal(result.headers['true-client-ip'].multiValue, undefined);
});

test('a cloudfront-viewer-address on the request is dropped', () => {
	const result = handler(event('198.51.100.7', { 'cloudfront-viewer-address': { value: '203.0.113.50:46532' } }));
	assert.equal('cloudfront-viewer-address' in result.headers, false);
	assert.equal(JSON.stringify(result).includes('203.0.113.50'), false);
});

test('x-forwarded-for is left as it came: the inquiry function never reads it', () => {
	const result = handler(event('198.51.100.7', { 'x-forwarded-for': { value: '203.0.113.50' } }));
	assert.deepEqual(plain(result.headers['x-forwarded-for']), { value: '203.0.113.50' });
	assert.equal(result.headers['true-client-ip'].value, '198.51.100.7');
});

test('the headers the request is signed and checked with pass through untouched', () => {
	const sent = {
		'content-type': { value: 'application/json' },
		origin: { value: 'https://vivavere.com' },
		'x-amz-content-sha256': { value: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855' }
	};
	const result = handler(event('198.51.100.7', sent));
	for (const name of Object.keys(sent)) {
		assert.deepEqual(plain(result.headers[name]), sent[name], name);
	}
	assert.deepEqual(plain(result.headers.host), { value: 'vivavere.com' });
});

test('the request is returned, never a response: no redirect on any host, path or method', () => {
	for (const [host, uri, method] of [
		['vivavere.com', '/api/inquiry', 'POST'],
		['www.vivavere.com', '/api/inquiry', 'POST'],
		['vivavere.com', '/api/health', 'GET'],
		['vivavere.com', '/api/', 'GET'],
		['vivavere.com', '/api/unknown', 'DELETE']
	]) {
		const querystring = { q: { value: '1' } };
		const result = handler(event('198.51.100.7', { host: { value: host } }, { uri, method, querystring }));
		assert.equal(result.statusCode, undefined, `${method} ${host}${uri}`);
		assert.equal(result.uri, uri);
		assert.equal(result.method, method);
		assert.deepEqual(plain(result.querystring), querystring);
	}
});
