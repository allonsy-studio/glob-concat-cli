/*!
Copyright 2023. All rights reserved.
This file is licensed to you under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License. You may obtain a copy
of the License at http://www.apache.org/licenses/LICENSE-2.0

Unless required by applicable law or agreed to in writing, software distributed under
the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
OF ANY KIND, either express or implied. See the License for the specific language
governing permissions and limitations under the License.
*/

import { existsSync, promises as fsp } from "node:fs";
import { basename, join } from "node:path";

const OLD_NAME = "glob-concat-cli";
const NEW_NAME = "@allons-y/glob-concat";
const NEW_RANGE = "^3.0.0";
const GUIDE = "https://github.com/allonsy-studio/glob-concat-cli/blob/main/MIGRATION.md";

const DEPENDENCY_FIELDS = [
	"dependencies",
	"devDependencies",
	"optionalDependencies",
	"peerDependencies",
];
const SOURCE_FILES = "**/*.{js,mjs,cjs,jsx,ts,mts,cts,tsx}";
const SKIPPED_DIRECTORIES = new Set(["node_modules", ".git", "dist", "build", "coverage"]);

const IMPORT_SPECIFIER =
	/(\b(?:from|import|require|module|mock|unmock|doMock|requireActual|importActual|resolve)\s*\(?\s*)(["'`])glob-concat-cli(?=\2|\/)/g;
// The old package's version pin is dropped: the new package starts at 3.0.0
const SCRIPT_RUNNER = /(\b(?:npx|dlx|exec)(?:\s+-\S+)*\s+)glob-concat-cli(?:@[^\s"']*)?(?![\w-])/g;

export const MIGRATE_MESSAGES = {
	moved: `${OLD_NAME} has moved to ${NEW_NAME} & gets no further updates. Run "npx ${OLD_NAME}@3 migrate" to switch: ${GUIDE}`,
	no_package_json: (cwd) => `No package.json found in ${cwd}.`,
	nothing_to_do: `Nothing to migrate: no reference to ${OLD_NAME} found.`,
	changed: (file, dryRun) => `${dryRun ? "Would update" : "Updated"} ${file}`,
	next_step: "Run your package manager's install command to update the lockfile.",
};

let warned = false;

/** Emits the move notice once per process. */
export function warnMoved() {
	if (warned) return;
	warned = true;
	process.emitWarning(MIGRATE_MESSAGES.moved, {
		type: "DeprecationWarning",
		code: "GLOB_CONCAT_CLI_MOVED",
	});
}

/**
 * Swaps the old package for the new one in package.json & rewrites import specifiers
 * in source files; directories with their own package.json are skipped
 * @param {{ cwd?: string; dryRun?: boolean; }} [options]
 * @returns {Promise<{ files: string[]; dryRun: boolean; }>} the files changed, relative to cwd
 */
export async function migrate({ cwd = process.cwd(), dryRun = false } = {}) {
	const manifestPath = join(cwd, "package.json");
	const manifest = await fsp.readFile(manifestPath, "utf-8").catch(() => {
		throw new Error(MIGRATE_MESSAGES.no_package_json(cwd));
	});

	const updates = new Map();

	const updatedManifest = migrateManifest(manifest);
	if (updatedManifest !== manifest) updates.set("package.json", updatedManifest);

	for await (const file of fsp.glob(SOURCE_FILES, {
		cwd,
		// A nested package keeps its own manifest; rewriting its imports from here would split it
		exclude: (entry) =>
			SKIPPED_DIRECTORIES.has(basename(entry)) || existsSync(join(cwd, entry, "package.json")),
	})) {
		const source = await fsp.readFile(join(cwd, file), "utf-8");
		const updated = source.replace(IMPORT_SPECIFIER, `$1$2${NEW_NAME}`);
		if (updated !== source) updates.set(file, updated);
	}

	if (!dryRun) {
		await Promise.all(
			[...updates].map(([file, content]) => fsp.writeFile(join(cwd, file), content, "utf-8")),
		);
	}

	return { files: [...updates.keys()].sort(), dryRun };
}

/**
 * Renames the dependency in place, keeping its field & position, and points script
 * runners at the new name; only the edited object & strings change, so the rest of
 * the file keeps its formatting
 * @param {string} text - package.json contents
 * @returns {string}
 */
function migrateManifest(text) {
	const manifest = JSON.parse(text);
	let updated = text;

	for (const field of DEPENDENCY_FIELDS) {
		const deps = manifest[field];
		if (!deps || !(OLD_NAME in deps)) continue;

		const names = Object.keys(deps);
		const wasSorted = names.every((name, i) => i === 0 || names[i - 1] <= name);
		let entries = Object.entries(deps)
			.filter(([name]) => name !== NEW_NAME)
			.map(([name, range]) => (name === OLD_NAME ? [NEW_NAME, deps[NEW_NAME] ?? NEW_RANGE] : [name, range]));
		if (wasSorted) entries = entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
		manifest[field] = Object.fromEntries(entries);
		updated = replaceObject(updated, field, entries);
	}

	for (const [name, script] of Object.entries(manifest.scripts ?? {})) {
		const next = script.replace(SCRIPT_RUNNER, `$1${NEW_NAME}`);
		if (next === script) continue;
		manifest.scripts[name] = next;
		const member = new RegExp(`(${escape(JSON.stringify(name))}\\s*:\\s*)${escape(JSON.stringify(script))}`);
		updated = updated.replace(member, (_, key) => `${key}${JSON.stringify(next)}`);
	}

	if (updated === text) return text;
	if (sameJson(updated, manifest)) return updated;

	// The in-place edit missed (an unusual layout or escape), so rewrite the whole file
	const indent = /^([ \t]+)"/m.exec(text)?.[1] ?? "  ";
	const eol = text.includes("\r\n") ? "\r\n" : "\n";
	const json = JSON.stringify(manifest, null, indent).replace(/\n/g, eol);
	return `${json}${text.endsWith("\n") ? eol : ""}`;
}

/**
 * Rewrites the first `"field": { ... }` object, keeping its layout & line endings
 * @param {string} text
 * @param {string} field
 * @param {[string, string][]} entries
 * @returns {string}
 */
function replaceObject(text, field, entries) {
	const object = new RegExp(`(${escape(JSON.stringify(field))}\\s*:\\s*\\{)([^{}]*)(\\})`);
	return text.replace(object, (_, open, body, close) => {
		const separator = /"(\s*:\s*)"/.exec(body)?.[1] ?? ": ";
		const members = entries.map(([name, range]) => `${JSON.stringify(name)}${separator}${JSON.stringify(range)}`);
		if (!body.includes("\n")) {
			const [lead] = /^\s*/.exec(body);
			const [trail] = /\s*$/.exec(body);
			return `${open}${lead}${members.join(", ")}${trail}${close}`;
		}
		const eol = body.includes("\r\n") ? "\r\n" : "\n";
		const indent = /\n([ \t]*)"/.exec(body)?.[1] ?? "  ";
		const closing = /\n([ \t]*)$/.exec(body)?.[1] ?? "";
		return `${open}${eol}${members.map((m) => `${indent}${m}`).join(`,${eol}`)}${eol}${closing}${close}`;
	});
}

/** @returns {boolean} whether text parses to the same JSON as value */
function sameJson(text, value) {
	try {
		return JSON.stringify(JSON.parse(text)) === JSON.stringify(value);
	}
	catch {
		return false;
	}
}

/** @returns {string} value with regular expression syntax escaped */
function escape(value) {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
