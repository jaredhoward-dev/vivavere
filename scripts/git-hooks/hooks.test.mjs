// Tests for .githooks/ and their wiring to .pre-commit-config.yaml (node:test: `node --test scripts/git-hooks/*.test.mjs`).
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const HOOKS = ['pre-commit', 'commit-msg', 'pre-push'];
const config = readFileSync(join(ROOT, '.pre-commit-config.yaml'), 'utf8');

/** The lines of the hook entry `- id: <id>`, up to the next entry. */
function hook(/** @type {string} */ id) {
	const lines = config.split('\n');
	const start = lines.findIndex((l) => l.trim() === `- id: ${id}`);
	assert.notEqual(start, -1, `${id} is not configured`);
	const out = [];
	for (const line of lines.slice(start + 1)) {
		if (/^\s*(- |#)/.test(line) || line.trim() === '') break;
		out.push(line.trim());
	}
	return out;
}

test('every hook in .githooks/ is executable (git ignores a hook that is not)', () => {
	for (const name of HOOKS) assert.ok(statSync(join(ROOT, '.githooks', name)).mode & 0o111, `.githooks/${name}`);
});

test('the client-terms hooks run the guard, and .githooks/ runs it itself and skips them by id', () => {
	assert.ok(hook('client-terms').includes('entry: node scripts/ci-guards/check_client_terms.mjs --staged'));
	assert.ok(hook('client-terms-message').includes('entry: node scripts/ci-guards/check_client_terms.mjs --message'));
	for (const name of ['pre-commit', 'commit-msg']) {
		const sh = readFileSync(join(ROOT, '.githooks', name), 'utf8');
		assert.match(sh, /node scripts\/ci-guards\/check_client_terms\.mjs --(staged|message)/, `${name} runs the guard`);
		assert.match(sh, /SKIP="client-terms,client-terms-message\$\{SKIP:\+,\$SKIP\}"/, `${name} skips the framework's copies`);
	}
});

test('.pre-commit-config.yaml no longer tells anyone to run `pre-commit install` (it refuses with core.hooksPath set)', () => {
	assert.doesNotMatch(config, /^# Install once with: pre-commit install/m);
});

// pre-push, end to end in a throwaway repo: the hook reads `<lref> <lsha> <rref> <rsha>` lines on stdin.
function repo(/** @type {import('node:test').TestContext} */ t) {
	const dir = mkdtempSync(join(tmpdir(), 'githooks-'));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
	const git = (/** @type {string[]} */ ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd: dir, env, encoding: 'utf8' }).trim();
	git('init', '-q', '-b', 'main');
	mkdirSync(join(dir, '.githooks'));
	copyFileSync(join(ROOT, '.githooks/pre-push'), join(dir, '.githooks/pre-push'));
	const commit = (/** @type {string} */ path) => {
		mkdirSync(join(dir, path, '..'), { recursive: true });
		writeFileSync(join(dir, path), `${Math.random()}\n`);
		git('add', path);
		git('commit', '-q', '-m', path);
		return git('rev-parse', 'HEAD');
	};
	const local = (/** @type {number} */ code) => {
		writeFileSync(join(dir, '.githooks/pre-push.local'), `#!/bin/sh\necho ran > "${join(dir, 'ran')}"\nexit ${code}\n`);
		chmodSync(join(dir, '.githooks/pre-push.local'), 0o755);
	};
	const push = (/** @type {string} */ from, /** @type {string} */ to) => {
		rmSync(join(dir, 'ran'), { force: true });
		const r = spawnSync('bash', ['.githooks/pre-push', 'origin', 'url'], { cwd: dir, env, input: `refs/heads/main ${to} refs/heads/main ${from}\n`, encoding: 'utf8' });
		let ran = false;
		try {
			ran = statSync(join(dir, 'ran')).isFile();
		} catch {}
		return { status: r.status, ran };
	};
	return { commit, local, push };
}

test('pre-push does nothing without a pre-push.local', (t) => {
	const r = repo(t);
	const a = r.commit('README.md');
	const b = r.commit('src/x.js');
	assert.deepEqual(r.push(a, b), { status: 0, ran: false });
});

test('pre-push runs pre-push.local when code changed, skips a docs-only push, and blocks on failure', (t) => {
	const r = repo(t);
	const a = r.commit('README.md');
	const b = r.commit('docs/guide.md');
	const c = r.commit('src/x.js');
	r.local(0);
	assert.deepEqual(r.push(a, b), { status: 0, ran: false }, 'docs only');
	assert.deepEqual(r.push(b, c), { status: 0, ran: true }, 'code');
	r.local(1);
	assert.deepEqual(r.push(b, c), { status: 1, ran: true }, 'failing gate blocks the push');
});

test('pre-commit runs the client terms guard, then pre-commit.local, and stops on its failure', (t) => {
	const dir = mkdtempSync(join(tmpdir(), 'githooks-'));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', CLIENT_TERMS_FILE: join(dir, 'absent.txt') };
	execFileSync('git', ['init', '-q'], { cwd: dir, env });
	mkdirSync(join(dir, '.githooks'));
	mkdirSync(join(dir, 'scripts/ci-guards'), { recursive: true });
	copyFileSync(join(ROOT, '.githooks/pre-commit'), join(dir, '.githooks/pre-commit'));
	for (const f of ['check_client_terms.mjs', 'config.mjs']) copyFileSync(join(ROOT, 'scripts/ci-guards', f), join(dir, 'scripts/ci-guards', f));
	const run = () => spawnSync('sh', ['.githooks/pre-commit'], { cwd: dir, env, encoding: 'utf8' });
	assert.equal(run().status, 0, 'no local hook, no terms file: passes');
	writeFileSync(join(dir, '.githooks/pre-commit.local'), '#!/bin/sh\necho project-hook >&2\nexit 3\n');
	chmodSync(join(dir, '.githooks/pre-commit.local'), 0o755);
	const r = run();
	assert.notEqual(r.status, 0);
	assert.match(r.stderr, /project-hook/);
});
