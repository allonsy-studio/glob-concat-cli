import fs, { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import test from "ava";

import globConcat, { MESSAGES } from "./index.js";

const ROOT = process.cwd();
let work;

/** Read a committed expectation. */
function readFile(filename) {
	return readFileSync(join(ROOT, filename), "utf-8");
}

test.beforeEach(() => {
	work = mkdtempSync(join(tmpdir(), "glob-concat-"));
	cpSync(join(ROOT, "fixtures"), join(work, "fixtures"), { recursive: true });
	mkdirSync(join(work, "expected"));
	process.chdir(work);
});

test.afterEach.always(() => {
	process.chdir(ROOT);
	rmSync(work, { recursive: true, force: true });
});
test.serial("concatenate two files", async (t) => {
	return (
		globConcat(
			["./fixtures/file-1.md", "./fixtures/file-2.md"],
			"./expected/concat.md",
			{ fs },
		)
			.then((result) => {
				t.is(
					result.content,
					readFile("./expected/concat.md"),
					"content matches",
				);
				t.assert(result.map, "content matches");
			})
			// No errors should be thrown, so fail the test if one is
			.catch((error) => {
				t.fail(error.message);
			})
	);
});

test.serial("concatenate with globs", async (t) => {
	const output = "./expected/concat.md";
	return (
		globConcat(["./fixtures/*.md"], output, { fs })
			.then((result) => {
				t.is(
					result.inputFiles.length,
					2,
					"number of input files found matches expected",
				);
				t.is(result.content, readFile("./expected/concat.md"), "content matches");
				t.assert(result.map, "sourcemap exists");
			})
			// No errors should be thrown, so fail the test if one is
			.catch((error) => {
				t.fail(error.message);
			})
	);
});

test.serial("concatenate with globs to stdout", async (t) => {
	return (
		globConcat(["./fixtures/*.css"], undefined, { fs })
			.then((result) => {
				t.is(
					result.inputFiles.length,
					2,
					"number of input files found matches expected",
				);
				// Check the stdout for the expected content
				t.is(
					result.content,
					readFile("./expected/concat-stdout.css"),
					"content matches",
				);
			})
			// No errors should be thrown, so fail the test if one is
			.catch((error) => {
				t.fail(error.message);
			})
	);
});

test.serial("empty file with error", async (t) => {
	const output = "./expected/concat.md";
	return globConcat(["./fixtures/file-empty.md"], output, {
		allowEmpty: false,
		fs,
	})
		.then((result) => {
			t.is(result.content, readFile("./expected/concat.md"), "content matches");
			t.assert(result.map, "sourcemap content matches");
		})
		.catch((error) => {
			t.is(
				error.message,
				MESSAGES.empty_file("./fixtures/file-empty.md", process.cwd()),
			);
		});
});

test.serial("no file input provided to script", async (t) => {
	return globConcat([], undefined, { allowEmpty: false, fs })
		.then(() => t.fail("no input files should throw an error"))
		.catch((error) => {
			t.is(error.message, MESSAGES.no_input_files);
		});
});

test.serial("output file links to its sourcemap", async (t) => {
	const output = "./expected/linked.css";
	const result = await globConcat(["./fixtures/*.css"], output, { fs });
	const written = readFileSync(output, "utf-8");
	t.is(written, `${result.content}/*# sourceMappingURL=linked.css.map */\n`);
	t.is(readFileSync(`${output}.map`, "utf-8"), result.map);
});

test.serial("output file without a sourcemap has no link", async (t) => {
	const output = "./expected/unlinked.css";
	const result = await globConcat(["./fixtures/*.css"], output, {
		fs,
		map: false,
	});
	t.is(readFileSync(output, "utf-8"), result.content);
	t.false(fs.existsSync(`${output}.map`));
});

test.serial("markdown output has no sourcemap link", async (t) => {
	const output = "./expected/concat.md";
	const result = await globConcat(["./fixtures/*.md"], output, { fs });
	t.is(readFileSync(output, "utf-8"), result.content);
});
