#!/usr/bin/env node
// One pnpm version per repo (from an estate project's workflow guard, rule `pnpm-version`): while the root
// package.json pins `packageManager: pnpm@…`, no `pnpm/action-setup` step names a `version:`. The action reads
// packageManager itself and fails the step when the two differ (ERR_PNPM_BAD_PM_VERSION), before anything
// runs. That broke one project's weekly dependency audit and its Dependabot lockfile sync, and neither is a
// check a PR waits on, so nothing said so.
//
// It reads .github/workflows/*.yml and the composite actions in .github/actions/. A repo with no root
// package.json (a non-Node stack, or the templates repo's `base` branch) has nothing to check: it says so and
// passes. A repo with a pnpm-lock.yaml whose package.json doesn't pin pnpm is held to the reverse: every step
// needs its `version:`, or the action finds none and fails. A pinned repo where it finds no workflow at all
// fails, because it checked nothing.
//
// Line-based on purpose (no YAML dependency at the root); the tests pin the shapes it reads. Nothing here is
// project-specific, so it has no config.json section.
//
// Run:   node scripts/ci-guards/check_pnpm_version.mjs
// CI:    .github/workflows/repo-guards.yml, job `guard-tests`.
// Tests: node --test scripts/ci-guards/check_pnpm_version.test.mjs
import { existsSync, globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** The column a line's content starts at, a leading `- ` counted as indent (`- with:` and `  with:` agree). */
const column = (/** @type {string} */ l) => (l.match(/^\s*(?:- +)?/)?.[0] ?? '').length;
const isBlank = (/** @type {string} */ l) => /^\s*(#|$)/.test(l);

/**
 * Each `pnpm/action-setup` step: the 1-based line of its `uses:`, and the lines where its inputs name a `version`.
 * @param {string} text a workflow or composite action
 * @returns {{ line: number, versions: number[] }[]}
 */
export function pnpmSteps(text) {
	const lines = text.split(/\r?\n/);
	/** @type {{ line: number, versions: number[] }[]} */
	const out = [];
	lines.forEach((l, i) => {
		if (!/^\s*(- +)?uses:\s*['"]?pnpm\/action-setup@/.test(l)) return;
		/** @type {number[]} */
		const versions = [];
		out.push({ line: i + 1, versions });
		const key = column(l);
		const isStart = (/** @type {number} */ n) => /^\s*- /.test(lines[n]) && column(lines[n]) === key;
		let start = i;
		while (start > 0 && !isStart(start)) start--;
		let inputs = false;
		let inputColumn = 0;
		for (let j = start; j < lines.length; j++) {
			if (isBlank(lines[j])) continue;
			const col = column(lines[j]);
			if (j > start && (col < key || isStart(j))) break;
			if (col === key) {
				inputs = /^\s*(- +)?with:/.test(lines[j]);
				inputColumn = 0;
				if (inputs && /[{,]\s*['"]?version['"]?\s*:/.test(lines[j])) versions.push(j + 1);
			} else if (inputs) {
				inputColumn ||= col;
				if (col === inputColumn && /^\s*['"]?version['"]?\s*:/.test(lines[j])) versions.push(j + 1);
			}
		}
	});
	return out;
}

/** The 1-based lines where a `pnpm/action-setup` step names a `version`. @param {string} text @returns {number[]} */
export const pnpmVersionSteps = (text) => pnpmSteps(text).flatMap((s) => s.versions);

/**
 * Every finding in the repo's workflows and composite actions, whatever package.json says.
 * @param {string} root
 * @returns {{ files: number, findings: { file: string, line: number }[], unversioned: { file: string, line: number }[] }}
 */
export function checkWorkflows(root) {
	const files = globSync(['.github/workflows/*.{yml,yaml}', '.github/actions/**/action.{yml,yaml}'], { cwd: root }).sort();
	const steps = files.flatMap((file) => pnpmSteps(readFileSync(join(root, file), 'utf8')).map((s) => ({ file, ...s })));
	return {
		files: files.length,
		findings: steps.flatMap(({ file, versions }) => versions.map((line) => ({ file, line }))),
		unversioned: steps.filter((s) => s.versions.length === 0).map(({ file, line }) => ({ file, line })),
	};
}

/** @param {string} [root] */
export function main(root = ROOT) {
	const manifest = join(root, 'package.json');
	if (!existsSync(manifest)) {
		console.log('pnpm version: no root package.json, nothing to check.');
		return 0;
	}
	const { packageManager } = JSON.parse(readFileSync(manifest, 'utf8'));
	if (typeof packageManager !== 'string' || !packageManager.startsWith('pnpm@')) {
		// No pin: each step needs its own `version:`, or the action finds none and fails.
		const { unversioned } = existsSync(join(root, 'pnpm-lock.yaml')) ? checkWorkflows(root) : { unversioned: [] };
		for (const f of unversioned) {
			console.error(
				`::error file=${f.file},line=${f.line}::pnpm/action-setup has no pnpm version to install: pin one in the root package.json (corepack use pnpm@<version>)`
			);
		}
		if (unversioned.length) return 1;
		console.log('pnpm version: package.json pins no pnpm in packageManager, and no step relies on it.');
		return 0;
	}
	const { files, findings } = checkWorkflows(root);
	if (files === 0) {
		console.error('::error::no workflows found under .github/workflows; this guard checked nothing');
		return 1;
	}
	for (const f of findings) {
		console.error(
			`::error file=${f.file},line=${f.line}::pnpm/action-setup names a version while package.json pins ${packageManager}; drop \`version:\` (the action reads packageManager, and two versions fail the step)`
		);
	}
	if (findings.length) return 1;
	console.log(`pnpm version OK (${files} workflow files, ${packageManager}).`);
	return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(main());
