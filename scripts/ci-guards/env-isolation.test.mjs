// Tests for the env-isolation guard (env-isolation.mjs; node:test: `node --test scripts/ci-guards/*.test.mjs`).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkEnvFile, checkTrackedFiles, hostsIn, isLocalHost, mailDomainsIn, main, parseEnv } from './env-isolation.mjs';

const rules = (/** @type {string} */ file, /** @type {string} */ text) => checkEnvFile(file, text).map((f) => f.rule).join('\n');

test('tracked files: dev defaults, examples and key lists only', () => {
	const ok = [
		'backend/.env.development',
		'frontend/.env.development',
		'backend/.env.example',
		'infra/terraform.tfvars.example',
		'infra/prod.sops.yaml.example',
		'README.md',
		'frontend/src/lib/env.ts',
	];
	assert.deepEqual(checkTrackedFiles(ok), []);
	const bad = checkTrackedFiles(['.env', 'backend/.env.local', 'backend/.env.production', 'backend/.env.development.local', 'frontend/.env']);
	assert.deepEqual(
		bad.map((f) => f.file),
		['.env', 'backend/.env.local', 'backend/.env.production', 'backend/.env.development.local', 'frontend/.env']
	);
});

test('sops payloads, sops config and tfvars are refused', () => {
	const bad = checkTrackedFiles(['.sops.yaml', 'infra/prod.sops.yaml', 'x/secrets.sops.json', 'y/a.sops', 'infra/terraform.tfvars', 'infra/x.tfvars.json']);
	assert.equal(bad.length, 6);
	assert.equal(bad.filter((f) => /sops/.test(f.rule)).length, 4);
	assert.equal(bad.filter((f) => /Terraform/.test(f.rule)).length, 2);
});

test('parseEnv skips comments and blanks, strips quotes, keeps line numbers', () => {
	assert.deepEqual(parseEnv('# c\n\nA=1\nB="two"\n  # USERS_TABLE=x\nexport C=3\nnot a pair\n'), [
		{ line: 3, key: 'A', value: '1' },
		{ line: 4, key: 'B', value: 'two' },
		{ line: 6, key: 'C', value: '3' },
	]);
});

test('hostsIn and mailDomainsIn find what a value points at', () => {
	assert.deepEqual(hostsIn('http://localhost:7777,http://127.0.0.1:8888'), ['localhost', '127.0.0.1']);
	assert.deepEqual(hostsIn('smtp://u:p@mail.example.org:25'), ['mail.example.org']);
	assert.deepEqual(hostsIn('http://[::1]:3000'), ['::1']);
	assert.deepEqual(hostsIn('/api'), []);
	assert.ok(isLocalHost('app.localhost'));
	assert.ok(!isLocalHost('localhost.evil.com'));
	assert.deepEqual(mailDomainsIn('App <no-reply@localhost>'), ['localhost']);
	assert.ok(isLocalHost('mailpit', ['mailpit']) && !isLocalHost('mailpit'));
	assert.deepEqual(mailDomainsIn('smtp://user:pw@host.test'), [], "a URL's userinfo is a host, not an address");
});

// A typical committed backend default, shape for shape.
const backendOk = [
	'ALLOWED_ORIGINS=http://localhost:7777,http://127.0.0.1:7777,http://localhost:8888',
	'SITE_URL=http://localhost:7777',
	'PORT=3001',
	'CLOUDFRONT_SHARED_SECRET=',
	'DATA_LOCAL_DIR=.local/mirror',
	'#   DYNAMODB_ENDPOINT=http://127.0.0.1:8000',
	'MAIL_FROM="App <no-reply@localhost>"',
	'SMTP_HOST=127.0.0.1',
	'SMTP_PORT=1025',
	'DEV_ADMIN_EMAIL=admin@example.test',
	'AUTH_SESSION_KEY=dev-only-session-key-not-a-secret-0123456789',
	'# SITE_URL=https://app.example-real.com (comments may name real hosts)',
].join('\n');

