import fs, {
	cpSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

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

test.serial("matches follow pattern order, sorted within each pattern", async (t) => {
	const result = await globConcat(
		["./fixtures/file-2.*", "./fixtures/file-1.*"],
		undefined,
		{ fs },
	);
	t.deepEqual(
		result.inputFiles.map((f) => basename(f)),
		["file-2.css", "file-2.md", "file-1.css", "file-1.md"],
	);
});

test.serial("matches within a pattern are sorted", async (t) => {
	mkdirSync("./sorted");
	for (const name of ["zeta", "alpha", "mu", "beta"])
		writeFileSync(`./sorted/${name}.css`, `.${name} {}`);
	const result = await globConcat(["./sorted/*.css"], undefined, { fs });
	t.deepEqual(
		result.inputFiles.map((f) => basename(f)),
		["alpha.css", "beta.css", "mu.css", "zeta.css"],
	);
});

test.serial("negative patterns apply to every pattern", async (t) => {
	const result = await globConcat(
		["./fixtures/*.css", "./fixtures/*.md", "!./fixtures/file-1.*"],
		undefined,
		{ fs },
	);
	t.deepEqual(
		result.inputFiles.map((f) => basename(f)),
		["file-2.css", "file-2.md"],
	);
});

test.serial("a file matched twice keeps its first position", async (t) => {
	const result = await globConcat(
		["./fixtures/file-2.css", "./fixtures/*.css"],
		undefined,
		{ fs },
	);
	t.deepEqual(
		result.inputFiles.map((f) => basename(f)),
		["file-2.css", "file-1.css"],
	);
});
