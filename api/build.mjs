#!/usr/bin/env node
// Builds the inquiry function's deployment package (`pnpm build:api`).
//
//   api/src/handler.ts  →  api/dist/index.mjs    one ESM file, dependencies bundled
//                       →  api/dist/inquiry.zip  that file alone, at the zip's root
//
// Lambda settings that go with it (infra/): handler `index.handler`, runtime
// nodejs24.x, arm64.
//
// The zip is reproducible: esbuild's output is a function of the source and
// the pinned dependencies, and zip.mjs writes fixed timestamps and stores the
// file uncompressed. The same commit gives the same SHA-256 anywhere, so
// Terraform sees a change only when the code changed. The hash is printed.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createZip } from './zip.mjs';

const here = (/** @type {string} */ path) => fileURLToPath(new URL(path, import.meta.url));

const outDir = here('./dist/');
const bundlePath = here('./dist/index.mjs');
const zipPath = here('./dist/inquiry.zip');

// Start clean: a file left by an older build must not look like part of this one.
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

await build({
	// Relative to this file's directory, so the bundle holds no machine's paths.
	absWorkingDir: here('./'),
	entryPoints: ['src/handler.ts'],
	outfile: 'dist/index.mjs',
	bundle: true,
	platform: 'node',
	target: 'node24',
	format: 'esm',
	// The AWS SDK is bundled at its pinned version, not taken from the runtime,
	// so what was tested is what runs. Minified: the SDK is most of the file and
	// nothing reads a stack trace from it (the logs carry error names only).
	minify: true,
	sourcemap: false,
	legalComments: 'none',
	// A bundled CommonJS dependency may call require() for a Node built-in,
	// which an ES module does not have unless it is made.
	banner: {
		js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);"
	},
	logLevel: 'warning'
});

const bundle = readFileSync(bundlePath);
const zip = createZip([{ name: 'index.mjs', data: bundle }]);
writeFileSync(zipPath, zip);

const kib = (/** @type {number} */ bytes) => `${(bytes / 1024).toFixed(1)} KiB`;
console.log(`api/dist/index.mjs    ${kib(bundle.length)}`);
console.log(`api/dist/inquiry.zip  ${kib(zip.length)}  sha256 ${createHash('sha256').update(zip).digest('hex')}`);
