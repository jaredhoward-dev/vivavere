// Tests for the shared guard config (config.mjs) and its example (node:test: `node --test scripts/ci-guards/*.test.mjs`).
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { options } from './check_claude_tooling.mjs';
import { projectSlug } from './check_client_terms.mjs';
import { settings } from './check_doc_links.mjs';
import { CONFIG_PATH, loadConfig, regexes } from './config.mjs';

test('no config.json is an empty config; a broken one is a loud error', (t) => {
	const root = mkdtempSync(join(tmpdir(), 'guard-config-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	assert.deepEqual(loadConfig(root), {});
	mkdirSync(join(root, 'scripts/ci-guards'), { recursive: true });
	writeFileSync(join(root, CONFIG_PATH), '{ "claudeTooling": ');
	assert.throws(() => loadConfig(root), /config\.json is not valid JSON/);
});

test('regexes compiles strings and refuses anything else', () => {
	assert.ok(regexes(['^a', 'b$'], 'x')[0].test('abc'));
	assert.deepEqual(regexes(undefined, 'x'), []);
	assert.throws(() => regexes('^a', 'claudeTooling.ignore'), /claudeTooling\.ignore must be a list/);
});

test('config.example.json is valid and every guard accepts its section', () => {
	const cfg = JSON.parse(readFileSync(new URL('./config.example.json', import.meta.url), 'utf8'));
	assert.equal(typeof cfg.claudeTooling.strict, 'boolean');
	assert.ok(options(cfg.claudeTooling).placeholders.length > 2);
	assert.ok(settings(cfg.docLinks).skip.includes(cfg.docLinks.skip[0]));
	assert.equal(projectSlug(cfg.clientTerms.project, '/r/x', null), cfg.clientTerms.project);
	assert.ok(Array.isArray(cfg.envIsolation.requiredFiles) && Array.isArray(cfg.envIsolation.localHosts));
});
