#!/usr/bin/env node
// Committed env files stay local-only (estate standard: three estate projects'
// env-isolation checks and pitman's env-isolation.mjs).
//
// CLAUDE.md "Local-dev env is committed; real secrets never are" lets a project commit `.env.development`
// so a fresh clone runs with no setup. That is only safe while those files stay boring. gitleaks scans for
// known credential SHAPES; this guard is the semantic complement. Base's rules, which hold for any stack:
//
//   1. the only tracked env files are `*.env.development` and `*.env.example`; no `*.tfvars` (the
//      `.example` is fine) and no sops payload or `.sops.yaml` is tracked (production secrets live in the
//      private secrets repo, <secrets-repo>; `*.sops.yaml.example` key lists are fine);
//   2. every host a committed dev default names is local, and every email address is on a reserved domain
//      (`example.test`, `localhost`, …), so no real mailbox (personal data) and no real server is in git;
//   3. the dev placeholders stay placeholders: a key named like a secret (`*_KEY`, `*_SECRET`, `*_TOKEN`,
//      `*_PASSWORD`) is empty or starts `dev-only-`; no AWS credential or profile is set (production uses
//      a role, CI uses OIDC); every `*_LOCAL_FILE` / `*_LOCAL_DIR` is a path inside the workspace.
//
// The project's own rules (a data source that must stay `local`, a mail transport that must not be SES, a
// frontend file that may hold only `PUBLIC_*` keys, …) go in scripts/ci-guards/env-isolation.local.mjs, a
// project-owned module base never ships (start from env-isolation.local.mjs.example). Per project, in
// scripts/ci-guards/config.json `envIsolation` (see config.example.json): `requiredFiles`, the env files
// that must be tracked (so a path change can't leave the rules checking nothing), and `localHosts`, extra
// host names that are local in dev (docker-compose service names such as `db` or `mailpit`).
//
// It never prints a matched VALUE, only the file, the line and the rule: a CI log is as public as the repo.
//
// Run:   node scripts/ci-guards/env-isolation.mjs   (a stack with a root package.json wires it as `check:env`)
// CI:    .github/workflows/repo-guards.yml, job `env-isolation`.
// Tests: node --test scripts/ci-guards/env-isolation.test.mjs
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadConfig } from './config.mjs';

export const ALLOWED_ENV_FILE = /(^|\/)\.env\.(development|example)$/;
const ENV_FILE = /(^|\/)\.env($|\.)/;
const SOPS_FILE = /(^|\/)\.sops\.ya?ml$|\.sops$|\.sops\.(ya?ml|json|env|ini)$/;
const TFVARS_FILE = /\.tfvars(\.json)?$/;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1', 'host.docker.internal']);
/** RFC 2606 / 6761 reserved names: nothing on them is a real mailbox. */
const RESERVED_MAIL_DOMAIN = /(^|\.)(localhost|test|example|invalid)$|^example\.(com|org|net)$/i;
const SECRET_NAMED = /(^|_)(KEY|SECRET|TOKEN|PASSWORD|PASSWD|CREDENTIALS?)$/;
const AWS_CREDENTIAL = new Set(['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_SESSION_TOKEN', 'AWS_PROFILE']);

/** @typedef {{ file: string, line?: number, rule: string }} Finding */

/**
 * @param {string} host
 * @param {readonly string[]} [extra] the project's `envIsolation.localHosts`
 */
export const isLocalHost = (host, extra = []) =>
	LOCAL_HOSTS.has(host.toLowerCase()) || /\.localhost$/i.test(host) || extra.some((h) => h.toLowerCase() === host.toLowerCase());

/**
 * @param {readonly string[]} tracked every path `git ls-files` reports
 * @returns {Finding[]}
 */
export function checkTrackedFiles(tracked) {
	/** @type {Finding[]} */
	const out = [];
	for (const f of tracked) {
		const base = f.split('/').pop() ?? f;
		if (ENV_FILE.test(base) && !ALLOWED_ENV_FILE.test(f)) {
			out.push({ file: f, rule: 'env file outside the allowlist is tracked (only *.env.development and *.env.example may be committed)' });
		}
		if (SOPS_FILE.test(f)) {
			out.push({ file: f, rule: 'sops file tracked (encrypted secrets live in the private secrets repo)' });
		}
		if (TFVARS_FILE.test(f)) {
			out.push({ file: f, rule: 'Terraform variables file tracked (only terraform.tfvars.example may be committed)' });
		}
	}
	return out;
}

/**
 * Parse KEY=value lines, skipping comments and blanks.
 * @param {string} text
 * @returns {{ line: number, key: string, value: string }[]}
 */
