import fs, { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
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

test.serial("no matches with allowEmpty false reports the pattern", async (t) => {
	const files = ["./fixtures/*.nope"];
	const error = await t.throwsAsync(
		globConcat(files, undefined, { allowEmpty: false }),
	);
	t.is(error.message, MESSAGES.no_found_files(files, process.cwd()));
	t.regex(error.message, /fixtures\/\*\.nope/);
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

test.serial("ignore & negative patterns exclude matches", async (t) => {
	const ignored = await globConcat(["./fixtures/*.css"], undefined, {
		ignore: "fixtures/file-1.css",
	});
	t.deepEqual(ignored.inputFiles, ["fixtures/file-2.css"]);

	const negated = await globConcat(
		["./fixtures/*.css", "!fixtures/file-2.css"],
		undefined,
	);
	t.deepEqual(negated.inputFiles, ["fixtures/file-1.css"]);
});

test.serial("directories are never matched", async (t) => {
	const result = await globConcat(["./*", "./fixtures/file-1.css"], undefined);
	t.deepEqual(result.inputFiles, ["fixtures/file-1.css"]);
});

test.serial("absolute returns resolved paths", async (t) => {
	const result = await globConcat(["./fixtures/file-1.css"], undefined, {
		absolute: true,
	});
	t.deepEqual(result.inputFiles, [join(process.cwd(), "fixtures/file-1.css")]);
});

/** Run the bin in the working directory. */
function cli(...args) {
	return spawnSync(process.execPath, [join(ROOT, "cli.js"), ...args], {
		encoding: "utf-8",
	});
}

test.serial("cli prints help & version", (t) => {
	const help = cli("--help");
	t.is(help.status, 0);
	t.regex(help.stdout, /--allowEmpty, --ae/);
	t.regex(help.stdout, /--sourcemap, --map/);

	const version = cli("--version");
	t.is(version.status, 0);
	t.is(version.stdout.trim(), JSON.parse(readFile("package.json")).version);
});

test.serial("cli requires at least one file", (t) => {
	const result = cli();
	t.is(result.status, 1);
	t.regex(result.stderr, /Not enough non-option arguments/);
});

test.serial("cli accepts yargs-style boolean values & aliases", (t) => {
	for (const flag of [
		["--map", "false"],
		["--sourcemap=false"],
		["--no-sourcemap"],
		["--no-map"],
	]) {
		const result = cli("fixtures/*.css", "-o", "expected/out.css", ...flag);
		t.is(result.status, 0, flag.join(" "));
		t.false(fs.existsSync("expected/out.css.map"), flag.join(" "));
		rmSync("expected/out.css");
	}

	const mapped = cli("fixtures/*.css", "-o", "expected/out.css");
	t.is(mapped.status, 0);
	t.true(fs.existsSync("expected/out.css.map"));
});

test.serial("cli writes to stdout & warns on retired options", (t) => {
	const result = cli("fixtures/*.css", "--dot", "--deep", "3");
	t.is(result.status, 0);
	t.is(result.stdout, readFile("./expected/concat-stdout.css"));
	t.regex(result.stderr, /unsupported option --dot/);
	t.regex(result.stderr, /unsupported option --deep/);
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

test.serial("cli stdout output is unchanged without a sourcemap", (t) => {
	const result = cli("fixtures/*.css");
	t.is(result.status, 0, result.stderr);
	t.is(result.stdout, readFile("./expected/concat-stdout.css"));
});

test.serial("cli still writes the sourcemap next to an output file", (t) => {
	const result = cli("fixtures/*.md", "-o", "expected/concat.md");
	t.is(result.status, 0, result.stderr);
	const map = JSON.parse(readFileSync("expected/concat.md.map", "utf-8"));
	t.deepEqual(map.sources, ["fixtures/file-1.md", "fixtures/file-2.md"]);
	t.truthy(map.mappings);

	const disabled = cli("fixtures/*.md", "-o", "expected/plain.md", "--no-sourcemap");
	t.is(disabled.status, 0, disabled.stderr);
	t.false(fs.existsSync("expected/plain.md.map"));
});

test.serial("bundled bin matches the source cli", (t) => {
	const build = spawnSync(process.execPath, ["build.js"], {
		cwd: ROOT,
		encoding: "utf-8",
	});
	t.is(build.status, 0, build.stderr);

	const run = (entry, ...args) =>
		spawnSync(process.execPath, [join(ROOT, entry), ...args], {
			encoding: "utf-8",
		});
	for (const args of [["--help"], ["--version"], ["fixtures/*.css"]]) {
		const bundled = run("bin/glob-concat.js", ...args);
		const source = run("cli.js", ...args);
		t.is(bundled.status, 0, args.join(" "));
		t.is(bundled.stdout, source.stdout, args.join(" "));
	}
	t.is(run("bin/glob-concat.js", "--version").stdout.trim(), JSON.parse(readFile("package.json")).version);
});
