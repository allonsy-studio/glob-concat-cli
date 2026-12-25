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

import { promises as fsp } from "node:fs";
import { basename, extname, relative, resolve } from "node:path";
import { styleText } from "node:util";

import Concat from "concat-with-sourcemaps";

import { warnMoved } from "./migrate.js";

export { migrate, MIGRATE_MESSAGES } from "./migrate.js";

const MESSAGES = {
	no_input_files: "No files provided to concatenate.",
	base64_conversion_failed: "Failed to convert sourcemap to base64.",
	no_found_files: (files, cwd) =>
		`No files found matching the provided glob pattern(s): ${styleText(
			"yellow",
			files.map((f) => relative(cwd, f)).join(", "),
			{ stream: process.stderr },
		)}; use --allowEmpty to suppress this error.`,
	empty_file: (f, cwd) => `File ${relative(cwd, f)} is empty.`,
};

/**
 * Fetches the custom property details from provided CSS content;
 * content is broken down into user-defined buckets
 * @param {string|string[]} files - the filepaths to read-in and combine
 * @param {string|undefined} [outputFile] - the path to write the combined content to (optional)
 * @param {{ map?: boolean; allowEmpty?: boolean; cwd?: string; ignore?: string|string[]; absolute?: boolean; unique?: boolean; }}
 * @returns {Promise<{ inputFiles: string[]; content: string; map: string; }>}
 */
export default async function (
	files,
	outputFile = undefined,
	{
		map = true,
		allowEmpty = true,
		cwd = process.cwd(),
		ignore = [],
		absolute = false,
		unique = true,
	} = {},
) {
	warnMoved();

	/** @todo throw a warning here that no files were provided */
	if (!files || !files.length)
		return Promise.reject(new Error(MESSAGES.no_input_files));
	if (typeof files === "string" && files.trim() === "")
		return Promise.reject(new Error(MESSAGES.no_input_files));

	if (typeof files === "string") files = [files];

	const concat = new Concat(map, outputFile ?? "stdout", "\n\n");

	const checkInputFiles = (files) => {
		return files.reduce((acc, file) => {
			const ext = extname(file);
			if (!acc) return ext;
			if (acc !== ext) return false;
			return acc;
		}, undefined);
	};

	const outputExt = outputFile ? extname(outputFile) : checkInputFiles(files);
	const isEmpty = (content) => !content || content.trim() === "";
	/** Sourcemap comments are only defined for js, jsx, ts, and css */
	const mapComment = (url) => {
		if ([".ts", ".js", ".jsx"].includes(outputExt))
			return `//# sourceMappingURL=${url}`;
		if ([".css"].includes(outputExt)) return `/*# sourceMappingURL=${url} */`;
		return "";
	};
	const inlineMap = (sourcemap) => {
		if (!sourcemap || typeof sourcemap !== "string" || sourcemap.trim() === "")
			return;
		let base64;
		try {
			base64 = Buffer.from(sourcemap)?.toString("base64");
		}
		catch {
			/* empty */
		}

		// Warn if the base64 conversion failed, but don't throw an error because we don't want to break a build over this
		if (!base64) console.warn(MESSAGES.base64_conversion_failed);

		return mapComment(`data:application/json;base64,${base64}`);
	};

	/** @todo is there a way to interpolate this syntax from the extname? */
	const header = (file) => {
		if (!file || !outputExt) return;
		if ([".css", ".js", ".ts", ".tsx"].includes(outputExt))
			return `/* Source: ${file} */`;
		if ([".html", ".xml", ".md"].includes(outputExt))
			return `<!-- Source: ${file} -->`;
		if ([".txt", ".sh"].includes(outputExt)) return `# Source: ${file}`;
		else return;
	};

	/** This is the return data */
	const results = {
		inputFiles: [],
		content: "",
		map: "",
	};

	const inputFiles = await findFiles(files, {
		ignore,
		absolute,
		unique,
	}).catch((e) => {
		if (!allowEmpty) throw e;
		return [];
	});

	if (!inputFiles.length) {
		if (!allowEmpty) {
			return Promise.reject(new Error(MESSAGES.no_found_files(files, cwd)));
		}
		else {
			return Promise.resolve(results);
		}
	}

	// Read in parallel, then add in match order so the output doesn't depend on read timing
	const contents = await Promise.all(
		inputFiles.map((file) =>
			fsp.readFile(file, "utf-8").catch((error) => error),
		),
	);

	for (const [i, file] of inputFiles.entries()) {
		const content = contents[i];
		if (content instanceof Error) {
			if (!allowEmpty) throw content;
		}
		else if (!isEmpty(content)) {
			results.inputFiles.push(file);
			/** @todo incorporate existing sourcemaps when provided */
			concat.add(
				file,
				`${header(relative(cwd, file)) ?? ""}\n${content.trim()}`,
			);
		}
		else if (!allowEmpty) {
			throw new Error(MESSAGES.empty_file(file, cwd));
		}
	}

	let content = `${concat.content?.toString()?.trim()}\n`;
	const sourcemap = concat.sourceMap ? `${concat.sourceMap}\n` : "";

	if (!isEmpty(content)) {
		/** Return the content without the inline'ed sourcemap b/c the sourcemap is returned separately */
		results.content = content;

		const inline = inlineMap(sourcemap) ?? "";

		/** If no output file name is provided, we'll add the sourcemap to the stdout */
		if (!isEmpty(sourcemap)) {
			if (!outputFile && inline) content += `${inline}\n`;
			else if (outputFile) {
				await fsp.writeFile(`${outputFile}.map`, sourcemap, "utf-8");
				const comment = mapComment(`${basename(outputFile)}.map`);
				if (comment) content += `${comment}\n`;
			}
		}

		// Inject trailing newline as well
		if (outputFile) await fsp.writeFile(outputFile, content, "utf-8");

		results.map = sourcemap;
	}

	/**
	 * Return the resolved file list so we know
	 * what files were used to generate the content
	 */
	return Promise.resolve(results);
}

/**
 * Expands the patterns with fs.glob, keeping only files, grouped in pattern order &
 * sorted within each pattern; patterns starting with "!" exclude their matches from
 * every pattern
 * @param {string[]} patterns
 * @param {{ ignore: string|string[]; absolute: boolean; unique: boolean; }} options
 * @returns {Promise<string[]>}
 */
async function findFiles(patterns, { ignore, absolute, unique }) {
	const negated = patterns
		.filter((p) => p.startsWith("!"))
		.map((p) => p.slice(1));
	const exclude = [ignore, negated].flat();
	// fs.glob returns matches in directory-read order, which varies by platform &
	// filesystem; glob each pattern on its own & sort for a stable order
	const groups = await Promise.all(
		patterns
			.filter((p) => !p.startsWith("!"))
			.map(async (pattern) =>
				(await Array.fromAsync(fsp.glob(pattern, { exclude }))).sort(),
			),
	);
	const matches = groups.flat();
	const paths = unique ? [...new Set(matches)] : matches;
	const isFile = await Promise.all(
		paths.map((p) =>
			fsp.stat(p).then(
				(stats) => stats.isFile(),
				() => false,
			),
		),
	);
	return paths
		.filter((_, i) => isFile[i])
		.map((p) => (absolute ? resolve(p) : p));
}

export { MESSAGES };
