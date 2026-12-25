#!/usr/bin/env node
// The Claude agents and commands stay true to the repo they live in.
//
// `.claude/` starts as the templates repo's scaffolding, and its agents
// describe a generic app (a payment processor, a CMS, an email service, SQL
// migrations) until a project adapts them. Nothing fails when an agent names a
// path or a rule the repo doesn't have, yet /check runs those agents on every
// change. This guard is that failure (from one estate project, then
// pitman). It asserts that:
//
//   1. every agent (.claude/agents/**/*.md), command (.claude/commands/**/*.md)
//      and skill (.claude/skills/*/SKILL.md) opens with a frontmatter block
//      that has a `description:`, and every agent a `name:` equal to its file
//      name, unique across the tree (Claude Code finds agents by that name,
//      not by path);
//   2. no template placeholder survives (`<CMS>`, `the migrations directory`,
//      `your migration runner`, …): each one means an agent was never adapted;
//   3. every repo path an agent, a command, a skill, `.claude/README.md` or
//      `CLAUDE.md` cites in backticks exists (a path with a placeholder or a
//      glob in it is a pattern, not a citation, and is skipped).
//
// Rule 1 always fails the run. Rules 2 and 3 are ADVISORY until the project
// turns `claudeTooling.strict` on in scripts/ci-guards/config.json: the
// templates repo's `base` branch and a freshly started project are full of the
// intended placeholders and of paths that only exist once a stack is chosen,
// so failing on them there would only teach people to ignore the job. Adapt
// .claude/ (.claude/README.md § Adapting these for a new project), then set
// `"strict": true`; from then on a placeholder or a dead path fails CI.
//
// Per project (scripts/ci-guards/config.json, all optional; see
// config.example.json): `claudeTooling.strict`, extra `placeholders`, extra
// `pathRoots` (top-level names that make a backticked token a repo path) and
// extra `ignore` patterns (paths an agent may cite that are rightly absent:
// outputs, git-ignored inputs).
//
// Run:   node scripts/ci-guards/check_claude_tooling.mjs   (a stack with a root
//        package.json wires it as `check:claude`)
// CI:    .github/workflows/repo-guards.yml, job `claude-tooling` (ci.yml calls
//        it, ungated, so docs-only PRs run it too).
// Tests: node --test scripts/ci-guards/check_claude_tooling.test.mjs

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig, regexes } from './config.mjs';

/**
 * `advisory` findings (placeholders, dead paths) fail the run only in strict mode; `error` findings always do.
 * @typedef {{ file: string, line?: number, rule: string, severity: 'error' | 'advisory' }} Finding
 */
/**
 * @typedef {object} Options
 * @property {RegExp[]} placeholders
 * @property {RegExp} pathRoots a token must match this to count as a repo path
 * @property {RegExp[]} ignore a cited path matching any of these may rightly be absent
 */

