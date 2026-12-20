import fs, {
	chmodSync,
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

test.serial("parallel reads keep match order", async (t) => {
	mkdirSync("./many");
	const names = Array.from({ length: 60 }, (_, i) => `f${String(i).padStart(2, "0")}.css`);
	// Largest first, so later files would finish reading first if order followed timing
	for (const [i, name] of names.entries())
		writeFileSync(`./many/${name}`, `.r${i} { margin: 0; }\n`.repeat((60 - i) * 200));

	const result = await globConcat(["./many/*.css"], undefined);
	const headers = [...result.content.matchAll(/\/\* Source: many\/(.+?) \*\//g)].map((m) => m[1]);
	t.deepEqual(headers, result.inputFiles.map((f) => basename(f)));
	t.is(headers.length, names.length);
});

test.serial("unreadable file fails only when allowEmpty is false", async (t) => {
	writeFileSync("./fixtures/locked.css", ".locked {}");
	chmodSync("./fixtures/locked.css", 0o000);
	t.teardown(() => chmodSync("./fixtures/locked.css", 0o644));

	const lenient = await globConcat(["./fixtures/*.css"], undefined);
	t.false(lenient.inputFiles.some((f) => f.endsWith("locked.css")));
	t.is(lenient.inputFiles.length, 2);

	const error = await t.throwsAsync(
		globConcat(["./fixtures/*.css"], undefined, { allowEmpty: false }),
	);
	t.is(error.code, "EACCES");
});