test('a local-only backend dev default passes (positive control)', () => {
	assert.deepEqual(checkEnvFile('backend/.env.development', backendOk), []);
});

test('a non-local host fails, and the value is not echoed', () => {
	const f = checkEnvFile('backend/.env.development', 'DYNAMODB_ENDPOINT=https://hunter2@dynamodb.af-south-1.amazonaws.com\n');
	assert.equal(f.length, 1);
	assert.equal(f[0].line, 1);
	assert.doesNotMatch(f[0].rule, /hunter2|amazonaws/);
	assert.match(rules('backend/.env.development', 'SMTP_HOST=email-smtp.af-south-1.amazonaws.com'), /SMTP_HOST is not a local host/);
	assert.match(rules('backend/.env.development', 'SITE_URL=https://app.example-real.com'), /SITE_URL names a non-local host/);
});

test('docker-compose service names count as local once listed in localHosts', () => {
	const text = 'DATABASE_URL=postgres://app:app@db:5432/app\nSMTP_HOST=mailpit\n'; // trufflehog:ignore (synthetic compose-service fixture, not a credential)
	assert.equal(checkEnvFile('backend/.env.development', text).length, 2);
	assert.deepEqual(checkEnvFile('backend/.env.development', text, { localHosts: ['db', 'mailpit'] }), []);
});

test('an address on a real domain fails (no real mailbox in git); reserved domains pass', () => {
	assert.match(rules('backend/.env.development', 'DEV_ADMIN_EMAIL=someone@gmail.com'), /real domain/);
	assert.match(rules('backend/.env.development', 'MAIL_FROM="App <no-reply@app.example-real.com>"'), /real domain/);
	for (const v of ['a@example.test', 'a@localhost', 'a@x.example', 'a@example.com', 'a@nowhere.invalid']) {
		assert.deepEqual(checkEnvFile('backend/.env.development', `DEV_ADMIN_EMAIL=${v}`), [], v);
	}
});

test('a secret-named key is empty or dev-only-; AWS credentials are never set', () => {
	assert.match(rules('backend/.env.development', 'AUTH_SESSION_KEY=4f9c0e7a1b'), /AUTH_SESSION_KEY is neither empty nor a dev-only-/);
	assert.match(rules('backend/.env.development', 'CLOUDFRONT_SHARED_SECRET=abc'), /CLOUDFRONT_SHARED_SECRET/);
	assert.match(rules('backend/.env.development', 'API_TOKEN=abc'), /API_TOKEN/);
	assert.deepEqual(checkEnvFile('backend/.env.development', 'API_TOKEN=\nAUTH_CODE_KEY=dev-only-x\n'), []);
	for (const k of ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN', 'AWS_PROFILE']) {
		const f = checkEnvFile('backend/.env.development', `${k}=dev-only-x`);
		assert.equal(f.length, 1, k);
		assert.match(f[0].rule, /must not be committed/);
	}
	// Not secret-named: a key that merely contains KEY.
	assert.deepEqual(checkEnvFile('backend/.env.development', 'KEYBOARD_LAYOUT=us\nMONKEY_COUNT=3\n'), []);
});

test('local data paths stay inside the workspace', () => {
	for (const p of ['/home/someone/data', '~/data', '../private/x', 'C:\\data', '']) { // noqa: machine-path (a refused value under test, not a path this code reads)
		assert.match(rules('backend/.env.development', `DEM_LOCAL_FILE=${p}`), /relative path inside the workspace/, p);
	}
});

test('an .env.example is held to the project rules but not the dev-default rules', () => {
	assert.deepEqual(checkEnvFile('backend/.env.example', 'SITE_URL=https://app.example-real.com\nAPI_TOKEN=real\n'), []);
	const projectRules = (/** @type {{ file: string, key: string }} */ e) => (e.file.startsWith('frontend/') && !e.key.startsWith('PUBLIC_') ? ['not a PUBLIC_* key'] : []);
	assert.deepEqual(checkEnvFile('frontend/.env.example', 'SECRET=x', { projectRules }).map((f) => f.rule), ['not a PUBLIC_* key']);
});