/** Base's own placeholders: text that only makes sense before a project adapts the file. */
export const PLACEHOLDERS = [
	/<payment-processor>/i,
	/<CMS>/,
	/<cms-client>/i,
	/<email-service>/i,
	/<EMAIL_SERVICE>/,
	/<aws-region>/i,
	/<hosted-worker-platform>/i,
	/<backend-framework>/i,
	/the migrations directory/i,
	/your migration runner/i,
	/the backend types file/i,
	/the frontend API types file/i,
	/the smoke test directory/i,
	/the account-deletion backend route/i,
	/the data-export worker/i,
	/app\.current_org_id/,
	/\btenantQuery\b/,
	/`studio\//,
];

/**
 * Top-level directories that make a backticked `dir/...` token a repo path, whether or not the repo has them. `src/`,
 * `lib/` and `tests/` are left out on purpose: docs cite them package-relative (`src/lib` inside a workspace) far more
 * often than as repo roots, and base's CLAUDE.md names `bin/` as a generic home for scripts; a repo with a root `src/` or `bin/` adds it through `claudeTooling.pathRoots`.
 */
export const PATH_DIRS = ['apps', 'backend', 'docs', 'frontend', 'infra', 'packages', 'scripts', 'supabase', '.github', '.claude', '.githooks'];
/** Root files that count as a repo path on their own. */
export const ROOT_FILES = [
	'CLAUDE.md', 'README.md', 'SECURITY.md', 'CONTRIBUTING.md', 'SUPPORT.md', 'LICENSE', 'package.json', 'pnpm-workspace.yaml',
	'docker-compose.yml', 'docker-compose.yaml', '.tool-versions', '.gitignore', '.gitattributes', '.editorconfig', '.pre-commit-config.yaml',
];
/** A token with any of these is a pattern or an example, not a citation. */
const PATTERN = /[<>*{}$…]|NNN|\s|\.\.\./;
/**
 * Paths an agent may cite that are rightly absent: outputs and build trees, git-ignored local files (`.env`,
 * `terraform.tfvars`, `backend.config`) an audit names to check they never reach git, throwaway `zz-` specs an
 * agent creates and deletes, and the project-owned halves of base files that a project creates only when it
 * needs them.
 */
export const NOT_TRACKED = [
	/^reviews\//,
	/(?:^|\/)(?:build|dist|coverage|node_modules|\.svelte-kit|\.local|\.terraform)(?:\/|$)/,
	/(?:^|\/)e2e\/zz-/,
	/(?:^|\/)\.env(?:\.[\w-]+)?\.local$|(?:^|\/)\.env$/,
	/(?:^|\/)(?:terraform\.tfvars|backend\.config)$/,
	/^\.claude\/worktrees(?:\/|$)/,
	/^\.claude\/hooks\/security-patterns\.local\.sh$/,
	/^\.github\/codeql\/codeql-config\.yml$/,
	/^scripts\/ci-guards\/config\.json$/,
];

const escape = (/** @type {string} */ s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The options for one repo: base's defaults plus the project's `claudeTooling` config.
 * @param {Record<string, any>} [cfg] the `claudeTooling` section of config.json
 * @returns {Options}
 */
export function options(cfg = {}) {
	const dirs = [...PATH_DIRS, ...(cfg.pathRoots ?? [])].map(escape);
	return {
		placeholders: [...PLACEHOLDERS, ...regexes(cfg.placeholders, 'claudeTooling.placeholders')],
		pathRoots: new RegExp(`^(?:${dirs.join('|')})/|^(?:${ROOT_FILES.map(escape).join('|')})$`),
		ignore: [...NOT_TRACKED, ...regexes(cfg.ignore, 'claudeTooling.ignore')],
	};
}

/**
 * @param {string} text
 * @returns {{ fields: Map<string, string>, body: string, bodyLine: number } | null}
 */
export function parseFrontmatter(text) {
	const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
	if (!m) return null;
	const fields = new Map();
	for (const line of m[1].split(/\r?\n/)) {
		const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
		if (kv) fields.set(kv[1], kv[2].trim());
	}
	return { fields, body: text.slice(m[0].length), bodyLine: m[0].split('\n').length };
}

/**
 * Backticked tokens that look like repo paths, with their line numbers.
 * `file:12`, `file § Heading` and a trailing `/` are trimmed to the path.
 * @param {string} text
 * @param {Options} [opts]
 */
export function citedPaths(text, opts = options()) {
	/** @type {{ path: string, line: number }[]} */
	const out = [];
	text.split('\n').forEach((lineText, i) => {
		for (const [, raw] of lineText.matchAll(/`([^`\n]+)`/g)) {
			let token = raw.trim().replace(/\s+§.*$/, '').replace(/:\d+(?:-\d+)?$/, '');
			if (PATTERN.test(token) || !opts.pathRoots.test(token)) continue;
			token = token.replace(/\/$/, '');
			if (opts.ignore.some((re) => re.test(token))) continue;
			out.push({ path: token, line: i + 1 });
		}
	});
	return out;
}

/**
 * @param {string} file repo-relative
 * @param {string} text
 * @param {'agent' | 'command' | 'doc'} kind
 * @param {(path: string) => boolean} exists
 * @param {Options} [opts]
 * @returns {Finding[]}
 */
