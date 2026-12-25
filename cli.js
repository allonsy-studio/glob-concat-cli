#!/usr/bin/env node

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

import { readFileSync } from "node:fs";
import { normalize } from "node:path";
import { parseArgs } from "node:util";

import globConcat, { migrate, MIGRATE_MESSAGES } from "./index.js";

const HELP = `glob-concat [options] <files..>

Concatenate files matching a glob pattern

Positionals:
  files, f  Files or globs to be matched and concatenated  [string]

Options:
      --version           Show version number  [boolean]
      --help              Show help  [boolean]
  -o, --output            Name of the output file  [string]
      --allowEmpty, --ae  If true, no files or matches will not throw an error  [boolean] [default: true]
      --sourcemap, --map  If true, a sourcemap will be generated  [boolean] [default: true]
      --absolute          Return matched files as absolute paths  [boolean]
      --cwd               Directory the source headers are relative to  [string]
      --ignore            Glob pattern(s) to exclude from the matches  [string]
      --unique            Skip files matched more than once  [boolean] [default: true]

Commands:
  glob-concat migrate [--dry-run] [--cwd <dir>]  Switch a project from glob-concat-cli to @allons-y/glob-concat

Examples:
  glob-concat *.css -o index.css  This will concatenate the found *.css files to index.css
`;

if (process.argv[2] === "migrate") {
	const { values } = parseArgs({
		args: process.argv.slice(3),
		options: { "dry-run": { type: "boolean" }, "cwd": { type: "string" } },
	});
	try {
		const { files, dryRun } = await migrate({ cwd: values.cwd, dryRun: values["dry-run"] });
		if (!files.length) {
			process.stdout.write(`${MIGRATE_MESSAGES.nothing_to_do}\n`);
		}
		else {
			for (const file of files) process.stdout.write(`${MIGRATE_MESSAGES.changed(file, dryRun)}\n`);
			if (!dryRun) process.stdout.write(`${MIGRATE_MESSAGES.next_step}\n`);
		}
		process.exit(0);
	}
	catch (error) {
		console.error(error.message);
		process.exit(1);
	}
}

const options = {
	files: { type: "string", short: "f", multiple: true },
	output: { type: "string", short: "o" },
	allowEmpty: { type: "boolean", default: true },
	sourcemap: { type: "boolean", default: true },
	absolute: { type: "boolean", default: false },
	cwd: { type: "string" },
	ignore: { type: "string", multiple: true },
	unique: { type: "boolean", default: true },
	help: { type: "boolean" },
	version: { type: "boolean" },
};

const aliases = { "ae": "allowEmpty", "allow-empty": "allowEmpty", "map": "sourcemap" };

// fast-glob options from earlier releases that take a value; registered so the
// value isn't mistaken for a file pattern
const retiredWithValue = new Set(["concurrency", "deep", "fs"]);

/**
 * yargs accepted "--flag false" & "--flag=false" for booleans, which parseArgs
 * rejects; rewrite them to "--flag" & "--no-flag", resolving aliases on the way
 */
function normalizeArgs(argv) {
	const out = [];
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "--") {
			out.push(...argv.slice(i));
			break;
		}
		const match = /^--(no-)?([^=]+)(?:=(.*))?$/.exec(arg);
		if (!match) {
			out.push(arg);
			continue;
		}
		const [, negated, raw, inline] = match;
		const name = aliases[raw] ?? raw;
		if (options[name]?.type !== "boolean") {
			out.push(`--${negated ?? ""}${name}${inline === undefined ? "" : `=${inline}`}`);
			continue;
		}
		let value = inline;
		if (value === undefined && /^(true|false)$/.test(argv[i + 1] ?? ""))
			value = argv[++i];
		const enabled = (value ?? "true") !== "false";
		out.push(enabled === !negated ? `--${name}` : `--no-${name}`);
	}
	return out;
}

const fail = (message) => {
	process.stderr.write(`${HELP}\n${message}\n\nSpecify --help for available options\n`);
	process.exit(1);
};

let parsed;
try {
	parsed = parseArgs({
		args: normalizeArgs(process.argv.slice(2)),
		options: {
			...options,
			...Object.fromEntries(
				[...retiredWithValue].map((name) => [name, { type: "string" }]),
			),
		},
		allowPositionals: true,
		allowNegative: true,
		strict: false,
	});
}
catch (error) {
	fail(error.message);
}

const { values, positionals } = parsed;

if (values.help) {
	process.stdout.write(HELP);
	process.exit(0);
}

if (values.version) {
	const { version } = JSON.parse(
		readFileSync(new URL("./package.json", import.meta.url), "utf-8"),
	);
	process.stdout.write(`${version}\n`);
	process.exit(0);
}

for (const name of Object.keys(values)) {
	if (!(name in options))
		console.warn(`Ignoring unsupported option --${name}.`);
}

const files = [...(values.files ?? []), ...positionals].map((f) => normalize(f));
if (!files.length)
	fail("Not enough non-option arguments: got 0, need at least 1");

const output = values.output === undefined ? undefined : normalize(values.output);

globConcat(files, output, {
	// Without an output file the map is never printed, so skip building it
	map: values.sourcemap && Boolean(output),
	allowEmpty: values.allowEmpty,
	cwd: values.cwd ?? process.cwd(),
	absolute: values.absolute,
	ignore: values.ignore ?? [],
	unique: values.unique,
})
	.then((result) => {
		if (result.content && !output) {
			process.stdout.write(result.content, "utf8");
		}
	})
	.catch((error) => {
		console.error(error.message);
		process.exit(1);
	});