test('the project rules see every entry with isDev, and report rules, never values', () => {
	/** @type {unknown[]} */
	const seen = [];
	const projectRules = (/** @type {any} */ e) => {
		seen.push(e);
		return e.key.endsWith('_SOURCE') && e.value !== 'local' ? [`${e.key} must be local`] : [];
	};
	const f = checkEnvFile('backend/.env.development', '# c\nA_SOURCE=s3\nB_SOURCE=local\n', { projectRules });
	assert.deepEqual(f, [{ file: 'backend/.env.development', line: 2, rule: 'A_SOURCE must be local' }]);
	assert.deepEqual(seen[0], { file: 'backend/.env.development', line: 2, key: 'A_SOURCE', value: 's3', isDev: true });
});

// End to end: main() in a throwaway git repo, with config.json and a project rules module.
const HERE = dirname(fileURLToPath(import.meta.url));
test('main reads requiredFiles and localHosts from config.json and loads env-isolation.local.mjs', async (t) => {
	const root = mkdtempSync(join(tmpdir(), 'env-isolation-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const put = (/** @type {string} */ p, /** @type {string} */ text) => {
		mkdirSync(dirname(join(root, p)), { recursive: true });
		writeFileSync(join(root, p), text);
	};
	execFileSync('git', ['init', '-q'], { cwd: root });
	mkdirSync(join(root, 'scripts/ci-guards'), { recursive: true });
	copyFileSync(join(HERE, 'config.mjs'), join(root, 'scripts/ci-guards/config.mjs'));
	put('backend/.env.development', 'SMTP_HOST=mailpit\nMAIL_TRANSPORT=console\n');
	put('scripts/ci-guards/config.json', JSON.stringify({ envIsolation: { requiredFiles: ['backend/.env.development'], localHosts: ['mailpit'] } }));
	const git = (/** @type {string[]} */ ...a) => execFileSync('git', a, { cwd: root });
	git('add', '-A');
	assert.equal(await main(root), 0);

	put('scripts/ci-guards/env-isolation.local.mjs', "export const checkEntry = (e) => (e.key === 'MAIL_TRANSPORT' && e.value === 'ses' ? ['MAIL_TRANSPORT must not be ses'] : []);\n");
	put('backend/.env.development', 'SMTP_HOST=mailpit\nMAIL_TRANSPORT=ses\n');
	assert.equal(await main(root), 1, 'the project rule fires');

	put('backend/.env.development', 'SMTP_HOST=mailpit\nMAIL_TRANSPORT=console\n');
	git('mv', 'backend/.env.development', 'backend/.env.example');
	assert.equal(await main(root), 1, 'a required file that is no longer tracked fails');

	put('scripts/ci-guards/env-isolation.local.mjs', 'export const nope = 1;\n');
	await assert.rejects(main(root), /must export checkEntry/);
});

test('env-isolation.local.mjs.example loads and its sample rules work', async (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'env-local-'));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	copyFileSync(join(HERE, 'env-isolation.local.mjs.example'), join(dir, 'env-isolation.local.mjs'));
	const { checkEntry } = await import(join(dir, 'env-isolation.local.mjs'));
	const base = { file: 'backend/.env.development', line: 1, isDev: true };
	assert.deepEqual(checkEntry({ ...base, key: 'DATA_SOURCE', value: 'local' }), []);
	assert.match(checkEntry({ ...base, key: 'DATA_SOURCE', value: 's3' }).join(), /must be local/);
	assert.match(checkEntry({ ...base, key: 'MAIL_TRANSPORT', value: 'ses' }).join(), /console or smtp/);
	assert.match(checkEntry({ ...base, file: 'frontend/.env.example', isDev: false, key: 'SECRET', value: '' }).join(), /PUBLIC_/);
});