export function checkFile(file, text, kind, exists, opts = options()) {
	/** @type {Finding[]} */
	const out = [];
	const error = (/** @type {string} */ rule) => out.push({ file, line: 1, rule, severity: 'error' });
	if (kind !== 'doc') {
		const fm = parseFrontmatter(text);
		if (!fm) {
			error('no frontmatter block (--- … ---) at the top');
		} else {
			if (!fm.fields.get('description')) error('frontmatter has no description');
			if (kind === 'agent') {
				const want = basename(file, '.md');
				const name = fm.fields.get('name');
				if (!name) error('agent frontmatter has no name');
				else if (name !== want) error(`agent name "${name}" does not match its file name "${want}"`);
			}
		}
	}
	text.split('\n').forEach((lineText, i) => {
		for (const re of opts.placeholders) {
			if (re.test(lineText)) out.push({ file, line: i + 1, rule: `template placeholder ${re} was never replaced with this repo's real name`, severity: 'advisory' });
		}
	});
	for (const { path, line } of citedPaths(text, opts)) {
		if (!exists(path)) out.push({ file, line, rule: `cites \`${path}\`, which does not exist`, severity: 'advisory' });
	}
	return out;
}

/** @param {string} dir absolute */
function markdownUnder(dir) {
	/** @type {string[]} */
	const out = [];
	if (!existsSync(dir)) return out;
	for (const entry of readdirSync(dir).sort()) {
		const full = join(dir, entry);
		if (statSync(full).isDirectory()) out.push(...markdownUnder(full));
		else if (entry.endsWith('.md')) out.push(full);
	}
	return out;
}

/**
 * @param {string} root absolute repo root
 * @param {Options} [opts]
 * @returns {Finding[]}
 */
export function checkRepo(root, opts = options()) {
	const exists = (/** @type {string} */ p) => existsSync(join(root, p));
	/** @type {Finding[]} */
	const out = [];
	/** @type {Map<string, string>} */
	const names = new Map();
	for (const full of markdownUnder(join(root, '.claude/agents'))) {
		const file = relative(root, full);
		const kind = basename(file) === 'README.md' ? 'doc' : 'agent';
		const text = readFileSync(full, 'utf8');
		out.push(...checkFile(file, text, kind, exists, opts));
		if (kind === 'agent') {
			const name = parseFrontmatter(text)?.fields.get('name');
			if (name && names.has(name)) out.push({ file, line: 1, rule: `agent name "${name}" is also used by ${names.get(name)}`, severity: 'error' });
			if (name) names.set(name, file);
		}
	}
	for (const full of markdownUnder(join(root, '.claude/commands'))) {
		const file = relative(root, full);
		out.push(...checkFile(file, readFileSync(full, 'utf8'), basename(file) === 'README.md' ? 'doc' : 'command', exists, opts));
	}
	for (const full of markdownUnder(join(root, '.claude/skills'))) {
		const file = relative(root, full);
		out.push(...checkFile(file, readFileSync(full, 'utf8'), basename(file) === 'SKILL.md' ? 'command' : 'doc', exists, opts));
	}
	for (const file of ['.claude/README.md', '.claude/personas/README.md', 'CLAUDE.md']) {
		if (exists(file)) out.push(...checkFile(file, readFileSync(join(root, file), 'utf8'), 'doc', exists, opts));
	}
	return out;
}

/**
 * Whether the run fails: any error, or any advisory finding in strict mode.
 * @param {Finding[]} findings @param {boolean} strict
 */
export const fails = (findings, strict) => findings.some((f) => f.severity === 'error' || strict);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const root = fileURLToPath(new URL('../..', import.meta.url));
	const cfg = loadConfig(root).claudeTooling ?? {};
	const strict = cfg.strict === true;
	const findings = checkRepo(root, options(cfg));
	for (const f of findings) {
		// Advisory findings stay plain lines, not workflow annotations: an unadapted repo has hundreds, and
		// annotations would bury every other job's on each PR.
		if (f.severity === 'error' || strict) console.error(`::error file=${f.file}${f.line ? `,line=${f.line}` : ''}::${f.rule}`);
		else console.log(`advisory: ${f.file}${f.line ? `:${f.line}` : ''}: ${f.rule}`);
	}
	const advisory = findings.filter((f) => f.severity === 'advisory').length;
	if (fails(findings, strict)) {
		console.error(`\n${findings.length} problem(s) in the Claude tooling. Fix the agent or command, not this guard (.claude/README.md § Adapting these for a new project).`);
		process.exit(1);
	}
	if (advisory) {
		console.log(
			`\nClaude tooling: ${advisory} advisory finding(s) (template placeholders, paths this repo doesn't have). ` +
				'Not failing: claudeTooling.strict is off in scripts/ci-guards/config.json. Adapt .claude/ to this repo, then turn it on.'
		);
	} else console.log('Claude tooling OK.');
}