export function parseEnv(text) {
	const out = [];
	text.split('\n').forEach((raw, i) => {
		const line = raw.trim();
		if (!line || line.startsWith('#')) return;
		const eq = line.indexOf('=');
		if (eq <= 0) return;
		let value = line.slice(eq + 1).trim();
		if (/^(["']).*\1$/.test(value)) value = value.slice(1, -1);
		out.push({ line: i + 1, key: line.slice(0, eq).trim().replace(/^export\s+/, ''), value });
	});
	return out;
}

/**
 * Hosts named by one value: every `scheme://[user[:pw]@]host` in it.
 * @param {string} value
 */
export function hostsIn(value) {
	const hosts = [];
	for (const m of value.matchAll(/[a-z][a-z0-9+.-]*:\/\/(?:[^@\s/]*@)?(\[[^\]]+\]|[^:/?#\s,;"']+)/gi)) {
		hosts.push(m[1].replace(/^\[|\]$/g, ''));
	}
	return hosts;
}

/**
 * Domains of the email addresses in one value (not the userinfo of a URL, which hostsIn covers).
 * @param {string} value
 */
export function mailDomainsIn(value) {
	const bare = value.replace(/[a-z][a-z0-9+.-]*:\/\/[^\s,;]*/gi, '');
	return [...bare.matchAll(/[\w.+-]+@([a-z0-9-]+(?:\.[a-z0-9-]+)*)/gi)].map((m) => m[1]);
}

/** A path relative to its workspace that stays inside it. */
const isInsidePath = (/** @type {string} */ p) => p !== '' && !/^([/~\\]|[a-z]:)/i.test(p) && !p.split(/[/\\]/).includes('..');

/**
 * One parsed entry, handed to the project's own rules.
 * @typedef {{ file: string, line: number, key: string, value: string, isDev: boolean }} Entry
 * @typedef {(entry: Entry) => string[]} ProjectRules returns the rules the entry breaks, never its value
 */

/**
 * @param {string} file repo-relative
 * @param {string} text
 * @param {{ localHosts?: readonly string[], projectRules?: ProjectRules }} [opts]
 * @returns {Finding[]}
 */
export function checkEnvFile(file, text, opts = {}) {
	const localHosts = opts.localHosts ?? [];
	/** @type {Finding[]} */
	const out = [];
	const isDev = /\.env\.development$/.test(file);
	/** @param {number} line @param {string} rule */
	const add = (line, rule) => out.push({ file, line, rule });
	for (const { line, key, value } of parseEnv(text)) {
		if (opts.projectRules) for (const rule of opts.projectRules({ file, line, key, value, isDev })) add(line, rule);
		if (!isDev) continue;

		for (const host of hostsIn(value)) {
			if (!isLocalHost(host, localHosts)) add(line, `${key} names a non-local host; committed dev defaults must point at the local stack`);
		}
		if (/_HOST$/.test(key) && value && !isLocalHost(value, localHosts)) {
			add(line, `${key} is not a local host; committed dev defaults must point at the local stack`);
		}
		for (const domain of mailDomainsIn(value)) {
			if (!RESERVED_MAIL_DOMAIN.test(domain)) add(line, `${key} names an email address on a real domain; use a reserved one (example.test, localhost)`);
		}
		if (AWS_CREDENTIAL.has(key)) {
			add(line, `${key} must not be committed; deployed code uses its role, CI uses OIDC, and local emulators need no real credentials`);
		} else if (SECRET_NAMED.test(key) && value !== '' && !value.startsWith('dev-only-')) {
			add(line, `${key} is neither empty nor a dev-only- placeholder; a real key here is public. Production keys live in the secrets repo or are generated by Terraform`);
		}
		if (/_LOCAL_(FILE|DIR)$/.test(key) && !isInsidePath(value)) {
			add(line, `${key} must be a relative path inside the workspace, not a machine path`);
		}
	}
	return out;
}

export const LOCAL_RULES = 'scripts/ci-guards/env-isolation.local.mjs';

/** @param {string} [root] @returns {Promise<number>} */
export async function main(root = fileURLToPath(new URL('../..', import.meta.url))) {
	const cfg = loadConfig(root).envIsolation ?? {};
	/** @type {ProjectRules | undefined} */
	let projectRules;
	if (existsSync(join(root, LOCAL_RULES))) {
		// The mtime in the URL defeats the module cache, so a long-lived caller (the tests) sees an edited file.
		const mod = await import(`${pathToFileURL(join(root, LOCAL_RULES)).href}?v=${statSync(join(root, LOCAL_RULES)).mtimeMs}`);
		if (typeof mod.checkEntry !== 'function') throw new Error(`${LOCAL_RULES} must export checkEntry(entry) => string[]`);
		projectRules = mod.checkEntry;
	}
	const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
	const findings = checkTrackedFiles(tracked);
	const envFiles = tracked.filter((f) => ALLOWED_ENV_FILE.test(f));
	for (const want of cfg.requiredFiles ?? []) {
		if (!envFiles.includes(want)) findings.push({ file: want, rule: 'listed in envIsolation.requiredFiles but not tracked; the file list stopped matching, so the rules checked nothing' });
	}
	for (const f of envFiles) {
		console.log(`Scanning ${f}`);
		findings.push(...checkEnvFile(f, readFileSync(join(root, f), 'utf8'), { localHosts: cfg.localHosts, projectRules }));
	}
	for (const f of findings) {
		const loc = f.line ? `file=${f.file},line=${f.line}` : `file=${f.file}`;
		console.error(`::error ${loc}::${f.rule}`);
	}
	if (findings.length) {
		console.error(`${findings.length} env-isolation finding(s). Values are deliberately not printed.`);
		return 1;
	}
	console.log(envFiles.length ? `Env isolation OK (${envFiles.length} committed env files${projectRules ? ', with the project rules' : ''}).` : 'Env isolation OK (no committed env files).');
	return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main();
