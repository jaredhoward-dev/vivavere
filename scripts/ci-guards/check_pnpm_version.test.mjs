// Tests for the pnpm version guard (check_pnpm_version.mjs): what it reads as a pnpm/action-setup step's
// `version:`, when it applies, and that this repo's own workflows pass it.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkWorkflows, main, pnpmVersionSteps } from './check_pnpm_version.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const USES = 'pnpm/action-setup@0e279bb959325dab635dd2c09392533439d90093 # v6.0.8';

/** A workflow whose steps are `steps`, the first on line 5. */
const wf = (/** @type {string} */ steps) => `on: push\njobs:\n  a:\n    steps:\n${steps}`;
const found = (/** @type {string} */ steps) => pnpmVersionSteps(wf(steps));

/**
 * @param {Record<string, string>} files repo-relative path -> content
 * @param {(root: string) => void} run
 */
function withRepo(files, run) {
	const root = mkdtempSync(join(tmpdir(), 'pnpm-version-'));
	try {
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(join(root, path, '..'), { recursive: true });
			writeFileSync(join(root, path), text);
		}
		run(root);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
}

test('a step naming a version is found at the line that names it, in every shape', () => {
	assert.deepEqual(found(`      - name: Set up pnpm\n        uses: ${USES}\n        with:\n          version: 10\n`), [8]);
	assert.deepEqual(found(`      - uses: ${USES}\n        with:\n          run_install: false\n          version: 10\n`), [8], 'uses first, not the first input');
	assert.deepEqual(found(`      - with:\n          version: 10\n        uses: ${USES}\n`), [6], 'with before uses');
	assert.deepEqual(found(`      - uses: ${USES}\n        with: { run_install: false, version: 10 }\n`), [6], 'flow mapping');
	assert.deepEqual(found(`      - uses: "pnpm/action-setup@v6"\n\n        # why\n        with:\n          'version': 10\n`), [9], 'quoted, after a blank line and a comment');
	assert.deepEqual(found(`      - uses: ${USES}\n        with:\n          version: 10\n      - uses: ${USES}\n        with:\n          version: 9\n`), [7, 10], 'each step');
});

test('a step that names no version passes', () => {
	assert.deepEqual(found(`      - uses: ${USES}\n        # version: 10 comes from packageManager\n`), []);
	assert.deepEqual(found(`      - uses: ${USES}\n        with:\n          # version: 10\n          run_install: false\n`), []);
	assert.deepEqual(found(`      - uses: ${USES}\n      - uses: other/tool@v1\n        with:\n          version: 1\n`), [], "a later step's version is not this one's");
	assert.deepEqual(found(`      - uses: ${USES}\n        env:\n          version: 10\n`), [], 'only an input counts');
	assert.deepEqual(found(`      # - uses: ${USES}\n      #   with:\n      #     version: 10\n`), []);
	assert.deepEqual(found('      - uses: other/tool@v1\n        with:\n          version: 1\n'), []);
	assert.deepEqual(found(`      - uses: ${USES}\r\n        with:\r\n          run_install: false\r\n`), [], 'CRLF');
});

const BAD = wf(`      - uses: ${USES}\n        with:\n          version: 10\n`);
const pkg = (/** @type {string | undefined} */ packageManager) => JSON.stringify({ name: 'x', packageManager });

test('it refuses the version only while the root package.json pins pnpm', () => {
	withRepo({ '.github/workflows/a.yml': BAD, 'package.json': pkg('pnpm@10.33.2') }, (root) => assert.equal(main(root), 1));
	withRepo({ '.github/workflows/a.yaml': BAD, 'package.json': pkg('pnpm@10.33.2+sha512.abc') }, (root) => assert.equal(main(root), 1));
	withRepo({ '.github/actions/setup/action.yml': BAD, '.github/workflows/a.yml': 'on: push\n', 'package.json': pkg('pnpm@10.33.2') }, (root) =>
		assert.deepEqual(checkWorkflows(root), { files: 2, findings: [{ file: '.github/actions/setup/action.yml', line: 7 }], unversioned: [] })
	);
	withRepo({ '.github/workflows/a.yml': BAD, 'package.json': pkg(undefined) }, (root) => assert.equal(main(root), 0, 'nothing pinned: the action needs the version'));
	withRepo({ '.github/workflows/a.yml': BAD, 'package.json': pkg('yarn@4.0.0') }, (root) => assert.equal(main(root), 0));
	withRepo({ '.github/workflows/a.yml': BAD }, (root) => assert.equal(main(root), 0, 'no package.json'));
});

test('a pinned repo whose workflows drop the version passes; one with no workflows fails as vacuous', () => {
	const good = wf(`      - uses: ${USES}\n`);
	withRepo({ '.github/workflows/a.yml': good, 'package.json': pkg('pnpm@10.33.2') }, (root) => assert.equal(main(root), 0));
	withRepo({ 'package.json': pkg('pnpm@10.33.2') }, (root) => assert.equal(main(root), 1));
});

test('a pnpm repo that pins no version anywhere is refused: the action would find none', () => {
	const bare = wf(`      - uses: ${USES}\n`);
	const lock = { 'pnpm-lock.yaml': "lockfileVersion: '9.0'\n" };
	withRepo({ ...lock, '.github/workflows/a.yml': bare, 'package.json': pkg(undefined) }, (root) => assert.equal(main(root), 1));
	withRepo({ ...lock, '.github/workflows/a.yml': BAD + `      - uses: ${USES}\n`, 'package.json': pkg(undefined) }, (root) => assert.equal(main(root), 1, 'one step of two'));
	withRepo({ ...lock, '.github/workflows/a.yml': BAD, 'package.json': pkg(undefined) }, (root) => assert.equal(main(root), 0, 'the step names it'));
	withRepo({ '.github/workflows/a.yml': bare, 'package.json': pkg(undefined) }, (root) => assert.equal(main(root), 0, 'no lockfile: the workflows skip pnpm'));
});

test("this repo's workflows pass", () => {
	assert.equal(main(ROOT), 0);
	// `base` has no package.json, so main() has nothing to compare there, yet its workflows are synced into
	// repos that pin pnpm: hold them to the rule as if this one did.
	if (!existsSync(join(ROOT, 'package.json'))) assert.deepEqual(checkWorkflows(ROOT).findings, []);
});
