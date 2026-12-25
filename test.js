import fs, { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import test from "ava";

import globConcat, { MESSAGES, migrate, MIGRATE_MESSAGES } from "./index.js";

/** Records the move warning instead of printing it; the CLI cases check the printed form. */
const movedWarnings = [];
const emitWarning = process.emitWarning;
process.emitWarning = (warning, options, ...rest) =>
	options?.code === "GLOB_CONCAT_CLI_MOVED"
		? movedWarnings.push(warning)
		: emitWarning.call(process, warning, options, ...rest);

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

test.serial("migrate swaps the dependency & rewrites imports", async (t) => {
	const cwd = "./fixtures/migrate";
	mkdirSync(`${cwd}/node_modules/glob-concat-cli`, { recursive: true });
	writeFileSync(`${cwd}/node_modules/glob-concat-cli/index.js`, 'import x from "glob-concat-cli";\n');

	const result = await migrate({ cwd });
	t.deepEqual(result.files, ["package.json", "src/build.js", "src/legacy.cjs"]);
	for (const file of result.files)
		t.is(readFileSync(`${cwd}/${file}`, "utf-8"), readFile(`expected/migrate/${file}`), file);
	t.is(readFileSync(`${cwd}/src/notes.js`, "utf-8"), readFile("fixtures/migrate/src/notes.js"));
	t.is(readFileSync(`${cwd}/node_modules/glob-concat-cli/index.js`, "utf-8"), 'import x from "glob-concat-cli";\n');

	t.deepEqual((await migrate({ cwd })).files, [], "a second run changes nothing");
});

test.serial("migrate dry run writes nothing", async (t) => {
	const result = await migrate({ cwd: "./fixtures/migrate", dryRun: true });
	t.true(result.dryRun);
	t.deepEqual(result.files, ["package.json", "src/build.js", "src/legacy.cjs"]);
	t.is(readFileSync("./fixtures/migrate/package.json", "utf-8"), readFile("fixtures/migrate/package.json"));
});

test.serial("migrate keeps field, order & an existing new dependency", async (t) => {
	mkdirSync("./project");
	writeFileSync("./project/package.json", `${JSON.stringify({
		dependencies: { "zod": "^4.0.0", "glob-concat-cli": "^2.0.0", "@allons-y/glob-concat": "^3.1.0" },
	}, null, "\t")}\n`);
	await migrate({ cwd: "./project" });
	t.is(
		readFileSync("./project/package.json", "utf-8"),
		`${JSON.stringify({ dependencies: { "zod": "^4.0.0", "@allons-y/glob-concat": "^3.1.0" } }, null, "\t")}\n`,
	);
});

test.serial("migrate leaves nested packages alone", async (t) => {
	mkdirSync("./mono/packages/a/src", { recursive: true });
	writeFileSync("./mono/package.json", `${JSON.stringify({ private: true, workspaces: ["packages/*"] })}\n`);
	writeFileSync("./mono/packages/a/package.json", `${JSON.stringify({ dependencies: { "glob-concat-cli": "^2.0.0" } })}\n`);
	writeFileSync("./mono/packages/a/src/index.js", 'import x from "glob-concat-cli";\n');

	t.deepEqual((await migrate({ cwd: "./mono" })).files, []);
	t.is(readFileSync("./mono/packages/a/src/index.js", "utf-8"), 'import x from "glob-concat-cli";\n');

	const nested = await migrate({ cwd: "./mono/packages/a" });
	t.deepEqual(nested.files, ["package.json", "src/index.js"]);
});

test.serial("migrate requires a package.json", async (t) => {
	mkdirSync("./empty");
	const error = await t.throwsAsync(migrate({ cwd: "./empty" }));
	t.is(error.message, MIGRATE_MESSAGES.no_package_json("./empty"));
});

test.serial("cli warns once that the package moved", (t) => {
	const result = cli("fixtures/*.css");
	t.is(result.status, 0, result.stderr);
	t.is(result.stderr.split(MIGRATE_MESSAGES.moved).length - 1, 1);
	t.regex(result.stderr, /GLOB_CONCAT_CLI_MOVED/);
	t.is(result.stdout, readFile("./expected/concat-stdout.css"));
});

test.serial("cli migrate reports changes without the move warning", (t) => {
	const dry = cli("migrate", "--dry-run", "--cwd", "fixtures/migrate");
	t.is(dry.status, 0, dry.stderr);
	t.is(dry.stdout, ["package.json", "src/build.js", "src/legacy.cjs"].map((f) => `${MIGRATE_MESSAGES.changed(f, true)}\n`).join(""));
	t.is(dry.stderr, "");

	const run = cli("migrate", "--cwd", "fixtures/migrate");
	t.is(run.status, 0, run.stderr);
	t.regex(run.stdout, new RegExp(MIGRATE_MESSAGES.next_step));
	t.is(readFileSync("fixtures/migrate/package.json", "utf-8"), readFile("expected/migrate/package.json"));

	const again = cli("migrate", "--cwd", "fixtures/migrate");
	t.is(again.stdout, `${MIGRATE_MESSAGES.nothing_to_do}\n`);
});

test.serial("the api warns once per process that the package moved", async (t) => {
	await globConcat(["./fixtures/*.css"], undefined);
	await globConcat(["./fixtures/*.css"], undefined);
	t.deepEqual(movedWarnings, [MIGRATE_MESSAGES.moved]);
});

test.serial("migrate keeps the rest of package.json as written", async (t) => {
	mkdirSync("./styled");
	const before = [
		"{",
		"\t\"files\": [\"index.js\", \"cli.js\"],",
		"\t\"scripts\": { \"build\": \"npx -y glob-concat-cli@2.0.0 a.css\" },",
		"\t\"devDependencies\": { \"ava\": \"^7.0.0\", \"glob-concat-cli\": \"^2.0.0\" }",
		"}",
		"",
	].join("\r\n");
	writeFileSync("./styled/package.json", before);
	await migrate({ cwd: "./styled" });
	t.is(
		readFileSync("./styled/package.json", "utf-8"),
		before
			.replace("npx -y glob-concat-cli@2.0.0", "npx -y @allons-y/glob-concat")
			.replace("\"ava\": \"^7.0.0\", \"glob-concat-cli\": \"^2.0.0\"", "\"@allons-y/glob-concat\": \"^3.0.0\", \"ava\": \"^7.0.0\""),
	);
});

test.serial("migrate rewrites module declarations, mocks & resolves", async (t) => {
	mkdirSync("./refs");
	writeFileSync("./refs/package.json", "{}\n");
	const source = [
		"declare module \"glob-concat-cli\";",
		"jest.mock(\"glob-concat-cli\");",
		"vi.mock('glob-concat-cli', () => ({}));",
		"const real = jest.requireActual(\"glob-concat-cli\");",
		"const actual = await vi.importActual(\"glob-concat-cli\");",
		"const path = require.resolve(\"glob-concat-cli/package.json\");",
		"const label = \"glob-concat-cli\";",
		"",
	].join("\n");
	writeFileSync("./refs/types.ts", source);
	t.deepEqual((await migrate({ cwd: "./refs" })).files, ["types.ts"]);
	const updated = readFileSync("./refs/types.ts", "utf-8");
	t.is(updated.match(/@allons-y\/glob-concat/g).length, 6);
	t.true(updated.includes("const label = \"glob-concat-cli\";"), "plain strings stay");
});

test.serial("migrate rewrites the whole file when an in-place edit can't be matched", async (t) => {
	mkdirSync("./escaped");
	writeFileSync(
		"./escaped/package.json",
		'{\n  "scripts": { "build": "npx glob-concat-cli src\\/a.css" },\n  "dependencies": { "glob-concat-cli": "^2.0.0" }\n}\n',
	);
	await migrate({ cwd: "./escaped" });
	t.is(
		readFileSync("./escaped/package.json", "utf-8"),
		`${JSON.stringify({ scripts: { build: "npx @allons-y/glob-concat src/a.css" }, dependencies: { "@allons-y/glob-concat": "^3.0.0" } }, null, "  ")}\n`,
	);
});
