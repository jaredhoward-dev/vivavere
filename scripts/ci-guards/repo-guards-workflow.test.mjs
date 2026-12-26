// Tests for .github/workflows/repo-guards.yml (node:test: `node --test scripts/ci-guards/*.test.mjs`): it stays a
// reusable workflow, runs every guard by a path that exists, and pins its actions.
import assert from 'node:assert/strict';
import { existsSync, globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const text = readFileSync(join(ROOT, '.github/workflows/repo-guards.yml'), 'utf8');

test('it is called by ci.yml (workflow_call), never triggered on its own pushes or PRs', () => {
	const on = text.split(/^jobs:/m)[0];
	assert.match(on, /^ {2}workflow_call:/m);
	assert.doesNotMatch(on, /^ {2}(push|pull_request):/m);
});

test('every guard it runs exists, and every glob it tests matches', () => {
	const runs = [...text.matchAll(/^\s+run: node (.+)$/gm)].map((m) => m[1].split(/\s+/).filter((w) => !w.startsWith('-')));
	assert.ok(runs.length >= 5, `found ${runs.length} node steps`);
	for (const words of runs) {
		for (const w of words) {
			if (w.includes('*')) assert.ok(globSync(w, { cwd: ROOT }).length > 0, `${w} matches nothing`);
			else assert.ok(existsSync(join(ROOT, w)), `${w} does not exist`);
		}
	}
});

test('every action is pinned to a full commit SHA', () => {
	for (const [, ref] of text.matchAll(/^\s+- uses: ([^\s#]+)/gm)) assert.match(ref, /@[0-9a-f]{40}$/, ref);
});
