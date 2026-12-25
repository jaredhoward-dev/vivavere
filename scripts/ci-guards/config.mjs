// The one place a project adapts the guards in this folder: scripts/ci-guards/config.json.
//
// The guards ship from the templates repo's `base` branch, so a template sync
// replaces them. config.json is the project's half: base never ships it (only
// config.example.json), so a sync can't overwrite it. Every key is optional and
// every guard runs with no config.json at all, with the defaults described in
// config.example.json.
//
// Strings that describe a pattern (`placeholders`, `ignore`, …) are regular
// expressions, compiled with the `u` flag (add `(?i)`-style case-insensitivity
// with the `ignoreCase` list where a guard offers one).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const CONFIG_PATH = 'scripts/ci-guards/config.json';

/**
 * The project's guard config, `{}` when it has none.
 * @param {string} root absolute repo root
 * @returns {Record<string, any>}
 */
export function loadConfig(root) {
	const file = join(root, CONFIG_PATH);
	if (!existsSync(file)) return {};
	try {
		return JSON.parse(readFileSync(file, 'utf8'));
	} catch (e) {
		throw new Error(`${CONFIG_PATH} is not valid JSON: ${/** @type {Error} */ (e).message}`);
	}
}

/**
 * Compile a list of regex source strings.
 * @param {unknown} list
 * @param {string} where for the error message
 * @returns {RegExp[]}
 */
export function regexes(list, where) {
	if (list === undefined) return [];
	if (!Array.isArray(list) || list.some((s) => typeof s !== 'string')) throw new Error(`${CONFIG_PATH}: ${where} must be a list of regex strings`);
	return list.map((s) => new RegExp(s, 'u'));
}
